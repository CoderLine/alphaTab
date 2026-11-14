import type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import { MetronomeConfig } from '@coderline/alphasynth/core/metronome/MetronomeConfig';
import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import type { AudioExportChunk } from '@coderline/alphasynth/player/AudioExportChunk';
import { AudioExporterCore } from '@coderline/alphasynth/player/AudioExporterCore';
import type { AudioExportOptions } from '@coderline/alphasynth/player/AudioExportOptions';
import { ChannelTransposition } from '@coderline/alphasynth/player/ChannelTransposition';
import { DecodeRequestPlanner } from '@coderline/alphasynth/player/DecodeRequestPlanner';
import type { ISynthAudioSink } from '@coderline/alphasynth/player/ISynthAudioSink';
import { Logger } from '@coderline/alphasynth/player/Logger';
import { LogLevel } from '@coderline/alphasynth/player/LogLevel';
import type { SerializedDecodeRequest } from '@coderline/alphasynth/player/MidiEventType';
import { MidiEventTypeCodes } from '@coderline/alphasynth/player/MidiEventTypeCode';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import type { MidiEvent, MidiFile, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import { PlaybackMode, PositionSource } from '@coderline/alphasynth/player/PlaybackMode';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { TickSampleConverter } from '@coderline/alphasynth/player/TickSampleConverter';

/**
 * Generation-side playback phase of the synthesis worker.
 *
 * These phases are mutually exclusive — only one is active at a time.
 * The {@link SynthWorkerHandler._countInDraining} flag is orthogonal
 * (output-side position tracking, not generation-side phase control).
 * `Idle` is the only phase in which `play` is accepted.
 *
 * @internal
 */
enum GenerationPhase {
    /** Stopped or no MIDI loaded. Render loop is idle. */
    Idle = 0,
    /** Playing the count-in bar (metronome-only MIDI before the real song). */
    CountIn = 1,
    /** Normal song playback. Also active during seamless loop transitions. */
    Playing = 2,
    /**
     * Pause requested: generation has stopped and the output is fading out the
     * audio being heard. Ends when the output reports the frames it played
     * through the fade; the sequencer then seeks to that position.
     */
    PauseFade = 3,
    /** End-of-song/range fade to silence (no loop). */
    FinishRamp = 4,
    /** Ramp complete, waiting for output to drain remaining audio. */
    FinishDrain = 5,
    /**
     * One-time MIDI preview (editing-context). The main MIDI is preserved in
     * `_savedEvents` and the main sequencer tick is captured in
     * `_savedMainTick`; when the preview finishes naturally, the main MIDI is
     * reloaded and seeked back to that tick. Loop, range, count-in, finish-ramp,
     * and metronome are all disabled in this phase.
     */
    OneTime = 6,
    /** The preview's sequence ended; the output plays the buffered tail before the main MIDI returns. */
    OneTimeDrain = 7
}

/**
 * What happens when the output reaches the start frame of a queued
 * {@link SynthWorkerHandler} position segment.
 *
 * @internal
 */
enum OutputSegmentKind {
    /** A seamless loop restarted at the loop start: `finished` is reported. */
    Loop = 0,
    /** The count-in audio has been played; song positions are reported from here. */
    SongStart = 1
}

/**
 * Callback interface for the synthesis worker to communicate with the
 * platform-specific output layer (Web Worker postMessage, native pipe, etc.).
 *
 * @public
 */
export interface SynthWorkerOutput {
    /** Sends a status message to the main thread. */
    sendToMain(msg: AlphaSynthWorkerMessage): void;
    /** Schedules a callback to run on the next microtask. */
    scheduleMicrotask(callback: () => void): void;
    /**
     * Schedules a callback to run after yielding to the event loop, so pending messages
     * are handled first. No minimum delay is needed.
     */
    scheduleTimeout(callback: () => void): void;
}

/**
 * Platform-independent orchestrator for the synthesis worker thread.
 *
 * Owns the {@link Synthesizer}, {@link MidiSequencer}, and
 * the optional {@link IOggVorbisDecoder}. Renders audio ahead into an
 * {@link ISynthAudioSink} up to the sink's buffer fill, tracks playback
 * position from the frames the output reports as played (per flush epoch),
 * and handles finish detection, looping, and playback ranges.
 *
 * Playback phase is tracked by a single {@link GenerationPhase} enum field
 * (`_phase`) rather than independent boolean flags, making impossible state
 * combinations unrepresentable. The `_countInDraining` flag is orthogonal —
 * it controls output-side position reporting, not generation-side behavior.
 *
 * **Position segments**: the frames of one epoch map to song samples
 * piecewise. Transitions that do not flush (loop wrap, count-in → song) queue
 * a segment that starts at the frame where the new audio begins; positions
 * switch to it when the output reports that frame, so the buffered tail of
 * the previous part is still reported as what it is.
 *
 * **Count-in** (`CountIn` phase): a MIDI with only metronome clicks plays
 * first: one bar, extended to the beat the playback starts on (alphaTab's
 * count-in alignment), at the tempo and meter of the start position. When it
 * finishes, the handler transitions to `Playing` and loads the real MIDI at
 * the start position seamlessly — no flush, so the last click's audio stays
 * in the sink. No song position is reported until the output has played the
 * count-in audio.
 *
 * **End-of-song** (`FinishRamp` → `FinishDrain`): the render loop starts an
 * 80ms master ramp to silence, then stops generating. The output drains
 * the remaining ramp audio; when all frames are consumed, `finished` is
 * reported and the player stops at the playback range start (tick 0
 * without a range).
 *
 * **Pause** (`PauseFade` → `Idle`): generation stops at once and the sink is
 * flushed with an 80 ms consumer-side fade, so the fade applies to the audio
 * the listener hears. The sequencer then seeks to the frames the output
 * reported as played through the fade.
 *
 * **Loop** (stays in `Playing`): the render loop applies a micro fade-out
 * and seamlessly loops — no flush, no ramp, no phase change.
 *
 * **One-time preview** (`OneTime` → `OneTimeDrain`): pauses main playback,
 * plays the preview MIDI, lets the output play its buffered tail, then
 * restores the main MIDI at the paused position.
 *
 * This class is fully transpilable to C#/Kotlin.
 *
 * @public
 */
export class SynthWorkerHandler {
    private static readonly _renderBlock: number = 128;
    /** Default for {@link decodePacketsPerSlice}. */
    static readonly DefaultDecodePacketsPerSlice: number = 48;
    /** Bounds one render burst (≈ 3-14 ms CPU) so control messages are not held back. */
    private static readonly _maxBlocksPerTick: number = 16;
    /** Consumer-side fade for seek / stop / load flushes (3 ms). */
    private static readonly _flushFadeSeconds: number = 0.003;
    /** Minimum output time between two periodic `positionUpdate` messages. */
    private static readonly _positionIntervalSeconds: number = 0.05;
    /** Number of frames in the micro fade-out at loop boundaries (~1.5ms at 44100 Hz). */
    private static readonly _fadeOutFrames: number = 64;

    private _synth!: Synthesizer;
    private _sequencer!: MidiSequencer;
    /** Song and live key shift applied by the sequencer to every note (main song, count-in, preview). */
    private readonly _transposition: ChannelTransposition = new ChannelTransposition();
    private readonly _vorbisDecoder: IOggVorbisDecoder | null;
    /** Decode requests not yet fully decoded, oldest first; the head is worked on. */
    private readonly _decodeQueue: Array<SampleDecodeRequest> = [];
    private _decodeScheduled: boolean = false;
    /** Callbacks handed to the output, created once so scheduling allocates nothing. */
    private readonly _renderTask: () => void;
    private readonly _decodeTask: () => void;
    /** Playback was requested while decoding was pending; rendering starts when the queue drains. */
    private _awaitingDecode: boolean = false;
    /**
     * Decode work units (OGG audio packets; stream setup counts as a few) spent per event-loop
     * slice. Bounds how long one slice blocks the worker; lower values trade total decode time
     * for shorter slices. Values below 1 are treated as 1.
     */
    decodePacketsPerSlice: number = SynthWorkerHandler.DefaultDecodePacketsPerSlice;
    private _sink!: ISynthAudioSink;
    private _scratch!: Float32Array;
    private _output!: SynthWorkerOutput;

    private _sampleRate: number = 44100;
    private _metronomeVolume: number = 0;
    private _countInVolume: number = 0;
    /** Current generation-side playback phase. See {@link GenerationPhase}. */
    private _phase: GenerationPhase = GenerationPhase.Idle;
    /** 80 ms in output frames: finish ramp and pause fade length. */
    private _rampSamples: number = 0;
    private _flushFadeFrames: number = 0;
    private _positionIntervalFrames: number = 0;
    private _renderRequested: boolean = false;

    // ─── Output epochs ───────────────────────────────────────────────
    /** Epoch returned by the last `sink.flush`; reports of other epochs are stale. */
    private _epoch: number = 0;
    /**
     * `_outputFramesPlayed` at the last periodic `positionUpdate` (throttling); 0 until the
     * epoch's first report, which goes out with the first played frames.
     */
    private _lastPositionFrames: number = 0;
    /** Epoch whose audio is fading out while `PauseFade` is active. */
    private _pauseEpoch: number = 0;
    /** Highest frame count reported for `_pauseEpoch`. */
    private _pausePlayed: number = 0;
    /** Position baseline of the paused epoch (`_seekSample`, `_baselineFramesPlayed`, speed). */
    private _pauseSeekSample: number = 0;
    private _pauseBaseline: number = 0;
    private _pauseSpeed: number = 1.0;
    /** First queued segment of the paused epoch (start frame, song sample); start frame -1 = none. */
    private _pauseSegmentFrames: number = -1;
    private _pauseSegmentSample: number = 0;
    /** The pause hit count-in audio: the pause position falls back to `_countInResumeTick`. */
    private _pauseInCountIn: boolean = false;
    /** The sequencer holds the count-in MIDI while the pause fade runs. */
    private _pauseReloadMain: boolean = false;

    // ─── Position segments (see class doc) ───────────────────────────
    private static readonly _maxSegments: number = 8;
    /** Start frame, song sample and {@link OutputSegmentKind} of each queued segment, oldest first. */
    private readonly _segmentFrames: Float64Array = new Float64Array(SynthWorkerHandler._maxSegments);
    private readonly _segmentSamples: Float64Array = new Float64Array(SynthWorkerHandler._maxSegments);
    private readonly _segmentKinds: Int32Array = new Int32Array(SynthWorkerHandler._maxSegments);
    private _segmentCount: number = 0;

    // ─── Count-in (playlist-style) ───────────────────────────────────
    /**
     * True while the output is draining count-in audio after the song started.
     * Orthogonal to `_phase` — output-side position reporting, not generation-side
     * phase control. While set, position events are reported as song-time 0 so the
     * UI cursor parks at the start until the count-in audio has been consumed.
     */
    private _countInDraining: boolean = false;
    /** Song tick the count-in leads into; {@link _switchToSong} starts the song there. */
    private _countInResumeTick: number = 0;
    /** True once a `loadMidi` succeeded; `play` is rejected before. */
    private _midiLoaded: boolean = false;
    /** Tick↔sample converter of the main MIDI, kept while a count-in or preview holds the sequencer. */
    private _mainConverter: TickSampleConverter | null = null;
    /** Saved MIDI data for reloading after count-in completes. */
    private _savedEvents: Array<MidiEvent> = [];
    private _savedTempoMap: Array<MidiTempoEvent> = [];
    private _savedTimeSigMap: Array<MidiTimeSigEvent> = [];
    private _savedTicksPerBeat: number = 480;
    private _savedDurationTicks: number = 0;

    // ─── One-time MIDI preview (editing context) ─────────────────────
    /**
     * Main-sequencer tick at the moment {@link _handlePlayOneTime} transitioned
     * out of `Idle`. When the preview finishes naturally (hard cut, no ramp),
     * the main MIDI is reloaded from `_savedEvents` and the sequencer is seeked
     * back to this tick with CC replay so the editor cursor returns to where
     * the user started the preview.
     *
     * Re-entrance (calling `playOneTime` again while already in `OneTime`) does
     * NOT overwrite this — only the first transition from Idle captures it.
     */
    private _savedMainTick: number = 0;
    /** Last `previewChanged` state sent to the main thread. */
    private _previewReported: boolean = false;

    // ─── Played-events report (midiEventsPlayed) ─────────────────────
    /** Filter mask indexed by `MidiEventTypeCode`; null = nothing is recorded. */
    private _playedFilter: Int32Array | null = null;
    /** Dispatched events matching the filter, in dispatch order, with the output frame of their block. */
    private readonly _playedEvents: Array<MidiEvent> = [];
    private readonly _playedFrames: Array<number> = [];
    private _playedHead: number = 0;

    // ─── Playback range and loop ─────────────────────────────────────
    private _loopEnabled: boolean = false;
    private _rangeStartTick: number = 0;
    private _rangeEndTick: number = 0;

    // ─── Display duration (sequencer content + fade-out ramp) ────────
    /** Effective end position in samples (content + ramp). */
    private _endSamples: number = 0;
    /** Effective end position in ticks (content + ramp). */
    private _endTicks: number = 0;
    /** Effective end position in milliseconds (content + ramp). */
    private _endTimeMs: number = 0;

    // ─── Output-driven position tracking ─────────────────────────────
    /** Song-sample position of the last seek / start / speed-change baseline. */
    private _seekSample: number = 0;
    /** Total (wall-clock) frames written to the sink since the last flush. */
    private _totalFramesGenerated: number = 0;
    /** Total (wall-clock) frames consumed by the output since the last flush. */
    private _outputFramesPlayed: number = 0;
    /**
     * Snapshot of `_outputFramesPlayed` at the last flush / speed-change.
     * The output-sample formula is
     *   `songSample = _seekSample + (_outputFramesPlayed - _baselineFramesPlayed) * _playbackSpeed`
     * so a mid-playback speed change (which MUST NOT flush the sink) rebases
     * this baseline to the current consumer position, guaranteeing the
     * pre-change portion of the buffered audio reports in its old-speed units and
     * post-change frames report in the new speed's units — no positional jump.
     */
    private _baselineFramesPlayed: number = 0;

    // ─── Playback speed ──────────────────────────────────────────────
    /** Playback speed multiplier in [MinPlaybackSpeed, MaxPlaybackSpeed]. 1.0 = normal. */
    private _playbackSpeed: number = 1.0;
    /** Samples for the master micro-fade applied on speed change to mask the rate discontinuity. */
    private static readonly _speedChangeFadeSamples: number = 64;

    // ─── Audio exporter ──────────────────────────────────────────────
    /**
     * Per-exporter isolated rendering cores, keyed by exporterId. Each
     * wraps its own `Synthesizer` + `MidiSequencer` so concurrent exports
     * never share voice state with live playback.
     */
    private readonly _exporters: Map<number, AudioExporterCore> = new Map<number, AudioExporterCore>();
    /**
     * Inherit-path bank-byte cache. Populated in `_handleLoadBank` via a
     * `.slice(0)` clone so the live synth can consume its copy while this
     * array retains ownership; pruned in `_handleRemoveBank`. Parallel to
     * {@link _loadedBankIds} so individual banks can be dropped by id.
     */
    private readonly _loadedBankBuffers: Array<ArrayBuffer> = [];
    private readonly _loadedBankIds: Array<number> = [];
    /** Cap per `exporter.render` reply — sub-chunks internally beyond this. */
    private static readonly _exporterMaxMillisecondsPerReply: number = 1000;

    // ─── External-clock mode ─────────────────────────────────────────
    /**
     * Active playback mode. See {@link PlaybackMode}. `Synthesized` is the
     * default. `ExternalClockOnly` mutes synthesised audio and drives the
     * sequencer from `externalTimeUpdate` messages.
     */
    private _playbackMode: number = PlaybackMode.Synthesized;
    /**
     * When `true`, the render loop calls `synthesize()` and writes to the
     * sink, and sequencer-fed `noteOn` allocates voices. When
     * `false` (external-clock mode), both are suppressed — channel-state
     * events (CC, program, pitch-bend, tempo) still reach the synth so
     * mode switches produce a correctly-configured channel model.
     */
    private _audioGenerationEnabled: boolean = true;
    /**
     * Origin of `currentTick`: {@link PositionSource.SequencerOutput} for
     * output-frame-driven position (Synthesized mode) or
     * {@link PositionSource.ExternalMedia} for `externalTimeUpdate`-driven
     * position (ExternalClockOnly).
     */
    private _positionSource: number = PositionSource.SequencerOutput;
    /** Most recent external-media time in ms (ExternalClockOnly). */
    private _externalTimeMs: number = 0;
    /**
     * Previous external-media time in ms. Small forward deltas (< threshold)
     * use `sequencer.advance`; large or backward deltas use a full seek with
     * CC replay (see {@link _handleExternalTimeUpdate}).
     */
    private _lastExternalTimeMs: number = 0;
    /**
     * Duration of the external media in ms. Stored for tail-interval
     * interpolation when sync points are installed.
     */
    private _backingTrackDurationMs: number = 0;
    /**
     * Threshold for the small-forward-delta fast path in
     * {@link _handleExternalTimeUpdate}. Browser `timeupdate` fires at
     * 4–60 Hz with up to ~100 ms granularity; anything larger is treated as
     * a scrub.
     */
    private static readonly _externalAdvanceThresholdMs: number = 100;
    /**
     * External-media playback rate (1.0 = unity). Recorded from
     * `setExternalRate` but not acted on: the media element time-stretches
     * itself, and `_playbackSpeed` is gated to Synthesized mode.
     */
    private _externalRate: number = 1.0;

    // ─── Introspection (tests, sync-point consumers) ─────────────────

    /** Active {@link PlaybackMode} value. */
    get playbackMode(): number {
        return this._playbackMode;
    }

    /** Whether the render loop / noteOn forwarding is currently enabled. */
    get audioGenerationEnabled(): boolean {
        return this._audioGenerationEnabled;
    }

    /** Current {@link PositionSource}. */
    get positionSource(): number {
        return this._positionSource;
    }

    /** Most recent external-media time (ms) forwarded to the handler. */
    get externalTimeMs(): number {
        return this._externalTimeMs;
    }

    /** Most recent external-media playback rate forwarded to the handler. */
    get externalRate(): number {
        return this._externalRate;
    }

    /** Stored external-media duration (ms). Consumed by sync-point interpolation. */
    get backingTrackDurationMs(): number {
        return this._backingTrackDurationMs;
    }

    /**
     * Number of voices currently active in the synthesizer. Exposed for
     * tests (external-clock mode must not allocate voices) and diagnostics.
     */
    get activeVoiceCount(): number {
        return this._synth.activeVoiceCount;
    }

    /**
     * Handler-level view of the user's requested playback speed. In
     * Synthesized mode this is identical to `sequencer.playbackSpeed`; in
     * external mode the sequencer stays at 1.0 while this field carries the
     * user's last value so {@link _handleSetPlaybackMode} can restore it on
     * mode exit and reported `currentTime` scales correctly.
     */
    get playbackSpeed(): number {
        return this._playbackSpeed;
    }

    /**
     * Internal sequencer speed. Exposed for tests that need to verify the
     * external-mode "sequencer locked at 1.0" invariant.
     */
    get sequencerPlaybackSpeed(): number {
        return this._sequencer.playbackSpeed;
    }

    /**
     * @param vorbisDecoder  Decoder for SF3 sound banks, or `null` for SF2-only
     *                       hosts: loading an SF3 bank then fails with `soundFontLoadFailed`.
     */
    constructor(vorbisDecoder: IOggVorbisDecoder | null = null) {
        this._vorbisDecoder = vorbisDecoder;
        // Assigned here: C# field initializers cannot reference `this`.
        this._renderTask = () => this._renderLoop();
        this._decodeTask = () => this._decodeSlice();
    }

    /** Number of decode requests still waiting for samples to be decoded. */
    get pendingDecodeRequests(): number {
        return this._decodeQueue.length;
    }

    /**
     * Initialises the synthesis engine with the given parameters.
     *
     * @param sink        Destination of the rendered audio; its epoch starts at 0.
     * @param sampleRate  Output sample rate the engine renders at (e.g. 48000).
     * @param output      Platform-specific output callbacks.
     */
    init(sink: ISynthAudioSink, sampleRate: number, output: SynthWorkerOutput): void {
        this._sampleRate = sampleRate;
        this._synth = new Synthesizer(sampleRate);
        this._sequencer = new MidiSequencer();
        this._sequencer.setTransposition(this._transposition);
        this._scratch = new Float32Array(SynthWorkerHandler._renderBlock * 2);
        this._rampSamples = Math.round(sampleRate * 0.08);
        this._flushFadeFrames = Math.round(sampleRate * SynthWorkerHandler._flushFadeSeconds);
        this._positionIntervalFrames = Math.round(sampleRate * SynthWorkerHandler._positionIntervalSeconds);
        this._sink = sink;
        this._epoch = 0;
        this._output = output;

        output.sendToMain({ cmd: 'alphasynth.ready' });
    }

    /** Dispatches a control message from the main thread. */
    handleMessage(msg: AlphaSynthWorkerMessage): void {
        if (Logger.isEnabled(LogLevel.Debug)) {
            Logger.debug('SynthWorker', `command ${msg.cmd}`);
        }
        switch (msg.cmd) {
            case 'alphasynth.setLogLevel':
                Logger.logLevel = msg.level;
                break;

            case 'alphasynth.setMidiEventsFilter':
                this._setPlayedFilter(msg.mask);
                break;

            case 'alphasynth.loadBank': {
                // Clone once so the exporter bank-cache retains a full-ownership
                // copy of the buffer bytes. The live synth consumes the original
                // transferred buffer; the clone is what future inherit-path
                // exporters receive.
                const clone = msg.buffer.slice(0);
                try {
                    const info = this._synth.loadSoundBank(msg.buffer);
                    if (this._vorbisDecoder === null && this._synth.isSf3Bank(info.bankId)) {
                        this._synth.removeSoundBank(info.bankId);
                        throw new Error('SF3 sound fonts need an OGG/Vorbis decoder; this worker has none');
                    }
                    this._loadedBankBuffers.push(clone);
                    this._loadedBankIds.push(info.bankId);
                    this._output.sendToMain({ cmd: 'alphasynth.bankInfo', bankId: info.bankId, name: info.name });
                    this._output.sendToMain({ cmd: 'alphasynth.bankLoaded' });
                    if (this._midiLoaded) {
                        this._enqueueDecode(
                            DecodeRequestPlanner.fromEvents(
                                this._savedEvents,
                                this._synth.portCount,
                                this._synth.bankSelectMode
                            )
                        );
                    }
                } catch (err) {
                    const message = err instanceof Error ? err.message : String(err);
                    Logger.error('SynthWorker', `sound font load failed: ${message}`);
                    this._output.sendToMain({ cmd: 'alphasynth.soundFontLoadFailed', message });
                }
                break;
            }

            case 'alphasynth.loadMidi':
                try {
                    this._loadMidi(msg.events, msg.tempoMap, msg.timeSigMap, msg.ticksPerBeat, msg.durationTicks);
                } catch (err) {
                    this._midiLoaded = false;
                    const message = err instanceof Error ? err.message : String(err);
                    Logger.error('SynthWorker', `MIDI load failed: ${message}`);
                    this._output.sendToMain({ cmd: 'alphasynth.midiLoadFailed', message });
                }
                break;

            case 'alphasynth.play':
                this._handlePlay();
                break;

            case 'alphasynth.pause':
                this._handlePause();
                break;

            case 'alphasynth.stop':
                this._handleStop();
                break;

            case 'alphasynth.seek':
                this._handleSeek(msg.tick);
                break;

            case 'alphasynth.seekTime':
                this._handleSeekTime(msg.timeMs);
                break;

            case 'alphasynth.setPlaybackRange':
                this._handleSetPlaybackRange(msg.startTick, msg.endTick);
                break;

            case 'alphasynth.setLoopEnabled':
                // Same pattern as setPlaybackRange: state preserved, but
                // the render loop's loop check runs only when audio is on.
                this._loopEnabled = msg.enabled;
                break;

            case 'alphasynth.setVolume':
                this._synth.setMixVolume(msg.channel, msg.volume);
                break;

            case 'alphasynth.setMute':
                this._synth.setMute(msg.channel, msg.muted);
                break;

            case 'alphasynth.setSolo':
                this._synth.setSolo(msg.channel, msg.solo);
                break;

            case 'alphasynth.setMetronome':
                this._metronomeVolume = msg.volume;
                this._synth.setMetronomeVolume(msg.volume);
                break;

            case 'alphasynth.setCountIn':
                this._countInVolume = msg.volume;
                this._synth.setCountInVolume(msg.volume);
                break;

            case 'alphasynth.setPortCount':
                this._synth.portCount = msg.count;
                this._synth.setMetronomeVolume(this._metronomeVolume);
                break;

            case 'alphasynth.decodeSamples':
                this._enqueueDecode(msg.requests);
                break;

            case 'alphasynth.setMasterVolume':
                this._synth.setMasterVolume(msg.volume);
                break;

            case 'alphasynth.setReverbType':
                this._synth.setReverbType(msg.type);
                break;

            case 'alphasynth.setInterpolationMode':
                this._synth.setInterpolationMode(msg.mode);
                break;

            case 'alphasynth.setBankSelectMode':
                if (this._synth.bankSelectMode !== msg.mode) {
                    this._synth.setBankSelectMode(msg.mode);
                    // The SF3 presets planned at MIDI load were resolved with the previous mode.
                    if (this._midiLoaded) {
                        this._enqueueDecode(
                            DecodeRequestPlanner.fromEvents(this._savedEvents, this._synth.portCount, msg.mode)
                        );
                    }
                }
                break;

            case 'alphasynth.setChorusType':
                this._synth.setChorusType(msg.type);
                break;

            case 'alphasynth.setMasterTuning':
                this._synth.setMasterTuning(msg.cents);
                break;

            case 'alphasynth.applyTranspositionPitches':
                this._changeTransposition(msg.pitches, -1, 0, false);
                break;

            case 'alphasynth.setChannelTranspositionPitch':
                this._changeTransposition(null, msg.channel, msg.semitones, false);
                break;

            case 'alphasynth.removeBank': {
                this._synth.removeSoundBank(msg.bankId);
                const idx = this._loadedBankIds.indexOf(msg.bankId);
                if (idx >= 0) {
                    this._loadedBankIds.splice(idx, 1);
                    this._loadedBankBuffers.splice(idx, 1);
                }
                this._output.sendToMain({ cmd: 'alphasynth.bankRemoved', bankId: msg.bankId });
                break;
            }

            case 'alphasynth.setPlaybackSpeed':
                this._handleSetPlaybackSpeed(msg.speed);
                break;

            case 'alphasynth.resetChannelStates': {
                // alphaTab `TinySoundFont.resetChannelStates`: mixer state only;
                // voices, controllers and the playback position stay.
                const channels = this._synth.portCount * SynthConstants.MidiChannelsPerPort;
                for (let ch = 0; ch < channels; ch++) {
                    this._synth.setMute(ch, false);
                    this._synth.setSolo(ch, false);
                }
                this._changeTransposition(null, -1, 0, true);
                break;
            }

            case 'alphasynth.playOneTime':
                this._handlePlayOneTime(msg.events, msg.tempoMap, msg.timeSigMap, msg.ticksPerBeat, msg.durationTicks);
                break;

            case 'alphasynth.exporter.create':
                this._handleExporterCreate(
                    msg.exporterId,
                    msg.options,
                    msg.inheritBanks,
                    msg.events,
                    msg.tempoMap,
                    msg.timeSigMap,
                    msg.ticksPerBeat,
                    msg.durationTicks
                );
                break;

            case 'alphasynth.exporter.render':
                this._handleExporterRender(msg.exporterId, msg.milliseconds);
                break;

            case 'alphasynth.exporter.dispose':
                this._handleExporterDispose(msg.exporterId);
                break;

            case 'alphasynth.setPlaybackMode':
                this._handleSetPlaybackMode(msg.mode);
                break;

            case 'alphasynth.externalTimeUpdate':
                this._handleExternalTimeUpdate(msg.timeMs);
                break;

            case 'alphasynth.setExternalRate':
                // The media element time-stretches itself; the worker does not
                // touch `_playbackSpeed` in external mode. The field is
                // recorded for diagnostics only.
                this._externalRate = msg.rate;
                break;

            case 'alphasynth.setBackingTrackDuration':
                this._backingTrackDurationMs = msg.durationMs;
                // Mirror into the sequencer so SyncPointMath has the tail
                // boundary it needs for past-last-sync-point interpolation.
                this._sequencer.setBackingTrackDurationMs(msg.durationMs);
                break;

            case 'alphasynth.destroy':
                this._phase = GenerationPhase.Idle;
                this._sequencer.pause();
                this._synth.resetForSeek();
                this._flushOutput(this._flushFadeFrames);
                this.destroy();
                this._output.sendToMain({ cmd: 'alphasynth.destroyed' });
                break;

            case 'alphasynth.updateSyncPoints':
                this._sequencer.setSyncPoints(msg.syncPoints);
                // Parity with alphaTab's `this.tickPosition = this.tickPosition`
                // self-assign in `BackingTrackPlayer.updateSyncPoints`: when
                // sync points change mid-playback, the mapping of the current
                // external-clock time to a synth tick also changes, so the UI
                // needs a fresh positionUpdate reflecting the new anchors. Only
                // relevant in external mode; Synthesized mode doesn't use the
                // sync-point table until the mode flips.
                if (this._playbackMode === PlaybackMode.ExternalClockOnly) {
                    this._emitExternalPositionUpdate(this._externalTimeMs, true);
                }
                break;
        }
    }

    // ─── Transposition ───────────────────────────────────────────────

    /**
     * Applies one change to {@link _transposition} — the song layer
     * (`songPitches` non-null), the live layer of `liveChannel` (≥ 0), or both
     * layers cleared — and moves the sounding voices of every non-percussion
     * channel whose key shift changed by the difference (alphaTab
     * `TinySoundFont.applyTranspositionPitches` / `setChannelTranspositionPitch`).
     */
    private _changeTransposition(
        songPitches: Map<number, number> | null,
        liveChannel: number,
        liveSemitones: number,
        clear: boolean
    ): void {
        const t = this._transposition;
        const channels = t.channels();
        if (songPitches !== null) {
            for (const ch of songPitches.keys()) {
                channels.push(ch);
            }
        }
        if (liveChannel >= 0) {
            channels.push(liveChannel);
        }
        const before = new Map<number, number>();
        for (const ch of channels) {
            before.set(ch, t.keyShift(ch));
        }
        if (clear) {
            t.clear();
        }
        if (songPitches !== null) {
            t.setSong(songPitches);
        }
        if (liveChannel >= 0) {
            t.setLive(liveChannel, liveSemitones);
        }
        for (const [ch, shift] of before) {
            if (!ChannelTransposition.isPercussion(ch)) {
                this._synth.shiftVoiceKeys(ch, t.keyShift(ch) - shift);
            }
        }
    }

    // ─── Playback speed ──────────────────────────────────────────────

    /**
     * Applies a new playback-speed multiplier.
     *
     * No output flush — a slider drag must not cause dropouts. Pre-change
     * audio drains naturally through a 64-sample master micro-fade (≈ 1.5 ms
     * at 44.1 kHz) that masks the rate discontinuity. Position math rebases
     * its `_baselineFramesPlayed` snapshot to the current consumer position so
     * the old-speed portion of the buffered audio stays in old-speed units while post-
     * change frames switch to the new speed — no reported tick jump.
     */
    private _handleSetPlaybackSpeed(speed: number): void {
        // External-clock mode: the backing track element's `playbackRate`
        // property is what actually time-stretches the audio. The worker
        // records the speed for reported-time scaling (alphaTab parity:
        // reported `currentTime` = synthTime / speed) but does NOT forward
        // to the sequencer — the sequencer must stay at 1.0 in external
        // mode so `advance(samples)` consumes the exact song-samples the
        // external clock dictates (see `_handleSetPlaybackMode`).
        if (this._playbackMode === PlaybackMode.ExternalClockOnly) {
            let clamped = speed;
            if (clamped < SynthConstants.MinPlaybackSpeed) {
                clamped = SynthConstants.MinPlaybackSpeed;
            }
            if (clamped > SynthConstants.MaxPlaybackSpeed) {
                clamped = SynthConstants.MaxPlaybackSpeed;
            }
            if (clamped === this._playbackSpeed) {
                return;
            }
            this._playbackSpeed = clamped;
            this._endTimeMs = ((this._endSamples / this._sampleRate) * 1000) / clamped;
            // Re-emit a positionUpdate so the host sees the rescaled `endTime`
            // and a `currentTime` that reflects the user's new speed without
            // waiting for the next `externalTimeUpdate`.
            this._emitExternalPositionUpdate(this._externalTimeMs, true);
            return;
        }
        const oldSpeed = this._playbackSpeed;
        // Capture the current output song-sample at the OLD speed before
        // updating the baseline — this becomes the new _seekSample anchor.
        const currentSong = this._seekSample + (this._outputFramesPlayed - this._baselineFramesPlayed) * oldSpeed;
        this._sequencer.setPlaybackSpeed(speed);
        const clampedSpeed = this._sequencer.playbackSpeed;
        if (clampedSpeed === oldSpeed) {
            // No change — skip the rebase / fade / position emit to keep the
            // slider-drag fast-path allocation-free.
            return;
        }
        this._playbackSpeed = clampedSpeed;
        this._seekSample = currentSong;
        this._baselineFramesPlayed = this._outputFramesPlayed;
        this._endTimeMs = ((this._endSamples / this._sampleRate) * 1000) / this._playbackSpeed;
        this._synth.startMasterRamp(1.0, SynthWorkerHandler._speedChangeFadeSamples);
        this._sendCurrentPosition();
    }

    // ─── External-clock mode ─────────────────────────────────────────

    /**
     * Switches between {@link PlaybackMode} values. Flips the two orthogonal
     * gates (`_audioGenerationEnabled`, `_positionSource`) and always kills
     * voices + flushes the output to guarantee a clean state across the
     * transition. Paused/idle callers are expected to stop first — a live
     * mode switch is allowed but audibly abrupt.
     *
     * `ExternalClockMixed` is rejected: only `Synthesized` and
     * `ExternalClockOnly` are accepted modes.
     */
    private _handleSetPlaybackMode(mode: number): void {
        if (mode === this._playbackMode) {
            return;
        }
        if (mode !== PlaybackMode.Synthesized && mode !== PlaybackMode.ExternalClockOnly) {
            // `ExternalClockMixed` (2) and any unknown value: ignored.
            return;
        }

        // Any mode transition kills voices and flushes — the output buffer's
        // pre-transition audio would be at the wrong tempo/position.
        this._synth.resetForSeek();
        this._sequencer.pause();
        this._phase = GenerationPhase.Idle;
        this._countInDraining = false;
        this._reportPreview(false);
        this._flushOutput(this._flushFadeFrames);

        this._playbackMode = mode;
        if (mode === PlaybackMode.ExternalClockOnly) {
            this._audioGenerationEnabled = false;
            this._positionSource = PositionSource.ExternalMedia;
            this._sequencer.setNoteOnEnabled(false);
            this._synth.setMetronomeVolume(0);
            this._externalTimeMs = 0;
            this._lastExternalTimeMs = 0;
            // Sequencer speed must be 1.0 in external mode so `advance(samples)`
            // consumes exactly the number of song-samples the external clock
            // dictates. The user's `_playbackSpeed` stays intact at the handler
            // level and is applied to reported `currentTime` / `endTime` (matching
            // alphaTab's convention where user-domain time = true-synth-time /
            // speed). Restored on mode exit below.
            this._sequencer.setPlaybackSpeed(1.0);
            // No stateChanged emit: mode is orthogonal to play state. The
            // external media bridge's play/pause drives the state going
            // forward; if the host was mid-playback under synthesized mode,
            // they conceptually stay "playing" under the external clock.
        } else {
            this._audioGenerationEnabled = true;
            this._positionSource = PositionSource.SequencerOutput;
            this._sequencer.setNoteOnEnabled(true);
            this._synth.setMetronomeVolume(this._metronomeVolume);
            // Restore the sequencer's speed to the handler's view of what the
            // user last requested. Keeps mode round-trips idempotent.
            this._sequencer.setPlaybackSpeed(this._playbackSpeed);
        }
    }

    /**
     * Advances the sequencer from an external-media clock update.
     *
     * In identity mode (no sync points): `syncTimeMs === synthTimeMs`.
     * With sync points installed: the sequencer's {@link
     * MidiSequencer.syncTimeToSynthTimeMs} maps sync-time to synth-time via
     * piecewise-linear interpolation between anchors.
     *
     * The handler always reasons in *true synth-time* for advance/seek
     * decisions — the sequencer is locked at `playbackSpeed = 1.0` in external
     * mode (see `_handleSetPlaybackMode`) so `advance(samples)` consumes
     * exactly the song-samples the external clock dictates. The user's
     * `_playbackSpeed` is applied at the report boundary (alphaTab parity:
     * reported `currentTime` = true synth-time / speed, so progress bars
     * measured in "user wall-clock" scale correctly with the backing track's
     * `playbackRate`). The scrub threshold is on the sync-time delta scaled
     * by speed so scrub detection remains in user wall-clock terms.
     *
     * Small deltas use `sequencer.advance` so CC / program / pitch-bend
     * events dispatch naturally. Large or backward deltas trigger a full
     * `seek(tick, synth)` with CC replay (video scrub use case).
     */
    private _handleExternalTimeUpdate(timeMs: number): void {
        if (this._playbackMode !== PlaybackMode.ExternalClockOnly) {
            return;
        }

        const sequencer = this._sequencer;
        const converter = sequencer.converter;
        if (converter === null) {
            return;
        }

        const prevSyncMs = this._lastExternalTimeMs;
        const syncDeltaMs = timeMs - prevSyncMs;
        this._externalTimeMs = timeMs;
        this._lastExternalTimeMs = timeMs;

        // Translate sync-time → true synth-time for all song-domain math.
        // In identity mode (no sync points) these equal sync-time exactly.
        const prevSynthMs = sequencer.syncTimeToSynthTimeMs(prevSyncMs);
        const synthTimeMs = sequencer.syncTimeToSynthTimeMs(timeMs);
        const synthDeltaMs = synthTimeMs - prevSynthMs;

        const targetTick = sequencer.syncTimeToTick(timeMs);

        // Scrub threshold is in user-wall-clock units. The backing-track
        // element plays at rate `_playbackSpeed`, so syncDelta ticks up
        // `_playbackSpeed` × as fast as wall-clock. Scaling the threshold
        // keeps "user is scrubbing vs watching" detection robust across
        // speed changes.
        const threshold = SynthWorkerHandler._externalAdvanceThresholdMs * this._playbackSpeed;
        const isScrub = syncDeltaMs < 0 || syncDeltaMs > threshold;

        if (isScrub) {
            // Scrub path: full seek with CC replay so channel state is
            // correct at the target tick (important for video scrubbing).
            this._synth.resetForSeek();
            sequencer.seek(targetTick, this._synth);
        } else if (synthDeltaMs > 0) {
            // Small forward delta: advance the sequencer by the equivalent
            // number of *true-synth-samples*. Dispatching via advance lets
            // MIDI-event subscribers observe CC/program events in natural
            // order. Sequencer speed is locked at 1.0 in external
            // mode so the advance math is unambiguous.
            const samples = Math.round((synthDeltaMs / 1000) * this._sampleRate);
            if (samples > 0) {
                // Ensure the sequencer is in the "playing" state so
                // advance() does work; noteOn is suppressed by the
                // sequencer-level gate, not by the isPlaying flag.
                if (!sequencer.isPlaying) {
                    sequencer.play();
                }
                const firstEvent = sequencer.eventIndex;
                sequencer.advance(this._synth, samples);
                if (this._playedFilter !== null) {
                    this._recordPlayed(firstEvent, 0);
                    this._sendPlayed(0, true);
                }
            }
        }
        // syncDeltaMs === 0 OR synthDeltaMs <= 0: no-op but still emit
        // positionUpdate so hosts that poll (e.g. requestAnimationFrame-driven
        // scrubs) see a position. The latter case can occur if two adjacent
        // sync-time samples land on the same sync-point plateau.
        this._emitExternalPositionUpdate(timeMs, isScrub);
        this._checkExternalFinish(targetTick);
    }

    /**
     * Ends or loops playback once the external clock reaches the end of the
     * song or the playback range (alphaTab `BackingTrackPlayer.checkForFinish`):
     * `finished` is reported, then playback either restarts at the range start
     * (loop) or stops there. Either way the media element is asked to seek to
     * the range start through `externalSeek`. Only a playing player finishes.
     */
    private _checkExternalFinish(tick: number): void {
        if (this._phase !== GenerationPhase.Playing) {
            return;
        }
        const endTick = this._rangeEndTick > 0 ? this._rangeEndTick : this._endTicks;
        if (tick < endTick) {
            return;
        }
        Logger.debug('SynthWorker', `external clock reached the end (tick ${tick}); loop=${this._loopEnabled}`);
        this._output.sendToMain({ cmd: 'alphasynth.finished' });
        if (this._loopEnabled) {
            const startTick = this._rangeEndTick > 0 ? this._rangeStartTick : 0;
            this._synth.resetForSeek();
            this._sequencer.seek(startTick, this._synth);
            const converter = this._sequencer.converter;
            this._seekSample = converter !== null ? converter.ticksToSamples(startTick) : 0;
            this._sendPosition(startTick, ((this._seekSample / this._sampleRate) * 1000) / this._playbackSpeed, true);
            this._requestExternalMediaSeek(startTick);
        } else {
            this._resetToStopped();
        }
    }

    /**
     * Asks the host to move the external media to the time that corresponds to
     * `tick`, and treats that time as the current external clock so the update
     * that follows the media's seek is not mistaken for a scrub.
     */
    private _requestExternalMediaSeek(tick: number): void {
        const converter = this._sequencer.converter;
        const synthTimeMs = converter !== null ? (converter.ticksToSamples(tick) / this._sampleRate) * 1000 : 0;
        const syncTimeMs = this._sequencer.synthTimeToSyncTimeMs(synthTimeMs);
        this._externalTimeMs = syncTimeMs;
        this._lastExternalTimeMs = syncTimeMs;
        this._output.sendToMain({ cmd: 'alphasynth.externalSeek', timeMs: syncTimeMs });
    }

    /**
     * Emits a `positionUpdate` from the current external-clock state. The
     * reported `currentTime` is the true synth-time divided by
     * `_playbackSpeed` so UIs measuring wall-clock progress scale with the
     * user's speed setting (alphaTab parity). `currentTick` is always the
     * true song-tick — piano-roll / note-highlight UIs anchored on song
     * content move with the song regardless of speed.
     */
    private _emitExternalPositionUpdate(syncTimeMs: number, isSeek: boolean): void {
        const sequencer = this._sequencer;
        const synthTimeMs = sequencer.syncTimeToSynthTimeMs(syncTimeMs);
        const tick = Math.floor(Math.min(sequencer.currentTick, this._endTicks));
        const speed = this._playbackSpeed > 0 ? this._playbackSpeed : 1.0;
        this._sendPosition(tick, synthTimeMs / speed, isSeek);
    }

    /**
     * Called when the output reports how many frames of `epoch` it has played.
     * This is the output-driven position signal; reports of an epoch other than
     * the current one are stale (they were counted before a flush) and ignored,
     * except that a pending pause collects the frames its fade played.
     *
     * @param epoch        Epoch the consumer was playing (see {@link ISynthAudioSink.flush}).
     * @param totalFrames  Frames played in that epoch.
     */
    onSamplesPlayed(epoch: number, totalFrames: number): void {
        if (epoch !== this._epoch) {
            if (
                this._phase === GenerationPhase.PauseFade &&
                epoch === this._pauseEpoch &&
                totalFrames > this._pausePlayed
            ) {
                this._pausePlayed = totalFrames;
            }
            return;
        }
        this._outputFramesPlayed = totalFrames;

        // The first report of the post-pause epoch follows the final report of
        // the faded epoch, so `_pausePlayed` is now exact.
        if (this._phase === GenerationPhase.PauseFade) {
            this._completePause();
            return;
        }

        // External-clock mode: position is driven by `externalTimeUpdate`,
        // not by output frames. Silence consumption must not drift position.
        if (this._positionSource !== PositionSource.SequencerOutput) {
            return;
        }

        // Don't report position when paused — silence consumption would drift the position.
        if (!this._sequencer.isPlaying) {
            return;
        }

        this._activateSegments(totalFrames);
        if (this._playedHead < this._playedEvents.length) {
            this._sendPlayed(totalFrames, false);
        }

        // Count-in and preview audio is not song time.
        if (
            this._phase !== GenerationPhase.CountIn &&
            !this._countInDraining &&
            this._phase !== GenerationPhase.OneTime &&
            this._phase !== GenerationPhase.OneTimeDrain &&
            (totalFrames - this._lastPositionFrames >= this._positionIntervalFrames ||
                (this._lastPositionFrames === 0 && totalFrames > 0))
        ) {
            this._lastPositionFrames = totalFrames;
            this._sendPositionForSample(this._clampSample(this._currentSegmentSample(totalFrames)), false);
        }

        // Generation is done and the output has consumed every frame of it.
        if (totalFrames >= this._totalFramesGenerated) {
            if (this._phase === GenerationPhase.FinishDrain) {
                this._handlePlaybackFinished();
            } else if (this._phase === GenerationPhase.OneTimeDrain) {
                this._restoreMainAfterOneTime(true);
            }
        }
    }

    /** Song sample of output frame `frames` in the current position segment. */
    private _currentSegmentSample(frames: number): number {
        return this._seekSample + (frames - this._baselineFramesPlayed) * this._playbackSpeed;
    }

    /** Queues a position segment starting at output frame `startFrame` of the current epoch. */
    private _queueSegment(startFrame: number, songSample: number, kind: OutputSegmentKind): void {
        if (this._segmentCount === SynthWorkerHandler._maxSegments) {
            // More transitions buffered than tracked (loops far shorter than the
            // buffer): drop the oldest, its audio is reported as the next part.
            this._activateSegment();
        }
        const i = this._segmentCount;
        this._segmentFrames[i] = startFrame;
        this._segmentSamples[i] = songSample;
        this._segmentKinds[i] = kind;
        this._segmentCount++;
    }

    /** Makes every queued segment whose start frame the output has reached the current one. */
    private _activateSegments(frames: number): void {
        while (this._segmentCount > 0 && this._segmentFrames[0] <= frames) {
            this._activateSegment();
        }
    }

    private _activateSegment(): void {
        this._baselineFramesPlayed = this._segmentFrames[0];
        this._seekSample = this._segmentSamples[0];
        const kind = this._segmentKinds[0];
        for (let i = 1; i < this._segmentCount; i++) {
            this._segmentFrames[i - 1] = this._segmentFrames[i];
            this._segmentSamples[i - 1] = this._segmentSamples[i];
            this._segmentKinds[i - 1] = this._segmentKinds[i];
        }
        this._segmentCount--;
        if (kind === OutputSegmentKind.Loop) {
            this._output.sendToMain({ cmd: 'alphasynth.finished' });
        } else {
            this._countInDraining = false;
        }
    }

    // ─── Played events ───────────────────────────────────────────────

    private _setPlayedFilter(mask: Int32Array): void {
        let any = false;
        for (let i = 0; i < mask.length; i++) {
            if (mask[i] === 1) {
                any = true;
                break;
            }
        }
        this._playedFilter = any ? mask : null;
        if (!any) {
            this._clearPlayed();
        }
    }

    /**
     * Queues the events the sequencer dispatched from index `firstEvent` up to
     * its current index that pass the filter, as played at output frame `frame`.
     */
    private _recordPlayed(firstEvent: number, frame: number): void {
        const mask = this._playedFilter!;
        const sequencer = this._sequencer;
        const end = sequencer.eventIndex;
        for (let i = firstEvent; i < end; i++) {
            const ev = sequencer.eventAt(i);
            const code = MidiEventTypeCodes.fromTag(ev.type);
            if (code >= 0 && code < mask.length && mask[code] === 1) {
                this._playedEvents.push(ev);
                this._playedFrames.push(frame);
            }
        }
    }

    /**
     * Sends `midiEventsPlayed` with the queued events the output has reached
     * (`frames` played in the current epoch), or all of them, in dispatch order.
     */
    private _sendPlayed(frames: number, all: boolean): void {
        const events: Array<MidiEvent> = [];
        let head = this._playedHead;
        while (head < this._playedEvents.length && (all || this._playedFrames[head] <= frames)) {
            events.push(this._playedEvents[head]);
            head++;
        }
        this._playedHead = head;
        if (head === this._playedEvents.length) {
            this._clearPlayed();
        }
        if (events.length > 0) {
            this._output.sendToMain({ cmd: 'alphasynth.midiEventsPlayed', events: events });
        }
    }

    /** Drops queued events whose audio will not be played (flush) or is no longer of interest. */
    private _clearPlayed(): void {
        this._playedEvents.splice(0, this._playedEvents.length);
        this._playedFrames.splice(0, this._playedFrames.length);
        this._playedHead = 0;
    }

    /** Called by the platform host when the sink has space for more audio. */
    requestRender(): void {
        this._scheduleRender();
    }

    // ─── MIDI loading ────────────────────────────────────────────────

    private _loadMidi(
        events: Array<MidiEvent>,
        tempoMap: Array<MidiTempoEvent>,
        timeSigMap: Array<MidiTimeSigEvent>,
        ticksPerBeat: number,
        durationTicks: number
    ): void {
        // Parity with alphaTab's "stop-then-load" sequence: if playback was
        // active, first stop cleanly — kill voices, flush the output so no
        // stale audio from the previous MIDI reaches the output, and emit
        // `stateChanged(false)`. Idle callers (cold load) skip this branch and
        // incur no extra work.
        const wasActive = this._phase !== GenerationPhase.Idle;
        if (wasActive) {
            this._resetToStopped();
        }

        // Save for count-in replay.
        this._savedEvents = events;
        this._savedTempoMap = tempoMap;
        this._savedTimeSigMap = timeSigMap;
        this._savedTicksPerBeat = ticksPerBeat;
        this._savedDurationTicks = durationTicks;

        this._loadMidiIntoSequencer(events, tempoMap, timeSigMap, ticksPerBeat, durationTicks);
        this._phase = GenerationPhase.Idle;
        this._countInDraining = false;
        this._midiLoaded = true;
        this._enqueueDecode(DecodeRequestPlanner.fromEvents(events, this._synth.portCount, this._synth.bankSelectMode));

        this._mainConverter = this._sequencer.converter;

        // Send initial position so the UI gets the effective end values immediately.
        // When `_resetToStopped` already emitted a stop-style positionUpdate
        // above, this supersedes it with the new MIDI's `endTick` / `endTime`.
        this._sendPosition(0, 0, true);

        Logger.info('SynthWorker', `MIDI loaded: ${events.length} events, ${durationTicks} ticks`);
        const converter = this._mainConverter;
        const originalTempo = converter !== null ? converter.tempoBpmAtTick(0) : 0;
        this._output.sendToMain({
            cmd: 'alphasynth.midiLoaded',
            endTick: this._endTicks,
            endTime: this._endTimeMs,
            originalTempo: originalTempo,
            modifiedTempo: originalTempo * this._playbackSpeed
        });
    }

    /** Loads a MIDI file into the sequencer and updates synth/duration state. */
    private _loadMidiIntoSequencer(
        events: Array<MidiEvent>,
        tempoMap: Array<MidiTempoEvent>,
        timeSigMap: Array<MidiTimeSigEvent>,
        ticksPerBeat: number,
        durationTicks: number
    ): void {
        const midiFile: MidiFile = {
            format: 0,
            ticksPerBeat: ticksPerBeat,
            tempoMap: tempoMap,
            timeSigMap: timeSigMap,
            events: events,
            durationTicks: durationTicks,
            portCount: 1
        };
        this._sequencer.load(midiFile, this._sampleRate);
        this._synth.setTempo(TickSampleConverter.sanitizeMicrosecondsPerBeat(tempoMap[0].microsecondsPerBeat));
        const timeSig = timeSigMap.length > 0 ? timeSigMap[0] : null;
        this._synth.setTimeSignature(
            timeSig !== null ? timeSig.numerator : 4,
            timeSig !== null ? timeSig.denominatorPow : 2,
            24,
            8
        );
        this._synth.resetMetronomePosition();

        // Display duration = real MIDI boundaries. The ramp is an internal
        // synthesis detail — position is clamped in onSamplesPlayed.
        // `_endSamples` and `_endTicks` are song-units (speed-agnostic);
        // `_endTimeMs` is wall-clock (the user's perceived elapsed time).
        this._endSamples = this._sequencer.durationSamples;
        this._endTicks = durationTicks;
        this._endTimeMs = ((this._endSamples / this._sampleRate) * 1000) / this._playbackSpeed;

        this._seekSample = 0;
        // Only reset phase from finish states. Other callers (_handlePlay, _handleStop)
        // set the phase themselves before or after this call. This avoids clobbering
        // the phase that _handlePlay is about to set to CountIn or Playing.
        if (this._phase === GenerationPhase.FinishRamp || this._phase === GenerationPhase.FinishDrain) {
            this._phase = GenerationPhase.Idle;
        }
    }

    // ─── Playback control ────────────────────────────────────────────

    /**
     * Starts playback at the current position. Rejected (no message) unless
     * a MIDI is loaded and the player is paused or stopped — alphaTab
     * `AlphaSynthBase.play` returns `false` in that case.
     */
    private _handlePlay(): void {
        if (!this._midiLoaded) {
            return;
        }
        if (this._phase === GenerationPhase.PauseFade) {
            this._completePause();
        }
        if (this._phase !== GenerationPhase.Idle) {
            return;
        }
        // External-clock mode: no count-in, no rendered audio. Just
        // unpause the sequencer so externalTimeUpdate can advance it,
        // and emit stateChanged so host UI tracks the visible state.
        if (this._playbackMode === PlaybackMode.ExternalClockOnly) {
            this._phase = GenerationPhase.Playing;
            this._sequencer.play();
            this._output.sendToMain({ cmd: 'alphasynth.stateChanged', isPlaying: true, stopped: false });
            return;
        }
        if (this._countInVolume > 0) {
            this._startCountIn(this._sequencer.currentTick, false);
        } else {
            this._phase = GenerationPhase.Playing;
            this._countInDraining = false;
            this._sequencer.play();
            this._synth.startMasterRamp(1.0, 0);
            this._synth.setMetronomeVolume(this._metronomeVolume);
        }
        this._flushOutput(this._flushFadeFrames);
        this._output.sendToMain({ cmd: 'alphasynth.stateChanged', isPlaying: true, stopped: false });
        this._awaitingDecode = this._decodeQueue.length > 0;
        this._scheduleRender();
    }

    /**
     * Loads and starts the count-in that leads into `songTick`: one bar at
     * the tempo and meter of `songTick`, extended to the beat `songTick`
     * falls on so the song continues on the count-in's click grid (alphaTab
     * `MidiFileSequencer.generateCountInMidi`). Channel state is brought to
     * `songTick` first so the song needs no reset at the hand-over.
     *
     * @param reloadMain The sequencer holds a count-in, not the main MIDI.
     */
    private _startCountIn(songTick: number, reloadMain: boolean): void {
        if (reloadMain) {
            this._loadMainIntoSequencer();
        }
        this._countInResumeTick = songTick;
        this._synth.resetForSeek();
        this._sequencer.seek(songTick, this._synth);

        const tpb = this._savedTicksPerBeat;
        const tempoUs = SynthWorkerHandler._tempoAt(this._savedTempoMap, songTick);
        let numerator = 4;
        let denomPow = 2;
        for (let i = 0; i < this._savedTimeSigMap.length && this._savedTimeSigMap[i].ticks <= songTick; i++) {
            numerator = this._savedTimeSigMap[i].numerator;
            denomPow = this._savedTimeSigMap[i].denominatorPow;
        }
        let intervalTicks = tpb * (4 / (1 << denomPow));
        let clicks = numerator;
        let shortenTicks = 0;
        // One tick of tolerance for the rounding of seek positions.
        const next = MidiSequencer.findMetronomeClick(
            this._savedEvents,
            this._savedTimeSigMap,
            tpb,
            this._savedDurationTicks,
            songTick - 1
        );
        if (next !== null) {
            const distance = next.tick > songTick ? next.tick - songTick : 0;
            if (distance < next.intervalTicks) {
                numerator = next.beatsPerBar;
                denomPow = next.denominatorPow;
                intervalTicks = next.intervalTicks;
                clicks = numerator + next.beatInBar;
                shortenTicks = distance;
            }
        }

        this._loadMidiIntoSequencer(
            [],
            [{ ticks: 0, microsecondsPerBeat: tempoUs }],
            [{ ticks: 0, numerator: numerator, denominatorPow: denomPow }],
            tpb,
            clicks * intervalTicks - shortenTicks
        );
        this._phase = GenerationPhase.CountIn;
        this._countInDraining = false;
        this._synth.setMetronomeVolume(this._countInVolume);
        this._sequencer.play();
        this._synth.startMasterRamp(1.0, 0);
    }

    /** Tempo (µs per beat, sanitised) in effect at `tick`. */
    private static _tempoAt(tempoMap: Array<MidiTempoEvent>, tick: number): number {
        let us = tempoMap.length > 0 ? tempoMap[0].microsecondsPerBeat : 500000;
        for (let i = 1; i < tempoMap.length && tempoMap[i].ticks <= tick; i++) {
            us = tempoMap[i].microsecondsPerBeat;
        }
        return TickSampleConverter.sanitizeMicrosecondsPerBeat(us);
    }

    private _handlePause(): void {
        // External-clock mode: no audio ramp; just freeze the sequencer.
        if (this._playbackMode === PlaybackMode.ExternalClockOnly) {
            this._phase = GenerationPhase.Idle;
            this._sequencer.pause();
            this._output.sendToMain({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: false });
            return;
        }
        // Already paused or stopped: nothing to report (alphaTab `pause` guard).
        if (this._phase === GenerationPhase.Idle || this._phase === GenerationPhase.PauseFade) {
            return;
        }
        // Pausing a preview ends it; the main MIDI returns at its position.
        if (this._phase === GenerationPhase.OneTime || this._phase === GenerationPhase.OneTimeDrain) {
            this._restoreMainAfterOneTime(false);
            return;
        }
        this._pauseEpoch = this._epoch;
        this._pausePlayed = this._outputFramesPlayed;
        this._pauseSeekSample = this._seekSample;
        this._pauseBaseline = this._baselineFramesPlayed;
        this._pauseSpeed = this._playbackSpeed;
        this._pauseSegmentFrames = this._segmentCount > 0 ? this._segmentFrames[0] : -1;
        this._pauseSegmentSample = this._segmentCount > 0 ? this._segmentSamples[0] : 0;
        this._pauseReloadMain = this._phase === GenerationPhase.CountIn;
        this._pauseInCountIn = this._phase === GenerationPhase.CountIn || this._countInDraining;
        this._countInDraining = false;
        this._phase = GenerationPhase.PauseFade;
        this._sequencer.pause();
        this._flushOutput(this._rampSamples);
        this._output.sendToMain({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: false });
    }

    /**
     * Ends a pause: seeks the sequencer (with CC replay) to the output position
     * reached when the consumer's fade ended. Called on the first report of the
     * post-pause epoch, or early with the best known position when play arrives
     * before that report. A pause during the count-in returns to the tick the
     * count-in leads into.
     */
    private _completePause(): void {
        this._phase = GenerationPhase.Idle;
        this._synth.resetForSeek();
        if (this._pauseReloadMain) {
            this._loadMainIntoSequencer();
        }
        let outputSample: number;
        if (this._pauseSegmentFrames >= 0 && this._pausePlayed >= this._pauseSegmentFrames) {
            outputSample = this._pauseSegmentSample + (this._pausePlayed - this._pauseSegmentFrames) * this._pauseSpeed;
        } else if (this._pauseInCountIn) {
            const conv = this._sequencer.converter;
            outputSample = conv !== null ? conv.ticksToSamples(this._countInResumeTick) : 0;
        } else {
            outputSample = this._pauseSeekSample + (this._pausePlayed - this._pauseBaseline) * this._pauseSpeed;
        }
        const seekTo = this._clampSample(outputSample);
        const converter = this._sequencer.converter;
        if (converter !== null) {
            // Pass `_synth` so past CCs, programs, pitch bend, etc. are
            // re-applied — otherwise resume-after-pause starts from GM
            // defaults (e.g. CC7=100) instead of the MIDI's pre-pause
            // state (e.g. CC7=72), producing a ~5.8 dB volume jump.
            this._sequencer.seek(converter.samplesToTicks(seekTo), this._synth);
        }
        this._seekSample = seekTo;
        this._baselineFramesPlayed = this._outputFramesPlayed;
        this._segmentCount = 0;
        this._sendCurrentPosition();
    }

    /**
     * Stops playback and rewinds to the playback range start (tick 0 without
     * a range), cancelling a count-in or one-time preview. Ignored before a
     * MIDI is loaded (alphaTab `AlphaSynthBase.stop`).
     */
    private _handleStop(): void {
        if (!this._midiLoaded) {
            return;
        }
        // Reload the real MIDI first (in case we were in count-in or preview
        // mode) so `_resetToStopped` seeks in the song.
        this._loadMainIntoSequencer();
        this._resetToStopped();
    }

    /** Loads the saved main MIDI into the sequencer (after a count-in or preview). */
    private _loadMainIntoSequencer(): void {
        this._loadMidiIntoSequencer(
            this._savedEvents,
            this._savedTempoMap,
            this._savedTimeSigMap,
            this._savedTicksPerBeat,
            this._savedDurationTicks
        );
    }

    /**
     * Common reset path for stop, natural end and mid-play `loadMidi`.
     *
     * Kills every active voice, seeks the sequencer (with CC replay) to the
     * playback range start or tick 0, flushes the output so no stale audio is
     * replayed, and emits the seek-flagged `positionUpdate` +
     * `stateChanged(stopped=true)` pair. Does NOT reload the MIDI itself —
     * callers that need the underlying sequencer content swapped must invoke
     * `_loadMidiIntoSequencer(...)` first.
     */
    private _resetToStopped(): void {
        this._phase = GenerationPhase.Idle;
        this._reportPreview(false);
        this._countInDraining = false;

        this._synth.startMasterRamp(1.0, 0);
        this._sequencer.pause();
        this._synth.resetForSeek();
        const startTick = this._rangeEndTick > 0 ? this._rangeStartTick : 0;
        this._sequencer.seek(startTick, this._synth);
        const converter = this._sequencer.converter;
        this._seekSample = converter !== null ? converter.ticksToSamples(startTick) : 0;
        this._flushOutput(this._flushFadeFrames);

        this._sendPosition(startTick, ((this._seekSample / this._sampleRate) * 1000) / this._playbackSpeed, true);
        this._output.sendToMain({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: true });
        if (this._playbackMode === PlaybackMode.ExternalClockOnly) {
            this._requestExternalMediaSeek(startTick);
        }
    }

    /**
     * Sets (`endTick > 0`) or clears the playback range. Setting a range seeks
     * to its start; either way `playbackRangeChanged` reports the stored range
     * (alphaTab `AlphaSynthBase.playbackRange` setter).
     */
    private _handleSetPlaybackRange(startTick: number, endTick: number): void {
        const end = endTick > 0 ? endTick : 0;
        const start = end > 0 && startTick > 0 ? (startTick < end ? startTick : end) : 0;
        this._rangeStartTick = start;
        this._rangeEndTick = end;
        if (end > 0 && this._midiLoaded) {
            this._handleSeek(start);
        }
        this._output.sendToMain({ cmd: 'alphasynth.playbackRangeChanged', startTick: start, endTick: end });
    }

    /**
     * Seeks to a main-song time in the reported (playback-speed scaled)
     * milliseconds of `positionUpdate.currentTime`, through the main MIDI's
     * tempo map — also while a count-in or preview holds the sequencer.
     */
    private _handleSeekTime(timeMs: number): void {
        const converter = this._mainConverter;
        if (converter === null) {
            return;
        }
        const ms = timeMs > 0 ? timeMs : 0;
        this._handleSeek(converter.samplesToTicks(Math.round(((ms * this._playbackSpeed) / 1000) * this._sampleRate)));
    }

    private _handleSeek(requestedTick: number): void {
        // Seeks stay inside the playback range (alphaTab `MidiFileSequencer.mainSeek`).
        let tick = requestedTick > 0 ? requestedTick : 0;
        if (this._rangeEndTick > 0) {
            if (tick < this._rangeStartTick) {
                tick = this._rangeStartTick;
            } else if (tick > this._rangeEndTick) {
                tick = this._rangeEndTick;
            }
        }

        // A seek during a preview moves the main position the preview returns to.
        if (this._phase === GenerationPhase.OneTime || this._phase === GenerationPhase.OneTimeDrain) {
            this._savedMainTick = tick;
            return;
        }

        // Seeking during count-in restarts the count-in, now leading into the
        // requested tick. The count-in is audible the way the user asked for
        // it; we do NOT skip ahead into the song.
        if (this._phase === GenerationPhase.CountIn) {
            this._startCountIn(tick, true);
            this._flushOutput(this._flushFadeFrames);
            const countInConverter = this._sequencer.converter;
            const seekTimeMs =
                countInConverter !== null
                    ? ((countInConverter.ticksToSamples(tick) / this._sampleRate) * 1000) / this._playbackSpeed
                    : 0;
            // Report the song-side target so the UI cursor reflects the user's
            // action. endTick stays at the count-in until the hand-over.
            this._sendPosition(tick, seekTimeMs, true);
            this._scheduleRender();
            return;
        }

        // Seeking while paused or stopped only moves the position; a pending
        // pause is superseded by the seek target. Otherwise playback continues
        // from the target.
        if (this._phase === GenerationPhase.PauseFade) {
            this._phase = GenerationPhase.Idle;
            if (this._pauseReloadMain) {
                this._loadMainIntoSequencer();
            }
        } else if (this._phase !== GenerationPhase.Idle) {
            this._phase = GenerationPhase.Playing;
        }
        this._countInDraining = false;
        // Reset first, then seek with replay — the replay will re-apply past CCs,
        // program changes, pitch bend, etc. from scratch onto a clean synth.
        this._synth.resetForSeek();
        this._sequencer.seek(tick, this._synth);
        const converter = this._sequencer.converter;
        this._seekSample = converter !== null ? converter.ticksToSamples(tick) : 0;

        this._flushOutput(this._flushFadeFrames);

        // Send seek position to main thread.
        this._sendPosition(tick, ((this._seekSample / this._sampleRate) * 1000) / this._playbackSpeed, true);

        if (this._playbackMode === PlaybackMode.ExternalClockOnly) {
            this._requestExternalMediaSeek(tick);
        }
        this._scheduleRender();
    }

    // ─── Count-in → song transition ──────────────────────────────────

    /**
     * Called when the count-in sequencer finishes. Seamlessly switches to the
     * real MIDI at `_countInResumeTick` without flushing the output (so the
     * last click's audio stays buffered and is heard); song positions start
     * once the output has played the count-in frames.
     */
    private _switchToSong(): void {
        const countInFrames = this._totalFramesGenerated;

        this._phase = GenerationPhase.Playing;
        // Don't call resetForSeek() — the last click's percussion voice must
        // ring out naturally into the song. `_startCountIn` already brought the
        // channels to the resume tick, so the replay below only re-applies it.
        this._loadMainIntoSequencer();
        const tick = this._countInResumeTick;
        this._sequencer.seek(tick, this._synth);
        const converter = this._sequencer.converter;
        this._queueSegment(
            countInFrames,
            converter !== null ? converter.ticksToSamples(tick) : 0,
            OutputSegmentKind.SongStart
        );
        this._countInDraining = true;
        this._synth.setMetronomeVolume(this._metronomeVolume);
        this._sequencer.play();
        this._synth.startMasterRamp(1.0, 0);
        this._output.sendToMain({ cmd: 'alphasynth.countInFinished' });
    }

    // ─── One-time MIDI preview (editing context) ─────────────────────

    /**
     * Starts a one-time MIDI preview. Active main playback (including a
     * count-in or a pause fade) is paused first, like alphaTab
     * `AlphaSynthBase.playOneTimeMidiFile`: `stateChanged(paused)` is sent and
     * the main position is remembered for the preview's end. The preview
     * itself is reported only as `previewChanged(true)`: no `stateChanged` and
     * no `positionUpdate` while it plays.
     *
     * A preview of zero duration ends after its first render block.
     *
     * Re-entrance (a preview is active): kills its voices via
     * `resetForSeek()`, loads the new preview MIDI, and keeps the
     * previously captured main tick. Only the latest preview's natural
     * end fires `oneTimeFinished`.
     *
     * The preview ends without a finish ramp: the render loop writes a last
     * block with a micro fade-out, the output plays everything buffered, then
     * `_restoreMainAfterOneTime` brings the main MIDI back. The metronome is
     * hard-silent during the preview.
     */
    private _handlePlayOneTime(
        events: Array<MidiEvent>,
        tempoMap: Array<MidiTempoEvent>,
        timeSigMap: Array<MidiTimeSigEvent>,
        ticksPerBeat: number,
        durationTicks: number
    ): void {
        const isReentrance = this._phase === GenerationPhase.OneTime || this._phase === GenerationPhase.OneTimeDrain;
        if (isReentrance) {
            // Kill the current preview's voices before loading the next.
            this._synth.resetForSeek();
        } else {
            if (this._phase === GenerationPhase.PauseFade) {
                this._completePause();
            }
            if (this._phase === GenerationPhase.Idle) {
                this._savedMainTick = this._sequencer.currentTick;
            } else {
                this._savedMainTick = this._currentMainTick();
                this._sequencer.pause();
                this._countInDraining = false;
                this._output.sendToMain({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: false });
            }
        }

        this._phase = GenerationPhase.OneTime;
        this._countInDraining = false;
        // Metronome is hard-silent during the preview (editing context has
        // no use for it; restored by `_restoreMainAfterOneTime`).
        this._synth.setMetronomeVolume(0);

        // A zero-duration preview (all events at tick 0) is given one tick so that the sequencer reports its end.
        this._loadMidiIntoSequencer(events, tempoMap, timeSigMap, ticksPerBeat, durationTicks > 0 ? durationTicks : 1);
        this._enqueueDecode(DecodeRequestPlanner.fromEvents(events, this._synth.portCount, this._synth.bankSelectMode));
        this._awaitingDecode = this._decodeQueue.length > 0;
        this._seekSample = 0;
        this._sequencer.play();
        this._synth.startMasterRamp(1.0, 0);
        this._flushOutput(this._flushFadeFrames);

        this._reportPreview(true);
        this._scheduleRender();
    }

    /**
     * Sends `previewChanged` when the preview state differs from the last one
     * reported. `stateChanged` and `positionUpdate` describe the main song only.
     */
    private _reportPreview(isPreviewing: boolean): void {
        if (this._previewReported === isPreviewing) {
            return;
        }
        this._previewReported = isPreviewing;
        this._output.sendToMain({ cmd: 'alphasynth.previewChanged', isPreviewing: isPreviewing });
    }

    /** Main-song tick the output is playing (or the count-in leads into). */
    private _currentMainTick(): number {
        if (this._phase === GenerationPhase.CountIn || this._countInDraining) {
            return this._countInResumeTick;
        }
        const converter = this._sequencer.converter;
        if (converter === null) {
            return 0;
        }
        return converter.samplesToTicks(this._clampSample(this._currentSegmentSample(this._outputFramesPlayed)));
    }

    /**
     * Ends the one-time preview: kill voices, reload the main MIDI from
     * `_savedEvents`, seek the sequencer to `_savedMainTick` with CC replay,
     * restore the metronome volume, and return to `Idle`. Main playback is
     * NOT resumed — the host brings it out of paused state deliberately.
     *
     * Emits `oneTimeFinished` (natural end) or `stateChanged(paused)` (ended by
     * `pause`), then `previewChanged(false)` and a seek-flagged `positionUpdate`
     * carrying the restored main tick + main endTick.
     */
    private _restoreMainAfterOneTime(naturalEnd: boolean): void {
        this._synth.resetForSeek();
        this._sequencer.pause();

        // Reload the main MIDI (durationTicks, endSamples, endTicks, endTimeMs
        // are restored to main's values by `_loadMidiIntoSequencer`).
        this._loadMainIntoSequencer();

        // Seek back to where main was before the preview started. The CC
        // replay (passing `_synth`) restores past program changes, pitch
        // bend, and CC state onto the now-silenced synth.
        this._sequencer.seek(this._savedMainTick, this._synth);
        const converter = this._sequencer.converter;
        this._seekSample = converter !== null ? converter.ticksToSamples(this._savedMainTick) : 0;

        this._phase = GenerationPhase.Idle;
        this._synth.setMetronomeVolume(this._metronomeVolume);
        this._synth.startMasterRamp(1.0, 0);
        this._flushOutput(this._flushFadeFrames);

        if (naturalEnd) {
            this._output.sendToMain({ cmd: 'alphasynth.oneTimeFinished' });
        } else {
            // alphaTab reports the pause that ends a preview; the main song stays paused either way.
            this._output.sendToMain({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: false });
        }
        this._reportPreview(false);
        this._sendPosition(
            this._savedMainTick,
            ((this._seekSample / this._sampleRate) * 1000) / this._playbackSpeed,
            true
        );
    }

    // ─── Loop (seamless, in render loop) ────────────────────────────

    /**
     * Seamless loop: seek sequencer to start, reset synth, continue generating.
     * No flush — pre-loop audio stays buffered and plays out naturally; a
     * loop segment starts the positions at the loop-start tick (and reports
     * `finished`) when the output reaches the first frame of the new pass.
     */
    private _loopToStart(): void {
        const startTick = this._rangeEndTick > 0 ? this._rangeStartTick : 0;
        const conv = this._sequencer.converter;
        const startSample = conv !== null ? conv.ticksToSamples(startTick) : 0;

        // Reset first, then seek with replay so the loop point inherits any CCs
        // / programs / pitch bend set before `startTick`. For loops starting at
        // tick 0 the replay is a no-op (no past events) and costs nothing.
        this._synth.resetForSeek();
        this._sequencer.seek(startTick, this._synth);
        this._synth.resetMetronomePosition();

        this._queueSegment(this._totalFramesGenerated, startSample, OutputSegmentKind.Loop);

        this._synth.startMasterRamp(1.0, 0);
        this._synth.setMetronomeVolume(this._metronomeVolume);
    }

    // ─── Finish handling (output-driven, FinishDrain) ────────────────

    /**
     * Called when the output has consumed all generated audio after the
     * end-of-song ramp completed (non-loop case). Reports `finished`, then
     * stops at the playback range start like alphaTab (`finished.trigger();
     * this.stop();`).
     */
    private _handlePlaybackFinished(): void {
        this._synth.setMetronomeVolume(0);
        Logger.debug('SynthWorker', 'playback finished');
        this._output.sendToMain({ cmd: 'alphasynth.finished' });
        this._resetToStopped();
    }

    // ─── Incremental SF3 decode ──────────────────────────────────────

    private _enqueueDecode(requests: SerializedDecodeRequest[]): void {
        if (this._vorbisDecoder === null) {
            return;
        }
        // Metronome clicks come from internally generated events, so their
        // percussion preset is always decoded; it goes first (a single key).
        const metro = new SampleDecodeRequest();
        metro.midiBank = 128;
        metro.midiProgram = 0;
        metro.keys = new Int32Array([MetronomeConfig.DefaultKey]);
        this._decodeQueue.push(metro);
        for (const req of requests) {
            const r = new SampleDecodeRequest();
            r.midiBank = req.midiBank;
            r.midiProgram = req.midiProgram;
            r.keys = req.keys;
            this._decodeQueue.push(r);
        }
        this._scheduleDecode();
    }

    private _scheduleDecode(): void {
        if (this._decodeScheduled) {
            return;
        }
        this._decodeScheduled = true;
        this._output.scheduleTimeout(this._decodeTask);
    }

    /**
     * Works through the queue in request order until the slice's packet budget
     * is spent, then yields to the event loop, so control messages and
     * credit-driven rendering run between slices. A request with nothing left
     * to decode costs no packets and does not end the slice.
     */
    private _decodeSlice(): void {
        this._decodeScheduled = false;
        if (this._vorbisDecoder === null || this._decodeQueue.length === 0) {
            return;
        }
        let budget = this.decodePacketsPerSlice < 1 ? 1 : this.decodePacketsPerSlice;
        while (this._decodeQueue.length > 0 && budget > 0) {
            const req = this._decodeQueue[0];
            req.maxPackets = budget;
            this._synth.decodeSamples(req, this._vorbisDecoder);
            if (req.pendingStreams === 0) {
                this._decodeQueue.shift();
            } else if (req.spentPackets === 0) {
                break;
            }
            budget -= req.spentPackets;
        }
        if (this._decodeQueue.length > 0) {
            this._scheduleDecode();
        } else if (this._awaitingDecode) {
            this._awaitingDecode = false;
            this._scheduleRender();
        }
    }

    // ─── Render loop ─────────────────────────────────────────────────

    private _scheduleRender(): void {
        if (this._renderRequested) {
            return;
        }
        this._renderRequested = true;
        this._output.scheduleMicrotask(this._renderTask);
    }

    private _renderLoop(): void {
        this._renderRequested = false;

        if (this._awaitingDecode) {
            return;
        }

        // External-clock mode gate: render loop is a no-op and the output
        // plays silence. Flipping back to Synthesized mode in
        // `_handleSetPlaybackMode` flushes the output.
        if (!this._audioGenerationEnabled) {
            return;
        }

        // Don't generate audio when idle, paused, or waiting for the output to drain.
        if (
            this._phase === GenerationPhase.FinishDrain ||
            this._phase === GenerationPhase.OneTimeDrain ||
            this._phase === GenerationPhase.Idle ||
            this._phase === GenerationPhase.PauseFade
        ) {
            return;
        }
        if (!this._sequencer.isPlaying && this._phase !== GenerationPhase.FinishRamp) {
            return;
        }

        const block = SynthWorkerHandler._renderBlock;
        const sink = this._sink;
        let blocksRendered = 0;

        while (blocksRendered < SynthWorkerHandler._maxBlocksPerTick) {
            if (sink.writableFrames < block) {
                break;
            }

            // During the finish ramp, skip advance and range checks — just
            // synthesize the fade-out audio until the ramp completes.
            if (this._phase !== GenerationPhase.FinishRamp) {
                // Check range boundary (only during real song — not count-in
                // or one-time preview, both of which ignore the main range).
                let reachedEnd = false;
                if (
                    this._phase !== GenerationPhase.CountIn &&
                    this._phase !== GenerationPhase.OneTime &&
                    this._rangeEndTick > 0 &&
                    this._sequencer.currentTick >= this._rangeEndTick
                ) {
                    reachedEnd = true;
                }

                // Advance sequencer (if not already at boundary).
                if (!reachedEnd) {
                    const firstEvent = this._sequencer.eventIndex;
                    const ended = this._sequencer.advance(this._synth, block);
                    if (this._playedFilter !== null) {
                        this._recordPlayed(firstEvent, this._totalFramesGenerated);
                    }
                    if (ended) {
                        reachedEnd = true;
                    }
                }

                if (reachedEnd) {
                    if (this._phase === GenerationPhase.CountIn) {
                        // Count-in finished: switch to real song seamlessly.
                        this._synth.synthesize(this._scratch);
                        this._writeBlock();
                        this._switchToSong();
                        blocksRendered++;
                        continue;
                    } else if (this._phase === GenerationPhase.OneTime) {
                        // One-time preview finished: no finish ramp. A final
                        // block with a micro fade-out keeps the voice kill at
                        // the main-MIDI restore click-free; the output plays
                        // the buffered tail before that restore.
                        this._synth.synthesize(this._scratch);
                        SynthWorkerHandler._applyFadeOut(this._scratch, block);
                        this._writeBlock();
                        this._phase = GenerationPhase.OneTimeDrain;
                        break;
                    } else if (this._loopEnabled) {
                        // Seamless loop: synthesize the last block, apply a micro
                        // fade-out to prevent clicks (resetForSeek kills voices
                        // instantly — without the fade the waveform jumps to 0).
                        this._synth.synthesize(this._scratch);
                        SynthWorkerHandler._applyFadeOut(this._scratch, block);
                        this._writeBlock();
                        this._loopToStart();
                        blocksRendered++;
                        continue;
                    } else {
                        this._phase = GenerationPhase.FinishRamp;
                        this._synth.startMasterRamp(0.0, this._rampSamples);
                    }
                }
            }

            this._synth.synthesize(this._scratch);

            // Finish ramp completion (FinishRamp → FinishDrain): generation is done.
            // Don't flush — let the output drain the remaining ramp audio.
            // FinishDrain fires in onSamplesPlayed when all frames are consumed.
            if (this._phase === GenerationPhase.FinishRamp && this._synth.isMasterRampComplete) {
                this._phase = GenerationPhase.FinishDrain;
                // Write this last (silent) block, then stop generating.
                this._writeBlock();
                break;
            }

            this._writeBlock();
            blocksRendered++;
        }

        sink.commit();

        if (blocksRendered >= SynthWorkerHandler._maxBlocksPerTick && sink.writableFrames >= block) {
            this._renderRequested = true;
            this._output.scheduleTimeout(this._renderTask);
        }
    }

    private _writeBlock(): void {
        this._sink.write(this._scratch, SynthWorkerHandler._renderBlock);
        this._totalFramesGenerated += SynthWorkerHandler._renderBlock;
    }

    /**
     * Applies a short linear fade-out to the tail of an interleaved stereo buffer.
     * Prevents clicks at loop boundaries where resetForSeek kills voices instantly.
     * 64 samples ≈ 1.5ms at 44100 Hz — inaudible as a fade, sufficient to avoid discontinuity.
     */
    private static _applyFadeOut(buffer: Float32Array, frames: number): void {
        const fadeFrames = SynthWorkerHandler._fadeOutFrames;
        const start = frames - fadeFrames;
        if (start < 0) {
            return;
        }
        for (let i = 0; i < fadeFrames; i++) {
            const gain = 1.0 - (i + 1) / fadeFrames;
            const idx = (start + i) * 2;
            buffer[idx] *= gain;
            buffer[idx + 1] *= gain;
        }
    }

    /** Drops buffered output after a consumer-side fade and starts a new epoch with zeroed counters. */
    private _flushOutput(fadeFrames: number): void {
        this._clearPlayed();
        this._epoch = this._sink.flush(fadeFrames);
        this._totalFramesGenerated = 0;
        this._outputFramesPlayed = 0;
        this._baselineFramesPlayed = 0;
        this._lastPositionFrames = 0;
        this._segmentCount = 0;
    }

    /** Clamps a song sample to `[0, _endSamples]`. */
    private _clampSample(sample: number): number {
        if (sample < 0) {
            return 0;
        }
        return sample > this._endSamples ? this._endSamples : sample;
    }

    /**
     * Sends a `positionUpdate` message for the given song-sample position.
     *
     * `currentTick` is derived via the speed-agnostic tempo-map converter;
     * `currentTime` / `endTime` are scaled to wall-clock milliseconds by
     * dividing by `_playbackSpeed` (the user's perceived elapsed time —
     * halving the song tempo doubles the displayed total time).
     *
     * @param sample  Resolved output song-sample position (must be >= 0).
     * @param isSeek  Whether this is a seek-triggered update (vs. periodic).
     */
    private _sendPositionForSample(sample: number, isSeek: boolean): void {
        const converter = this._sequencer.converter;
        if (converter === null) {
            return;
        }
        const tick = converter.samplesToTicks(sample);
        const timeMs = ((sample / this._sampleRate) * 1000) / this._playbackSpeed;
        this._sendPosition(Math.min(tick, this._endTicks), Math.min(timeMs, this._endTimeMs), isSeek);
    }

    /**
     * Sends a `positionUpdate` for `tick`/`timeMs` with the tempo fields of the
     * active tempo segment: `originalTempo` is the MIDI tempo at `tick` in BPM,
     * `modifiedTempo` the tempo the listener experiences — the sync-point tempo
     * in external-clock mode with anchors, times the playback speed.
     */
    private _sendPosition(tick: number, timeMs: number, isSeek: boolean): void {
        const converter = this._sequencer.converter;
        const originalTempo = converter !== null ? converter.tempoBpmAtTick(tick) : 0;
        let syncTempo = originalTempo;
        if (this._playbackMode === PlaybackMode.ExternalClockOnly) {
            const syncPoints = this._sequencer.syncPoints;
            if (syncPoints.length > 0) {
                let index = 0;
                while (index + 1 < syncPoints.length && syncPoints[index + 1].synthTick <= tick) {
                    index++;
                }
                syncTempo = syncPoints[index].syncBpm;
            }
        }
        this._output.sendToMain({
            cmd: 'alphasynth.positionUpdate',
            currentTick: tick,
            currentTime: timeMs,
            endTick: this._endTicks,
            endTime: this._endTimeMs,
            isSeek: isSeek,
            originalTempo: originalTempo,
            modifiedTempo: syncTempo * this._playbackSpeed
        });
    }

    /** Sends the current output-driven position to the main thread. */
    private _sendCurrentPosition(): void {
        this._sendPositionForSample(this._clampSample(this._currentSegmentSample(this._outputFramesPlayed)), true);
    }

    // ─── Audio exporter handlers ─────────────────────────────────────

    /**
     * Creates an isolated `AudioExporterCore`, resolves its bank-byte source
     * (supplied buffers win over the inherited cache, which may be empty),
     * loads the MIDI stream, and signals readiness. Any thrown error is caught
     * and reported via `exporter.error`; the partial exporter is discarded.
     */
    private _handleExporterCreate(
        exporterId: number,
        options: AudioExportOptions,
        inheritBanks: boolean,
        events: Array<MidiEvent>,
        tempoMap: Array<MidiTempoEvent>,
        timeSigMap: Array<MidiTimeSigEvent>,
        ticksPerBeat: number,
        durationTicks: number
    ): void {
        let core: AudioExporterCore | null = null;
        try {
            const buffers: Array<ArrayBuffer> = [];
            if (options.soundFontBuffers.length > 0) {
                // Supply path: caller transferred buffers across postMessage;
                // pass them through unchanged (caller already lost reference).
                for (let i = 0; i < options.soundFontBuffers.length; i++) {
                    buffers.push(options.soundFontBuffers[i]);
                }
            } else if (inheritBanks) {
                // Inherit path: clone each cached bank so the exporter owns a
                // detached copy (the cache keeps its live reference for future
                // exporters). An empty cache (external-clock playback loads no
                // banks) renders silence of the song's length.
                for (let i = 0; i < this._loadedBankBuffers.length; i++) {
                    buffers.push(this._loadedBankBuffers[i].slice(0));
                }
            } else {
                this._output.sendToMain({
                    cmd: 'alphasynth.exporter.error',
                    exporterId: exporterId,
                    message: 'no bank buffers supplied and inheritBanks is false'
                });
                return;
            }

            core = new AudioExporterCore(options, this._vorbisDecoder);
            core.loadSoundBanks(buffers);
            core.loadMidi(events, tempoMap, timeSigMap, ticksPerBeat, durationTicks);
            core.applyOptions();

            this._exporters.set(exporterId, core);
            this._output.sendToMain({ cmd: 'alphasynth.exporter.created', exporterId: exporterId });
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            Logger.error('SynthWorker', `exporter ${exporterId} creation failed: ${message}`);
            if (core !== null) {
                core.destroy();
            }
            this._exporters.delete(exporterId);
            this._output.sendToMain({
                cmd: 'alphasynth.exporter.error',
                exporterId: exporterId,
                message: message
            });
        }
    }

    /**
     * Renders up to `milliseconds` of audio on the exporter and replies with
     * `exporter.rendered`. If the caller requests more than
     * {@link _exporterMaxMillisecondsPerReply}, multiple `rendered` replies
     * are sent (each carrying ≤ the cap). `null` chunk signals end-of-stream.
     */
    private _handleExporterRender(exporterId: number, milliseconds: number): void {
        const core = this._exporters.get(exporterId);
        if (core === undefined) {
            this._output.sendToMain({
                cmd: 'alphasynth.exporter.error',
                exporterId: exporterId,
                message: `unknown exporterId ${exporterId}`
            });
            return;
        }
        try {
            let remaining = milliseconds;
            while (remaining > 0) {
                const thisChunkMs =
                    remaining > SynthWorkerHandler._exporterMaxMillisecondsPerReply
                        ? SynthWorkerHandler._exporterMaxMillisecondsPerReply
                        : remaining;
                const samples = Math.ceil((thisChunkMs / 1000) * core.sampleRate);
                const chunk: AudioExportChunk | null = core.render(samples);
                this._output.sendToMain({
                    cmd: 'alphasynth.exporter.rendered',
                    exporterId: exporterId,
                    chunk: chunk
                });
                if (chunk === null) {
                    return;
                }
                remaining -= thisChunkMs;
            }
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            this._output.sendToMain({
                cmd: 'alphasynth.exporter.error',
                exporterId: exporterId,
                message: message
            });
        }
    }

    /** Destroys and removes the exporter with the given id. Silent for unknown ids. */
    private _handleExporterDispose(exporterId: number): void {
        const core = this._exporters.get(exporterId);
        if (core === undefined) {
            return;
        }
        core.destroy();
        this._exporters.delete(exporterId);
    }

    /**
     * Destroys all active exporters. Intended for handler teardown so the
     * worker process can exit without leaking isolated synths. Public because
     * the platform `synth-worker` entry point invokes it when the worker is
     * terminated.
     */
    destroy(): void {
        for (const core of this._exporters.values()) {
            core.destroy();
        }
        this._exporters.clear();
        while (this._loadedBankBuffers.length > 0) {
            this._loadedBankBuffers.pop();
        }
        while (this._loadedBankIds.length > 0) {
            this._loadedBankIds.pop();
        }
    }
}
