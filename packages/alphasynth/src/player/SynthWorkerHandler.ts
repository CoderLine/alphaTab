import type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import { MetronomeConfig } from '@coderline/alphasynth/core/metronome/MetronomeConfig';
import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import type { AudioExportChunk } from '@coderline/alphasynth/player/AudioExportChunk';
import { AudioExporterCore } from '@coderline/alphasynth/player/AudioExporterCore';
import type { AudioExportOptions } from '@coderline/alphasynth/player/AudioExportOptions';
import { ChannelTransposition } from '@coderline/alphasynth/player/ChannelTransposition';
import { CountInPlanner } from '@coderline/alphasynth/player/CountInPlanner';
import { DecodeRequestPlanner } from '@coderline/alphasynth/player/DecodeRequestPlanner';
import type { ISynthAudioSink } from '@coderline/alphasynth/player/ISynthAudioSink';
import type { ISynthClock } from '@coderline/alphasynth/player/ISynthClock';
import { Logger } from '@coderline/alphasynth/player/Logger';
import { LogLevel } from '@coderline/alphasynth/player/LogLevel';
import type { MediaLine } from '@coderline/alphasynth/player/MediaClock';
import { MediaLineAction, MediaLineFollower } from '@coderline/alphasynth/player/MediaLineFollower';
import type { SerializedDecodeRequest } from '@coderline/alphasynth/player/MidiEventType';
import { MidiEventTypeCodes } from '@coderline/alphasynth/player/MidiEventTypeCode';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import type { MidiEvent, MidiFile, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import type { OneShotOptions } from '@coderline/alphasynth/player/OneShotOptions';
import { OneShotRenderer } from '@coderline/alphasynth/player/OneShotRenderer';
import { PlaybackMode } from '@coderline/alphasynth/player/PlaybackMode';
import { PlayedPart } from '@coderline/alphasynth/player/PlayedPart';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { TickSampleConverter } from '@coderline/alphasynth/player/TickSampleConverter';
import { TransportAction } from '@coderline/alphasynth/player/TransportAction';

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
    FinishDrain = 5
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
 * **One-shots** (`playOneShot`): a {@link OneShotRenderer} with its own
 * synthesizer renders the sound into one buffer, in slices of at most
 * {@link oneShotFramesPerSlice} frames between the song's render bursts, and
 * hands it to {@link ISynthAudioSink.playOneShot} when complete. Nothing on the
 * song's path is shared, so the song's phase, position, epochs and played
 * events are the same with and without one-shots.
 *
 * **Transport commands** (`alphasynth.transport`): once a command has arrived, the
 * handler is the renderer of a {@link PlaybackTimeline} that reports everything the
 * player observes. Play (with or without count-in, as the command says), pause, seek
 * and stop come as commands with a generation number; the playback range and loop flag
 * are only stored. Instead of positions, played events, `finished`, `countInFinished`,
 * `playbackRangeChanged` and the song-load replies, the handler sends `alphasynth.played`
 * reports, stamped with the generation of the last command it carried out: at the first
 * played frames after a command, every 50 ms of song output, when the output reaches a
 * block with an event the filter selects, when the part (count-in or song) changes or a
 * loop seam is played, after a pause fade (the settled position) and after the end ramp
 * (the end, after which it stops at the range start on its own). `countInRendered`
 * tells when the count-in has been rendered. `stateChanged` stays.
 *
 * **Following a media** ({@link PlaybackMode.ExternalClockMixed}): the song is
 * rendered together with a backing track or external media whose time the
 * player's {@link PlaybackTimeline} reports. The timeline's media line
 * (`alphasynth.mediaLine`) replaces the transport: a {@link MediaLineFollower}
 * decides per block, from the host's {@link clock}, the buffered frames and the
 * output latency (`alphasynth.setOutputLatency`), whether to wait, restart or
 * render at which speed. Nothing is reported but `stateChanged`, which follows
 * the line's playing flag so a host suspending an idle audio device keeps it
 * running.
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
    /** Song and live key shift applied by the sequencer to every note (main song and count-in). */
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
    /** Song sample the pass before each queued loop segment ended at. */
    private readonly _segmentPassEnds: Float64Array = new Float64Array(SynthWorkerHandler._maxSegments);
    private _segmentCount: number = 0;

    // ─── Transport commands (`alphasynth.transport`) ─────────────────
    /**
     * Set by the first transport command: the handler is the renderer of a
     * {@link PlaybackTimeline} and reports `played` instead of positions, played events, ends,
     * count-in ends, ranges and song loads.
     */
    private _transportDriven: boolean = false;
    /** Generation of the last transport command carried out; stamped on every `played` report. */
    private _generation: number = 0;
    /** The last play command is not yet followed by a pause or stop. */
    private _commandedPlaying: boolean = false;
    /** Loop seams the output played since the last command, and how many of them were reported. */
    private _seams: number = 0;
    private _seamsReported: number = 0;
    /** Song sample the pass before the last played seam ended at. */
    private _seamEndSample: number = 0;
    /** {@link PlayedPart} of the last report since the last command. */
    private _reportedPart: PlayedPart = PlayedPart.Song;
    /** Whether a report went out since the last command. */
    private _reportedSinceCommand: boolean = false;
    private static readonly _maxSelectedFrames: number = 256;
    /**
     * Output frames of the rendered blocks that dispatched an event the filter selects and that
     * the output has not played yet, oldest first, as a ring; a report goes out when the output
     * reaches one. Blocks beyond the capacity are not tracked, their events go with a later report.
     */
    private readonly _selectedFrames: Float64Array = new Float64Array(SynthWorkerHandler._maxSelectedFrames);
    private _selectedHead: number = 0;
    private _selectedCount: number = 0;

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
    /** Tick↔sample converter of the main MIDI, kept while a count-in holds the sequencer. */
    private _mainConverter: TickSampleConverter | null = null;
    /** Saved MIDI data for reloading after count-in completes. */
    private _savedEvents: Array<MidiEvent> = [];
    private _savedTempoMap: Array<MidiTempoEvent> = [];
    private _savedTimeSigMap: Array<MidiTimeSigEvent> = [];
    private _savedTicksPerBeat: number = 480;
    private _savedDurationTicks: number = 0;

    // ─── One-shots (playBeat / playNote) ─────────────────────────────
    /** Default for {@link oneShotFramesPerSlice} (about 85 ms of audio at 48 kHz). */
    static readonly DefaultOneShotFramesPerSlice: number = 4096;
    /**
     * One-shot frames rendered per event-loop slice. Bounds how long a one-shot
     * delays the song's next render burst; values below 128 are treated as 128.
     */
    oneShotFramesPerSlice: number = SynthWorkerHandler.DefaultOneShotFramesPerSlice;
    /** Created on the first `playOneShot`, kept until `releaseOneShot` or {@link destroy}. */
    private _oneShot: OneShotRenderer | null = null;
    private readonly _oneShotTask: () => void;
    private _oneShotScheduled: boolean = false;
    /** The pending one-shot waits for the decode queue to drain. */
    private _oneShotAwaitingDecode: boolean = false;
    private static readonly _effectTypeUnset: number = -2;
    /** Host reverb / chorus type for the one-shots; {@link _effectTypeUnset} until set. */
    private _reverbType: number = SynthWorkerHandler._effectTypeUnset;
    private _chorusType: number = SynthWorkerHandler._effectTypeUnset;
    /** Consumer-side fade of a one-shot replaced by the next (10 ms). */
    private static readonly _oneShotReplaceFadeSeconds: number = 0.01;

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

    // ─── Time reference ──────────────────────────────────────────────
    /** Active {@link PlaybackMode}; `Synthesized` until `setPlaybackMode` says otherwise. */
    private _playbackMode: number = PlaybackMode.Synthesized;
    /** Steers the song in {@link PlaybackMode.ExternalClockMixed}; created in {@link init}. */
    private _follower!: MediaLineFollower;
    /** The playing flag of the last line, reported as `stateChanged` in `ExternalClockMixed`. */
    private _linePlaying: boolean = false;
    /** Frames rendered and discarded after a restart in `ExternalClockMixed`, so notes begun shortly before sound. */
    private _preRollBlocks: number = 0;
    /** Song milliseconds rendered and discarded before the position a mixed restart continues at. */
    private static readonly _preRollMs: number = 200;

    /**
     * The clock of the thread this handler runs in, comparable with the clock the media line was
     * observed on; set by the host. Without it the handler does not follow a media line.
     */
    clock: ISynthClock | null = null;

    // ─── Introspection (tests, diagnostics) ──────────────────────────

    /** Active {@link PlaybackMode} value. */
    get playbackMode(): number {
        return this._playbackMode;
    }

    /**
     * The follower of the media line in {@link PlaybackMode.ExternalClockMixed}.
     * @internal
     */
    get mediaLineFollower(): MediaLineFollower {
        return this._follower;
    }

    /** Number of voices currently active in the synthesizer. */
    get activeVoiceCount(): number {
        return this._synth.activeVoiceCount;
    }

    /** The playback speed requested through `setPlaybackSpeed`. */
    get playbackSpeed(): number {
        return this._playbackSpeed;
    }

    /** The sequencer's speed: the requested speed, or the speed of the last block following a media line. */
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
        this._oneShotTask = () => this._oneShotSlice();
    }

    /**
     * The bytes of the loaded sound banks, in load order (the inherit-path cache of the
     * exporters). Owned by the handler; callers copy them before transferring.
     * @internal
     */
    get loadedBankBuffers(): Array<ArrayBuffer> {
        return this._loadedBankBuffers;
    }

    /**
     * The renderer kept for one-shots; `null` before the first one-shot and after a release.
     * @internal
     */
    get oneShotRenderer(): OneShotRenderer | null {
        return this._oneShot;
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
        this._follower = new MediaLineFollower(sampleRate);
        this._preRollBlocks = Math.round(
            (sampleRate * SynthWorkerHandler._preRollMs) / 1000 / SynthWorkerHandler._renderBlock
        );

        output.sendToMain({ cmd: 'alphasynth.ready' });
    }

    /** Dispatches a control message from the main thread. */
    handleMessage(msg: AlphaSynthWorkerMessage): void {
        if (Logger.isEnabled(LogLevel.Debug)) {
            Logger.debug('SynthWorker', `command ${msg.cmd}`);
        }
        if (this._playbackMode === PlaybackMode.ExternalClockMixed && SynthWorkerHandler._isTransport(msg)) {
            return;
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
                this._cancelOneShot();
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
                    if (!this._transportDriven) {
                        this._output.sendToMain({ cmd: 'alphasynth.midiLoadFailed', message });
                    }
                }
                break;

            case 'alphasynth.transport':
                this._handleTransport(msg.action, msg.tick, msg.generation);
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
                this._reverbType = msg.type;
                this._oneShot?.setReverbType(msg.type);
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
                this._chorusType = msg.type;
                this._oneShot?.setChorusType(msg.type);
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
                this._cancelOneShot();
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

            case 'alphasynth.playOneShot':
                this._handlePlayOneShot(
                    msg.events,
                    msg.tempoMap,
                    msg.timeSigMap,
                    msg.ticksPerBeat,
                    msg.durationTicks,
                    msg.portCount,
                    msg.options
                );
                break;

            case 'alphasynth.releaseOneShot':
                this._releaseOneShot();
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

            case 'alphasynth.mediaLine':
                this._handleMediaLine(msg.line);
                break;

            case 'alphasynth.setOutputLatency':
                this._follower.outputLatencyMs = msg.latencyMs > 0 ? msg.latencyMs : 0;
                break;

            case 'alphasynth.setBackingTrackDuration':
                // the tail interval of the sync-point map past the last sync point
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
                // the map from media to song time a media line is followed through
                this._sequencer.setSyncPoints(msg.syncPoints);
                break;
        }
    }

    /** The messages a media line replaces in {@link PlaybackMode.ExternalClockMixed}. */
    private static _isTransport(msg: AlphaSynthWorkerMessage): boolean {
        switch (msg.cmd) {
            case 'alphasynth.transport':
            case 'alphasynth.play':
            case 'alphasynth.pause':
            case 'alphasynth.stop':
            case 'alphasynth.seek':
            case 'alphasynth.seekTime':
            case 'alphasynth.setPlaybackRange':
            case 'alphasynth.setLoopEnabled':
            case 'alphasynth.setPlaybackSpeed':
                return true;
        }
        return false;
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

    // ─── Time reference ──────────────────────────────────────────────

    /**
     * Switches between {@link PlaybackMode} values. Any transition kills the voices and flushes
     * the output, so no audio of the other time reference is heard; unknown values are ignored.
     */
    private _handleSetPlaybackMode(mode: number): void {
        if (mode === this._playbackMode) {
            return;
        }
        if (mode !== PlaybackMode.Synthesized && mode !== PlaybackMode.ExternalClockMixed) {
            return;
        }
        this._synth.resetForSeek();
        this._sequencer.pause();
        this._phase = GenerationPhase.Idle;
        this._countInDraining = false;
        this._flushOutput(this._flushFadeFrames);
        this._follower.reset();
        this._playbackMode = mode;
        if (mode === PlaybackMode.Synthesized) {
            this._sequencer.setPlaybackSpeed(this._playbackSpeed);
            if (this._linePlaying) {
                this._linePlaying = false;
                this._output.sendToMain({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: false });
            }
        } else {
            this._synth.setMetronomeVolume(this._metronomeVolume);
            const line = this._follower.line;
            if (line !== null) {
                this._handleMediaLine(line);
            }
        }
    }

    /**
     * Takes the line of the media the song is rendered with; in
     * {@link PlaybackMode.ExternalClockMixed} its playing flag is reported as the handler's state,
     * and rendering follows it from the next block on.
     */
    private _handleMediaLine(line: MediaLine): void {
        this._follower.setLine(line);
        if (this._playbackMode !== PlaybackMode.ExternalClockMixed) {
            return;
        }
        if (line.playing !== this._linePlaying) {
            this._linePlaying = line.playing;
            this._output.sendToMain({ cmd: 'alphasynth.stateChanged', isPlaying: line.playing, stopped: false });
        }
        if (this.clock === null) {
            Logger.warning('SynthWorker', 'a media line arrived, but the host gave this handler no clock');
            return;
        }
        this._scheduleRender();
    }

    /**
     * Renders the song following the media line: each block asks the {@link MediaLineFollower}
     * whether to wait, restart or render at which speed. Bounded like the synthesized render loop.
     */
    private _renderFollowingLine(clock: ISynthClock): void {
        const block = SynthWorkerHandler._renderBlock;
        const sink = this._sink;
        const follower = this._follower;
        const sequencer = this._sequencer;
        let blocksRendered = 0;
        // one reading per burst: a burst takes far less than a millisecond
        follower.nowMs = clock.now();
        // the first decision is taken also with a full buffer, so a new line or a pause acts at once
        while (blocksRendered < SynthWorkerHandler._maxBlocksPerTick) {
            const buffered = this._totalFramesGenerated - this._outputFramesPlayed;
            let action = follower.next(buffered > 0 ? buffered : 0, block, sequencer);
            if (action === MediaLineAction.Restart) {
                this._restartAt();
                action = follower.next(0, block, sequencer);
            }
            if (action !== MediaLineAction.Render) {
                this._stopFollowing();
                break;
            }
            if (sink.writableFrames < block) {
                break;
            }
            sequencer.setPlaybackSpeed(follower.speed);
            sequencer.advance(this._synth, block);
            this._synth.synthesize(this._scratch);
            this._writeBlock();
            blocksRendered++;
        }
        sink.commit();
        if (blocksRendered >= SynthWorkerHandler._maxBlocksPerTick && sink.writableFrames >= block) {
            this._renderRequested = true;
            this._output.scheduleTimeout(this._renderTask);
        }
    }

    /**
     * Drops the buffered audio and continues at the follower's restart song time: the channels are brought to
     * the position, and the song before it is rendered and discarded for {@link _preRollMs}, so
     * notes begun shortly before sound from where they are.
     */
    private _restartAt(): void {
        const songMs = this._follower.restartSongMs;
        const sequencer = this._sequencer;
        const converter = sequencer.converter;
        this._phase = GenerationPhase.Playing;
        this._flushOutput(this._flushFadeFrames);
        this._synth.resetForSeek();
        this._synth.startMasterRamp(1.0, 0);
        this._synth.setMetronomeVolume(this._metronomeVolume);
        sequencer.play();
        if (converter === null) {
            return;
        }
        const block = SynthWorkerHandler._renderBlock;
        const targetSample = Math.round((songMs / 1000) * this._sampleRate);
        let preRoll = this._preRollBlocks * block;
        if (preRoll > targetSample) {
            preRoll = targetSample - (targetSample % block);
        }
        sequencer.seek(converter.samplesToTicks(targetSample - preRoll), this._synth);
        sequencer.setPlaybackSpeed(1);
        for (let rendered = 0; rendered < preRoll; rendered += block) {
            sequencer.advance(this._synth, block);
            this._synth.synthesize(this._scratch);
        }
    }

    /** Fades out what is buffered and renders nothing until the line moves again. */
    private _stopFollowing(): void {
        if (this._phase === GenerationPhase.Idle) {
            return;
        }
        this._phase = GenerationPhase.Idle;
        this._follower.reset();
        this._flushOutput(this._rampSamples);
        this._synth.resetForSeek();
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

        // following a media line: the frames only tell how much audio is buffered
        if (this._playbackMode === PlaybackMode.ExternalClockMixed) {
            return;
        }

        // Don't report position when paused — silence consumption would drift the position.
        if (!this._sequencer.isPlaying) {
            return;
        }

        if (this._transportDriven) {
            this._reportPlayedFrames(totalFrames);
            return;
        }

        this._activateSegments(totalFrames);
        if (this._playedHead < this._playedEvents.length) {
            this._sendPlayed(totalFrames, false);
        }

        // Count-in audio is not song time.
        if (
            this._phase !== GenerationPhase.CountIn &&
            !this._countInDraining &&
            (totalFrames - this._lastPositionFrames >= this._positionIntervalFrames ||
                (this._lastPositionFrames === 0 && totalFrames > 0))
        ) {
            this._lastPositionFrames = totalFrames;
            this._sendPositionForSample(this._clampSample(this._currentSegmentSample(totalFrames)), false);
        }

        // Generation is done and the output has consumed every frame of it.
        if (totalFrames >= this._totalFramesGenerated && this._phase === GenerationPhase.FinishDrain) {
            this._handlePlaybackFinished();
        }
    }

    /**
     * Reports the frames played of a transport-driven handler: at the first played frames after a
     * command, every {@link _positionIntervalSeconds} of song output (periodic), when the output
     * reaches a block with a selected event, when the part changes or a loop seam is played, and
     * at the end, after which the handler stops at the playback range start.
     */
    private _reportPlayedFrames(frames: number): void {
        this._activateSegments(frames);
        if (frames <= 0) {
            return;
        }
        const part =
            this._phase === GenerationPhase.CountIn || this._countInDraining ? PlayedPart.CountIn : PlayedPart.Song;
        let periodic = false;
        if (
            part === PlayedPart.Song &&
            (frames - this._lastPositionFrames >= this._positionIntervalFrames || this._lastPositionFrames === 0)
        ) {
            this._lastPositionFrames = frames;
            periodic = true;
        }
        const selected = this._takeSelectedFrames(frames);
        const sample = this._clampSample(this._currentSegmentSample(frames));
        if (frames >= this._totalFramesGenerated && this._phase === GenerationPhase.FinishDrain) {
            this._sendPlayedReport(PlayedPart.End, frames, sample, periodic);
            this._synth.setMetronomeVolume(0);
            Logger.debug('SynthWorker', 'playback finished');
            this._resetToStopped(this._rangeStart());
            return;
        }
        if (
            periodic ||
            selected ||
            !this._reportedSinceCommand ||
            part !== this._reportedPart ||
            this._seams !== this._seamsReported
        ) {
            this._sendPlayedReport(part, frames, sample, periodic);
        }
    }

    private _sendPlayedReport(part: PlayedPart, frames: number, sample: number, periodic: boolean): void {
        this._reportedPart = part;
        this._reportedSinceCommand = true;
        this._seamsReported = this._seams;
        this._output.sendToMain({
            cmd: 'alphasynth.played',
            generation: this._generation,
            part: part,
            frames: frames,
            sample: sample,
            seams: this._seams,
            seamEndSample: this._seamEndSample,
            periodic: periodic
        });
    }

    /** Records that the block starting at output frame `frame` dispatched a selected event, if it did. */
    private _recordSelectedFrame(firstEvent: number, frame: number): void {
        const mask = this._playedFilter!;
        const sequencer = this._sequencer;
        const end = sequencer.eventIndex;
        for (let i = firstEvent; i < end; i++) {
            const code = MidiEventTypeCodes.fromTag(sequencer.eventAt(i).type);
            if (code >= 0 && code < mask.length && mask[code] === 1) {
                if (this._selectedCount < SynthWorkerHandler._maxSelectedFrames) {
                    const index = (this._selectedHead + this._selectedCount) % SynthWorkerHandler._maxSelectedFrames;
                    this._selectedFrames[index] = frame;
                    this._selectedCount++;
                }
                return;
            }
        }
    }

    /** Drops the tracked blocks the output has reached at `frames`; returns whether there were any. */
    private _takeSelectedFrames(frames: number): boolean {
        let taken = false;
        while (this._selectedCount > 0 && this._selectedFrames[this._selectedHead] <= frames) {
            this._selectedHead = (this._selectedHead + 1) % SynthWorkerHandler._maxSelectedFrames;
            this._selectedCount--;
            taken = true;
        }
        return taken;
    }

    /** Song sample of output frame `frames` in the current position segment. */
    private _currentSegmentSample(frames: number): number {
        return this._seekSample + (frames - this._baselineFramesPlayed) * this._playbackSpeed;
    }

    /** Queues a position segment starting at output frame `startFrame` of the current epoch. */
    private _queueSegment(startFrame: number, songSample: number, kind: OutputSegmentKind, passEnd: number): void {
        if (this._segmentCount === SynthWorkerHandler._maxSegments) {
            // More transitions buffered than tracked (loops far shorter than the
            // buffer): drop the oldest, its audio is reported as the next part.
            this._activateSegment();
        }
        const i = this._segmentCount;
        this._segmentFrames[i] = startFrame;
        this._segmentSamples[i] = songSample;
        this._segmentKinds[i] = kind;
        this._segmentPassEnds[i] = passEnd;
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
        const passEnd = this._segmentPassEnds[0];
        for (let i = 1; i < this._segmentCount; i++) {
            this._segmentFrames[i - 1] = this._segmentFrames[i];
            this._segmentSamples[i - 1] = this._segmentSamples[i];
            this._segmentKinds[i - 1] = this._segmentKinds[i];
            this._segmentPassEnds[i - 1] = this._segmentPassEnds[i];
        }
        this._segmentCount--;
        if (kind === OutputSegmentKind.Loop) {
            if (this._transportDriven) {
                this._seams++;
                this._seamEndSample = passEnd;
            } else {
                this._output.sendToMain({ cmd: 'alphasynth.finished' });
            }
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
            this._selectedCount = 0;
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
        if (this._playbackMode === PlaybackMode.ExternalClockMixed) {
            this._stopFollowing();
        } else if (wasActive) {
            this._resetToStopped(this._rangeStart());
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
        if (this._transportDriven) {
            return;
        }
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
        this._startPlayback(this._countInVolume > 0);
    }

    /** Starts playback at the current position, after a count-in when `countIn` is set. */
    private _startPlayback(countIn: boolean): void {
        if (!this._midiLoaded) {
            return;
        }
        if (this._phase === GenerationPhase.PauseFade) {
            this._completePause();
        }
        if (this._phase !== GenerationPhase.Idle) {
            return;
        }
        if (countIn) {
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

        const plan = CountInPlanner.plan(
            this._savedEvents,
            this._savedTempoMap,
            this._savedTimeSigMap,
            this._savedTicksPerBeat,
            this._savedDurationTicks,
            songTick
        );
        const countIn = CountInPlanner.toMidiFile(plan);
        this._loadMidiIntoSequencer(
            countIn.events,
            countIn.tempoMap,
            countIn.timeSigMap,
            countIn.ticksPerBeat,
            countIn.durationTicks
        );
        this._phase = GenerationPhase.CountIn;
        this._countInDraining = false;
        this._synth.setMetronomeVolume(this._countInVolume);
        this._sequencer.play();
        this._synth.startMasterRamp(1.0, 0);
    }

    private _handlePause(): void {
        // Already paused or stopped: nothing to report (alphaTab `pause` guard).
        if (this._phase === GenerationPhase.Idle || this._phase === GenerationPhase.PauseFade) {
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
        if (this._transportDriven) {
            this._sendPlayedReport(PlayedPart.Settled, this._outputFramesPlayed, seekTo, false);
        } else {
            this._sendCurrentPosition();
        }
    }

    /**
     * Stops playback and rewinds to the playback range start (tick 0 without
     * a range), cancelling a count-in. Ignored before a
     * MIDI is loaded (alphaTab `AlphaSynthBase.stop`).
     */
    private _handleStop(): void {
        if (!this._midiLoaded) {
            return;
        }
        // Reload the real MIDI first (in case a count-in holds the sequencer)
        // so `_resetToStopped` seeks in the song.
        this._loadMainIntoSequencer();
        this._resetToStopped(this._rangeStart());
    }

    /** The playback range start, tick 0 without a range: where stop, end and loop return to. */
    private _rangeStart(): number {
        return this._rangeEndTick > 0 ? this._rangeStartTick : 0;
    }

    /**
     * Carries out a transport command of the {@link PlaybackTimeline} this handler renders for.
     * The command's generation is taken after the command is carried out, so a report the command
     * causes at once (the settling of a pending pause) carries the previous one. A seek while the
     * last command was a play restarts playback when the handler stopped on its own meanwhile.
     */
    private _handleTransport(action: TransportAction, tick: number, generation: number): void {
        this._transportDriven = true;
        switch (action) {
            case TransportAction.Play:
            case TransportAction.PlayWithCountIn:
                this._commandedPlaying = true;
                this._startPlayback(action === TransportAction.PlayWithCountIn);
                break;
            case TransportAction.Pause:
                this._commandedPlaying = false;
                this._handlePause();
                break;
            case TransportAction.Seek:
                this._handleSeek(tick);
                if (this._commandedPlaying && this._phase === GenerationPhase.Idle) {
                    this._startPlayback(false);
                }
                break;
            case TransportAction.Stop:
                this._commandedPlaying = false;
                if (this._midiLoaded) {
                    this._loadMainIntoSequencer();
                    this._resetToStopped(tick);
                }
                break;
        }
        this._generation = generation;
        this._seams = 0;
        this._seamsReported = 0;
        this._reportedSinceCommand = false;
    }

    /** Loads the saved main MIDI into the sequencer (after a count-in). */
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
    private _resetToStopped(startTick: number): void {
        this._phase = GenerationPhase.Idle;
        this._countInDraining = false;

        this._synth.startMasterRamp(1.0, 0);
        this._sequencer.pause();
        this._synth.resetForSeek();
        this._sequencer.seek(startTick, this._synth);
        const converter = this._sequencer.converter;
        this._seekSample = converter !== null ? converter.ticksToSamples(startTick) : 0;
        this._flushOutput(this._flushFadeFrames);

        this._sendPosition(startTick, ((this._seekSample / this._sampleRate) * 1000) / this._playbackSpeed, true);
        this._output.sendToMain({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: true });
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
        if (this._transportDriven) {
            return;
        }
        if (end > 0 && this._midiLoaded) {
            this._handleSeek(start);
        }
        this._output.sendToMain({ cmd: 'alphasynth.playbackRangeChanged', startTick: start, endTick: end });
    }

    /**
     * Seeks to a main-song time in the reported (playback-speed scaled)
     * milliseconds of `positionUpdate.currentTime`, through the main MIDI's
     * tempo map — also while a count-in holds the sequencer.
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
            OutputSegmentKind.SongStart,
            0
        );
        this._countInDraining = true;
        this._synth.setMetronomeVolume(this._metronomeVolume);
        this._sequencer.play();
        this._synth.startMasterRamp(1.0, 0);
        if (this._transportDriven) {
            this._output.sendToMain({ cmd: 'alphasynth.countInRendered', generation: this._generation });
        } else {
            this._output.sendToMain({ cmd: 'alphasynth.countInFinished' });
        }
    }

    // ─── One-shots (playBeat / playNote) ─────────────────────────────

    /**
     * Starts rendering a one-shot, replacing one still rendering. Without a
     * loaded sound font it logs a warning and does nothing else. On SF3 banks
     * the presets it plays join the decode queue; rendering starts once the
     * queue is empty.
     */
    private _handlePlayOneShot(
        events: Array<MidiEvent>,
        tempoMap: Array<MidiTempoEvent>,
        timeSigMap: Array<MidiTimeSigEvent>,
        ticksPerBeat: number,
        durationTicks: number,
        portCount: number,
        options: OneShotOptions
    ): void {
        if (this._loadedBankIds.length === 0) {
            Logger.warning('SynthWorker', 'one-time playback ignored: no sound font is loaded');
            return;
        }
        let renderer = this._oneShot;
        if (renderer === null) {
            renderer = new OneShotRenderer(this._synth);
            if (this._reverbType !== SynthWorkerHandler._effectTypeUnset) {
                renderer.setReverbType(this._reverbType);
            }
            if (this._chorusType !== SynthWorkerHandler._effectTypeUnset) {
                renderer.setChorusType(this._chorusType);
            }
            this._oneShot = renderer;
        }
        renderer.start(events, tempoMap, timeSigMap, ticksPerBeat, durationTicks, portCount, options);
        if (this._hasSf3Bank()) {
            this._enqueueDecode(DecodeRequestPlanner.fromEvents(events, portCount, this._synth.bankSelectMode));
        }
        this._scheduleOneShot();
    }

    private _hasSf3Bank(): boolean {
        for (const id of this._loadedBankIds) {
            if (this._synth.isSf3Bank(id)) {
                return true;
            }
        }
        return false;
    }

    private _scheduleOneShot(): void {
        if (this._oneShotScheduled) {
            return;
        }
        this._oneShotScheduled = true;
        this._output.scheduleTimeout(this._oneShotTask);
    }

    /**
     * Renders one slice of the pending one-shot and yields to the event loop, so
     * the song's render bursts, played-frame reports and control messages run
     * between two slices. The complete buffer goes to the sink at once.
     */
    private _oneShotSlice(): void {
        this._oneShotScheduled = false;
        const renderer = this._oneShot;
        if (renderer === null || !renderer.isRendering) {
            return;
        }
        if (this._decodeQueue.length > 0) {
            this._oneShotAwaitingDecode = true;
            return;
        }
        const perSlice = this.oneShotFramesPerSlice < 128 ? 128 : this.oneShotFramesPerSlice;
        if (!renderer.renderSlice(perSlice)) {
            this._scheduleOneShot();
            return;
        }
        const frames = renderer.frames;
        this._sink.playOneShot(
            renderer.takeSamples(),
            frames,
            Math.round(this._sampleRate * SynthWorkerHandler._oneShotReplaceFadeSeconds)
        );
        this._output.sendToMain({ cmd: 'alphasynth.oneShotStarted', durationMs: (frames / this._sampleRate) * 1000 });
    }

    /** Drops a one-shot still rendering, so no slice plays from a changed bank set. */
    private _cancelOneShot(): void {
        this._oneShotAwaitingDecode = false;
        this._oneShot?.cancel();
    }

    /** Releases the one-shot renderer; audio already handed to the sink plays to its end. */
    private _releaseOneShot(): void {
        this._oneShotAwaitingDecode = false;
        const renderer = this._oneShot;
        if (renderer !== null) {
            renderer.release();
            this._oneShot = null;
        }
    }

    // ─── Loop (seamless, in render loop) ────────────────────────────

    /**
     * Seamless loop: seek sequencer to start, reset synth, continue generating.
     * No flush — pre-loop audio stays buffered and plays out naturally; a
     * loop segment starts the positions at the loop-start tick (and reports
     * `finished`) when the output reaches the first frame of the new pass.
     */
    private _loopToStart(): void {
        const startTick = this._rangeStart();
        const conv = this._sequencer.converter;
        const startSample = conv !== null ? conv.ticksToSamples(startTick) : 0;
        const passEnd = this._sequencer.currentSample;

        // Reset first, then seek with replay so the loop point inherits any CCs
        // / programs / pitch bend set before `startTick`. For loops starting at
        // tick 0 the replay is a no-op (no past events) and costs nothing.
        this._synth.resetForSeek();
        this._sequencer.seek(startTick, this._synth);
        this._synth.resetMetronomePosition();

        this._queueSegment(this._totalFramesGenerated, startSample, OutputSegmentKind.Loop, passEnd);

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
        this._resetToStopped(this._rangeStart());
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
            return;
        }
        if (this._awaitingDecode) {
            this._awaitingDecode = false;
            this._scheduleRender();
        }
        if (this._oneShotAwaitingDecode) {
            this._oneShotAwaitingDecode = false;
            this._scheduleOneShot();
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

        if (this._playbackMode === PlaybackMode.ExternalClockMixed) {
            const clock = this.clock;
            if (clock !== null) {
                this._renderFollowingLine(clock);
            }
            return;
        }

        // Don't generate audio when idle, paused, or waiting for the output to drain.
        if (
            this._phase === GenerationPhase.FinishDrain ||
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
                // Check range boundary (only during the real song — the count-in
                // ignores the main range).
                let reachedEnd = false;
                if (
                    this._phase !== GenerationPhase.CountIn &&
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
                        if (this._transportDriven) {
                            this._recordSelectedFrame(firstEvent, this._totalFramesGenerated);
                        } else {
                            this._recordPlayed(firstEvent, this._totalFramesGenerated);
                        }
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
        this._selectedCount = 0;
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
     * `modifiedTempo` the same times the playback speed. A handler following a
     * media line reports no positions.
     */
    private _sendPosition(tick: number, timeMs: number, isSeek: boolean): void {
        if (this._playbackMode === PlaybackMode.ExternalClockMixed || this._transportDriven) {
            return;
        }
        const converter = this._sequencer.converter;
        const originalTempo = converter !== null ? converter.tempoBpmAtTick(tick) : 0;
        this._output.sendToMain({
            cmd: 'alphasynth.positionUpdate',
            currentTick: tick,
            currentTime: timeMs,
            endTick: this._endTicks,
            endTime: this._endTimeMs,
            isSeek: isSeek,
            originalTempo: originalTempo,
            modifiedTempo: originalTempo * this._playbackSpeed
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
     * Destroys all active exporters and the one-shot renderer. Intended for handler teardown so the
     * worker process can exit without leaking isolated synths. Public because
     * the platform `synth-worker` entry point invokes it when the worker is
     * terminated.
     */
    destroy(): void {
        this._releaseOneShot();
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
