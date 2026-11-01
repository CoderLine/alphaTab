import type { BankSelectMode, InterpolationMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { AudioExporter, type AudioExporterTransport } from '@coderline/alphasynth/player/AudioExporter';
import type { AudioExportOptions } from '@coderline/alphasynth/player/AudioExportOptions';
import type { BackingTrackSyncPoint } from '@coderline/alphasynth/player/BackingTrackSyncPoint';
import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphasynth/player/EventEmitter';
import { BankInfoEventArgs } from '@coderline/alphasynth/player/events/BankInfoEventArgs';
import { ExternalSeekEventArgs } from '@coderline/alphasynth/player/events/ExternalSeekEventArgs';
import { LoadFailedEventArgs } from '@coderline/alphasynth/player/events/LoadFailedEventArgs';
import { PlaybackRangeChangedEventArgs } from '@coderline/alphasynth/player/events/PlaybackRangeChangedEventArgs';
import { PlayerStateChangedEventArgs } from '@coderline/alphasynth/player/events/PlayerStateChangedEventArgs';
import type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
import { Logger } from '@coderline/alphasynth/player/Logger';
import type { LogLevel } from '@coderline/alphasynth/player/LogLevel';
import type { MidiEventsListener } from '@coderline/alphasynth/player/MidiEventsListener';
import type { SerializedDecodeRequest } from '@coderline/alphasynth/player/MidiEventType';
import type { MidiEvent, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import { PlaybackMode } from '@coderline/alphasynth/player/PlaybackMode';
import { PlayerState } from '@coderline/alphasynth/player/PlayerState';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';

/**
 * Playback position data sent from the worker via positionUpdate messages.
 * @record
 *
 * @public
 */
export interface PlaybackPosition {
    /** Current position in MIDI ticks. */
    currentTick: number;
    /** Current position in milliseconds. */
    currentTime: number;
    /** Total duration in MIDI ticks. */
    endTick: number;
    /** Total duration in milliseconds. */
    endTime: number;
    /** Whether this update was triggered by a seek (vs. normal playback). */
    isSeek: boolean;
    /** Tempo of the MIDI at the current tick in BPM, independent of the playback speed. */
    originalTempo: number;
    /**
     * Tempo the listener experiences in BPM: the backing-track sync-point tempo
     * (external-clock mode with anchors) or {@link originalTempo}, times the playback speed.
     */
    modifiedTempo: number;
}

/**
 * Tick-based playback range.
 * @record
 *
 * @public
 */
export interface PlaybackRange {
    /** Start position in MIDI ticks. */
    startTick: number;
    /** End position in MIDI ticks. */
    endTick: number;
}

/**
 * Internal record holding the resolve/reject for a pending
 * `createAudioExporter` Promise. Stored in `_pendingCreates` until the worker
 * replies with `exporter.created` or `exporter.error`.
 * @record
 *
 * @internal
 */
interface PendingCreate {
    resolve: (exporter: AudioExporter) => void;
    reject: (err: Error) => void;
}

/**
 * A message issued before {@link SynthPlayer.connect}, delivered on connect.
 * @record
 *
 * @internal
 */
interface QueuedMessage {
    msg: AlphaSynthWorkerMessage;
    transfer: Array<ArrayBuffer>;
}

/**
 * Main-thread proxy/bridge for the synthesis engine.
 *
 * Mirrors state from the worker for immediate getter access, forwards
 * method calls to the worker, and re-emits worker events as typed event
 * emitters on this instance. This matches the role of alphaTab's
 * `AlphaSynthWebWorkerApi`.
 *
 * Hosts subscribe to the public `IEventEmitter` / `IEventEmitterOfT<T>`
 * properties (e.g. `ready`, `positionChanged`, `stateChanged`) and receive
 * fan-out delivery — many independent components can listen to the same
 * event without an aggregator. `.on()` returns a disposer for `useEffect`-
 * style cleanup.
 *
 * **Not an orchestrator** — all position tracking, finish detection, and
 * loop logic lives in {@link SynthWorkerHandler} (the worker). Commands
 * issued before {@link connect} are queued and delivered in order on connect.
 *
 * This class is fully transpilable to C#/Kotlin — it contains no platform APIs.
 *
 * @public
 */
export class SynthPlayer {
    private _output: ISynthOutput | null = null;
    private _destroyed: boolean = false;
    private readonly _queued: Array<QueuedMessage> = [];
    private _midiEventsListener: MidiEventsListener | null = null;

    // ─── State mirrors (for immediate getters, updated from worker events) ──
    private _isReady: boolean = false;
    private _currentPosition: PlaybackPosition = {
        currentTick: 0,
        currentTime: 0,
        endTick: 0,
        endTime: 0,
        isSeek: false,
        originalTempo: 0,
        modifiedTempo: 0
    };
    private _isLooping: boolean = false;
    private _playbackRange: PlaybackRange | null = null;
    private _playbackSpeed: number = 1.0;
    /** True while a one-time MIDI preview is active (from `playOneTimeMidi` to `previewChanged(false)`, `pause` or `stop`). */
    private _isPreviewing: boolean = false;
    /** Active {@link PlaybackMode}. Updated synchronously by {@link setPlaybackMode}. */
    private _playbackMode: number = PlaybackMode.Synthesized;
    /** Raw load state — MIDI is the only file required for playback. */
    private _isMidiLoaded: boolean = false;
    private _loadedMidiInfo: PlaybackPosition | null = null;
    /** A `loadMidi` was sent and the worker has not answered yet. */
    private _midiLoadPending: boolean = false;
    /** Raw load state — count of currently loaded soundfonts (0 is valid for silent playback). */
    private _numberOfSoundFontsLoaded: number = 0;
    /** Current {@link PlayerState}. Mirror updated from worker `stateChanged` messages. */
    private _state: PlayerState = PlayerState.Paused;

    // ─── Audio exporter demultiplexing ───────────────────────────────────
    /**
     * Exporters created via {@link createAudioExporter} (Promise facade). The
     * demultiplexer routes `alphasynth.exporter.*` replies to the matching
     * facade — this is internal 1:1 wiring, not a public observation surface.
     * Hosts observe an exporter via the Promise returned from {@link AudioExporter.render}.
     */
    private readonly _exporters: Map<number, AudioExporter> = new Map<number, AudioExporter>();
    /** Pending `create` resolvers keyed by exporterId. Settled on `exporter.created` / `error`. */
    private readonly _pendingCreates: Map<number, PendingCreate> = new Map<number, PendingCreate>();
    private _nextExporterId: number = 1;

    // ─── Public events ───────────────────────────────────────────────────
    /**
     * Fires once the worker reports `alphasynth.ready`. Late subscribers that
     * attach after this point are invoked immediately on `.on()`.
     * @eventProperty
     * @category Events - Lifecycle
     */
    public readonly ready: IEventEmitter;

    /**
     * Fires after each successful `loadSoundFont`. Late subscribers receive
     * an immediate fire when at least one bank is currently loaded.
     * @eventProperty
     * @category Events - Lifecycle
     */
    public readonly bankLoaded: IEventEmitter;

    /**
     * Fires shortly after a bank is loaded with its parsed name.
     * @eventProperty
     * @category Events - Lifecycle
     */
    public readonly bankInfo: IEventEmitterOfT<BankInfoEventArgs> = new EventEmitterOfT<BankInfoEventArgs>();

    /**
     * Fires once the worker has accepted a {@link SynthPlayer.loadMidi} call,
     * with {@link loadedMidiInfo}: position 0, the song's end tick and end time,
     * and the tempo at the start. Late subscribers receive an immediate fire
     * when MIDI is currently loaded; use {@link SynthPlayer.isMidiLoaded} for the raw state.
     * @eventProperty
     * @category Events - Lifecycle
     */
    public readonly midiLoaded: IEventEmitterOfT<PlaybackPosition>;

    /**
     * Fires whenever the number of loaded soundfonts changes (increment on
     * each successful `loadSoundFont`, decrement on each `removeSoundBank`).
     * The argument is the new total. A soundfont is not required for playback —
     * silent playback under external-clock sync is a valid mode.
     * @eventProperty
     * @category Events - Lifecycle
     */
    public readonly soundFontCountChanged: IEventEmitterOfT<number> = new EventEmitterOfT<number>();

    /**
     * Fires when the worker rejects a `loadSoundFont` — e.g. malformed SF2
     * header, unsupported format, empty buffer. Prior successful loads are
     * unaffected ({@link SynthPlayer.numberOfSoundFontsLoaded} does not change).
     * @eventProperty
     * @category Events - Errors
     */
    public readonly soundFontLoadFailed: IEventEmitterOfT<LoadFailedEventArgs> =
        new EventEmitterOfT<LoadFailedEventArgs>();

    /**
     * Fires when the worker rejects a `loadMidi` — e.g. malformed event list,
     * sequencer validation failure. {@link SynthPlayer.isMidiLoaded} is reset
     * to `false`; no `midiLoaded` event is emitted for the failed call.
     * @eventProperty
     * @category Events - Errors
     */
    public readonly midiLoadFailed: IEventEmitterOfT<LoadFailedEventArgs> = new EventEmitterOfT<LoadFailedEventArgs>();

    /**
     * Fires on every position update from the worker (during playback and on seeks).
     * @eventProperty
     * @category Events - Playback
     */
    public readonly positionChanged: IEventEmitterOfT<PlaybackPosition> = new EventEmitterOfT<PlaybackPosition>();

    /**
     * Fires on every playback-state transition. Late subscribers receive an
     * immediate fire with the current state and `stopped: false`.
     * @eventProperty
     * @category Events - Playback
     */
    public readonly stateChanged: IEventEmitterOfT<PlayerStateChangedEventArgs>;

    /**
     * Fires when playback reaches the end of the song or playback range
     * naturally (not on host-triggered `stop()`): at the end, before the
     * `stateChanged(stopped=true)` of the rewind to the range start; when
     * looping, each time the output reaches the loop start.
     * @eventProperty
     * @category Events - Playback
     */
    public readonly playbackEnded: IEventEmitter = new EventEmitter();

    /**
     * Fires in {@link PlaybackMode.ExternalClockOnly} when the worker moved the
     * sequencer by itself — a {@link seek}, the rewind of a stop, or a loop —
     * so the host can move its media element to the matching time. Not fired
     * for positions that follow {@link updateExternalTime}.
     * @eventProperty
     * @category Events - Playback
     */
    public readonly externalSeekRequested: IEventEmitterOfT<ExternalSeekEventArgs> =
        new EventEmitterOfT<ExternalSeekEventArgs>();

    /**
     * Fires when the count-in (if enabled) finishes and main playback begins.
     * @eventProperty
     * @category Events - Playback
     */
    public readonly countInFinished: IEventEmitter = new EventEmitter();

    /**
     * Fires when a one-time MIDI preview finishes naturally (sequencer
     * reached its end). Does NOT fire if the preview was cancelled via
     * `stop()` or replaced via a re-entrant `playOneTimeMidi(...)`.
     * @eventProperty
     * @category Events - Playback
     */
    public readonly oneTimeFinished: IEventEmitter = new EventEmitter();

    /**
     * Fires when the output plays MIDI events of the types selected by
     * {@link setMidiEventsFilter}, with the events in the order they were
     * dispatched (ascending tick): everything the synthesizer was given —
     * main song, count-in and generated metronome clicks, the events after a
     * loop restart, one-time previews (never the main song while a preview
     * plays) and `userEvent`s. Batches follow the output, at most one per
     * played-frames report; a seek, pause or stop drops events not yet heard.
     * @eventProperty
     * @category Events - Playback
     */
    public readonly midiEventsPlayed: IEventEmitterOfT<Array<MidiEvent>> = new EventEmitterOfT<Array<MidiEvent>>();

    /**
     * Fires when a one-time MIDI preview starts (`true`) and when it ends
     * (`false`): naturally (after {@link oneTimeFinished}), through `pause()`,
     * `stop()` or a new `loadMidi`. A preview replacing a running one fires nothing.
     * @eventProperty
     * @category Events - Playback
     */
    public readonly previewChanged: IEventEmitterOfT<boolean> = new EventEmitterOfT<boolean>();

    /**
     * Fires when the worker applied a {@link playbackRange} assignment, after
     * the seek to the range start it causes. Late subscribers receive an
     * immediate fire while a range is set.
     * @eventProperty
     * @category Events - Playback
     */
    public readonly playbackRangeChanged: IEventEmitterOfT<PlaybackRangeChangedEventArgs>;

    constructor() {
        this.ready = new EventEmitter(() => this._isReady);
        this.bankLoaded = new EventEmitter(() => this._numberOfSoundFontsLoaded > 0);
        this.midiLoaded = new EventEmitterOfT<PlaybackPosition>(() =>
            this._isMidiLoaded ? this._loadedMidiInfo : null
        );
        this.stateChanged = new EventEmitterOfT<PlayerStateChangedEventArgs>(
            () => new PlayerStateChangedEventArgs(this._state, false)
        );
        this.playbackRangeChanged = new EventEmitterOfT<PlaybackRangeChangedEventArgs>(() =>
            this._playbackRange !== null ? new PlaybackRangeChangedEventArgs(this._playbackRange) : null
        );
    }

    /**
     * Connects this player to a platform-specific audio output and delivers
     * the commands issued before, in order. The output may still be starting
     * (e.g. `WebAudioOutput` before its `init()` resolved): it keeps the
     * messages until its synthesis thread runs, and {@link ready} fires when
     * that thread reports in.
     */
    connect(output: ISynthOutput): void {
        if (this._destroyed) {
            return;
        }
        this._output = output;
        output.onMessage = (msg: AlphaSynthWorkerMessage) => this._handleMessage(msg);
        while (this._queued.length > 0) {
            const q = this._queued.shift()!;
            output.sendMessage(q.msg, q.transfer);
        }
    }

    get sampleRate(): number {
        return this._output?.sampleRate ?? 44100;
    }

    /**
     * Whether the worker has finished its initial setup. Flips to `true` on
     * the `alphasynth.ready` worker message; never flips back.
     */
    get isReady(): boolean {
        return this._isReady;
    }

    /**
     * Current playback position of the main song, mirrored from the worker's
     * `positionUpdate`s; {@link seek} and {@link seekTime} update it at once
     * (`isSeek`), the worker's reply then carries the resolved position.
     */
    get currentPosition(): PlaybackPosition {
        return this._currentPosition;
    }

    /** Main-song position in MIDI ticks ({@link currentPosition}). */
    get tickPosition(): number {
        return this._currentPosition.currentTick;
    }

    /**
     * Main-song position in milliseconds as listened, i.e. song time divided by
     * the {@link playbackSpeed} ({@link currentPosition}).
     */
    get timePosition(): number {
        return this._currentPosition.currentTime;
    }

    /**
     * Position and length of the loaded MIDI as reported with {@link midiLoaded}
     * (current tick/time 0, end tick, end time at the playback speed of the
     * load, start tempo), or null before the first successful load.
     */
    get loadedMidiInfo(): PlaybackPosition | null {
        return this._loadedMidiInfo;
    }

    /** Whether looping is enabled. */
    get isLooping(): boolean {
        return this._isLooping;
    }

    set isLooping(enabled: boolean) {
        this._isLooping = enabled;
        this._send({ cmd: 'alphasynth.setLoopEnabled', enabled });
    }

    /**
     * Current {@link PlayerState}. `Playing` while the worker is actively
     * generating audio (or following an external clock); `Paused` otherwise.
     * Hard-stop vs pause is distinguished on the {@link stateChanged} event's
     * `stopped` field — there is no separate `Stopped` state, matching
     * alphaTab's enum shape exactly.
     */
    get state(): PlayerState {
        return this._state;
    }

    /**
     * Whether a MIDI file is currently loaded in the worker. Flips to `true`
     * when the worker confirms a `loadMidi` (`midiLoaded` event) and back to
     * `false` if a subsequent `loadMidi` fails (`midiLoadFailed` event).
     */
    get isMidiLoaded(): boolean {
        return this._isMidiLoaded;
    }

    /**
     * Count of currently loaded soundfonts. Incremented on each successful
     * `loadSoundFont` and decremented on each `removeSoundBank`. A count of
     * 0 is a valid mode — playback produces silence (useful for external-
     * clock sync with a backing track). Subscribe to {@link soundFontCountChanged}
     * for edge-triggered updates.
     */
    get numberOfSoundFontsLoaded(): number {
        return this._numberOfSoundFontsLoaded;
    }

    /**
     * Current playback range, or null for full song. Assigning a range seeks
     * to its start (seeks are kept inside the range); stop and the natural
     * end rewind to the range start. {@link playbackRangeChanged} confirms
     * the assignment.
     */
    get playbackRange(): PlaybackRange | null {
        return this._playbackRange;
    }

    set playbackRange(range: PlaybackRange | null) {
        this._playbackRange = range;
        if (range !== null) {
            this._send({ cmd: 'alphasynth.setPlaybackRange', startTick: range.startTick, endTick: range.endTick });
        } else {
            this._send({ cmd: 'alphasynth.setPlaybackRange', startTick: 0, endTick: 0 });
        }
    }

    /**
     * Sends the SF2/SF3 `ArrayBuffer` to the synthesis thread. The buffer is
     * transferred (zero-copy) — the caller must not read or retain it after this call.
     */
    loadSoundFont(buffer: ArrayBuffer): void {
        this._send({ cmd: 'alphasynth.loadBank', buffer }, [buffer]);
    }

    loadMidi(
        events: Array<MidiEvent>,
        tempoMap: Array<MidiTempoEvent>,
        timeSigMap: Array<MidiTimeSigEvent>,
        ticksPerBeat: number,
        durationTicks: number
    ): void {
        this._midiLoadPending = true;
        this._send({
            cmd: 'alphasynth.loadMidi',
            events,
            tempoMap,
            timeSigMap,
            ticksPerBeat,
            durationTicks
        });
    }

    /**
     * Whether a one-time MIDI preview is active: `true` from `playOneTimeMidi`
     * until the preview ends (natural end, `pause()`, `stop()`, a new
     * `loadMidi`). {@link state}, {@link stateChanged} and {@link positionChanged}
     * describe the main song only and do not change while a preview plays
     * (alphaTab semantics); {@link previewChanged} reports the preview.
     */
    get isPreviewing(): boolean {
        return this._isPreviewing;
    }

    /**
     * Starts a one-time MIDI preview. Active main playback is paused first
     * (`stateChanged(Paused)`), like alphaTab's `playOneTimeMidiFile`.
     *
     * When the preview ends naturally (after its buffered audio has played),
     * the worker reloads the main MIDI at the paused position, then fires
     * {@link oneTimeFinished}. Main playback is NOT auto-resumed. `pause()`
     * and `stop()` end the preview early without that event; `seek()` during
     * the preview moves the main position it returns to.
     *
     * Re-entrance (calling while a preview is already playing) replaces
     * the current preview; only the latest preview's natural end fires
     * {@link oneTimeFinished}. Loop / range / count-in / metronome are all
     * bypassed during the preview.
     */
    playOneTimeMidi(
        events: Array<MidiEvent>,
        tempoMap: Array<MidiTempoEvent>,
        timeSigMap: Array<MidiTimeSigEvent>,
        ticksPerBeat: number,
        durationTicks: number
    ): void {
        this._isPreviewing = true;
        this._send({
            cmd: 'alphasynth.playOneTime',
            events,
            tempoMap,
            timeSigMap,
            ticksPerBeat,
            durationTicks
        });
    }

    /**
     * Selects the event types {@link midiEventsPlayed} reports: an `Int32Array`
     * indexed by `MidiEventTypeCode`, `1` selects the type. Build it with
     * `MidiEventTypeCodes.buildFilter(...)` or
     * `MidiEventTypeCodes.buildFilterFromAlphaTabTypes(...)`. The worker
     * records events only while a type is selected, so an empty filter costs nothing.
     */
    setMidiEventsFilter(mask: Int32Array): void {
        const copy = new Int32Array(mask.length);
        copy.set(mask);
        this._send({ cmd: 'alphasynth.setMidiEventsFilter', mask: copy });
    }

    /**
     * Installs or replaces the listener that receives every
     * {@link midiEventsPlayed} batch. Pass `null` to detach.
     */
    setMidiEventsListener(listener: MidiEventsListener | null): void {
        this._midiEventsListener = listener;
    }

    /** Selects no event type: {@link midiEventsPlayed} stops firing. */
    clearMidiEventsFilter(): void {
        this._send({ cmd: 'alphasynth.setMidiEventsFilter', mask: new Int32Array(0) });
    }

    /**
     * Starts playback (after the count-in, if enabled) at the current
     * position. The worker ignores the command unless a MIDI is loaded and
     * playback is paused or stopped (alphaTab `play()` contract). The result
     * predicts that decision from the mirrored state, which can lag the
     * worker by one message round trip: `false` when no MIDI is loaded or
     * being loaded, playback is running or a preview plays; `true` before {@link connect}.
     */
    play(): boolean {
        const accepted =
            this._output === null ||
            ((this._isMidiLoaded || this._midiLoadPending) &&
                this._state === PlayerState.Paused &&
                !this._isPreviewing);
        this._send({ cmd: 'alphasynth.play' });
        return accepted;
    }

    /**
     * Verbosity of the diagnostic log in this thread and in the synthesis
     * worker. Output appears once the host installs a {@link ILogger} as
     * {@link Logger.log} in the context that should print.
     */
    get logLevel(): LogLevel {
        return Logger.logLevel;
    }

    set logLevel(value: LogLevel) {
        Logger.logLevel = value;
        this._send({ cmd: 'alphasynth.setLogLevel', level: value });
    }

    /** Pauses playback; ends an active one-time preview. No-op while paused. */
    pause(): void {
        this._isPreviewing = false;
        this._send({ cmd: 'alphasynth.pause' });
    }

    stop(): void {
        // Cancels any in-flight one-time preview without firing
        // `oneTimeFinished` (host-cancel suppresses the natural-end event).
        // The mirror is cleared unconditionally so consecutive getters reflect
        // reality immediately; if no preview was active, the flag was already false.
        this._isPreviewing = false;
        this._send({ cmd: 'alphasynth.stop' });
    }

    /** Seeks the main song to a tick; the worker keeps it inside the {@link playbackRange}. */
    seek(tick: number): void {
        const t = tick > 0 ? tick : 0;
        this._updateSeekMirror(t, this._currentPosition.currentTime);
        this._send({ cmd: 'alphasynth.seek', tick: t });
    }

    /**
     * Seeks the main song to a time in the units of {@link timePosition}
     * (milliseconds as listened at the current {@link playbackSpeed}). The
     * worker converts it through the main MIDI's tempo map, also during a
     * count-in or preview, and reports the resulting tick.
     */
    seekTime(timeMs: number): void {
        const ms = timeMs > 0 ? timeMs : 0;
        this._updateSeekMirror(this._currentPosition.currentTick, ms);
        this._send({ cmd: 'alphasynth.seekTime', timeMs: ms });
    }

    private _updateSeekMirror(tick: number, timeMs: number): void {
        const p = this._currentPosition;
        this._currentPosition = {
            currentTick: tick,
            currentTime: timeMs,
            endTick: p.endTick,
            endTime: p.endTime,
            isSeek: true,
            originalTempo: p.originalTempo,
            modifiedTempo: p.modifiedTempo
        };
    }

    setVolume(channel: number, volume: number): void {
        this._send({ cmd: 'alphasynth.setVolume', channel, volume });
    }

    setMute(channel: number, muted: boolean): void {
        this._send({ cmd: 'alphasynth.setMute', channel, muted });
    }

    setSolo(channel: number, solo: boolean): void {
        this._send({ cmd: 'alphasynth.setSolo', channel, solo });
    }

    setMetronomeVolume(volume: number): void {
        this._send({ cmd: 'alphasynth.setMetronome', volume });
    }

    setCountIn(volume: number): void {
        this._send({ cmd: 'alphasynth.setCountIn', volume });
    }

    setPortCount(count: number): void {
        this._send({ cmd: 'alphasynth.setPortCount', count });
    }

    decodeSamples(requests: Array<SerializedDecodeRequest>): void {
        this._send({ cmd: 'alphasynth.decodeSamples', requests });
    }

    /**
     * Sets the universal real-time master volume.
     *
     * Input shares the SysEx 14-bit convention (16383 = 1.0× gain) but the
     * engine clamps the resulting gain to `[0, 3.0]` — values above 16383
     * act as a boost, matching alphaTab's `masterVolume` range (32766 ≈ 2.0×,
     * 49149 ≈ 3.0×). Values above 49149 saturate at 3.0×.
     *
     * @param volume 0–49149. Maps linearly to gain 0–3.0; clamped at both ends.
     */
    setMasterVolume(volume: number): void {
        this._send({ cmd: 'alphasynth.setMasterVolume', volume });
    }

    /** Selects a GS reverb type. @param type -1 = off, 0–7 = named GS reverb type. */
    setReverbType(type: number): void {
        this._send({ cmd: 'alphasynth.setReverbType', type });
    }

    /**
     * Selects the sample interpolation quality for notes started after the call.
     *
     * @param mode An `InterpolationMode` value.
     */
    setInterpolationMode(mode: InterpolationMode): void {
        this._send({ cmd: 'alphasynth.setInterpolationMode', mode });
    }

    /**
     * Selects how Bank Select MSB (CC0) and LSB (CC32) combine into the SF2 bank of melodic channels,
     * for notes started after the call. Default `BankSelectMode.Gs` (CC0 only); MIDI that addresses
     * banks as 14-bit numbers needs `BankSelectMode.Mma`.
     */
    setBankSelectMode(mode: BankSelectMode): void {
        this._send({ cmd: 'alphasynth.setBankSelectMode', mode });
    }

    /** Selects a GS chorus type. @param type -1 = off, 0–7 = named GS chorus type. */
    setChorusType(type: number): void {
        this._send({ cmd: 'alphasynth.setChorusType', type });
    }

    /** Sets the global master tuning offset. @param cents Tuning in cents (±100). */
    setMasterTuning(cents: number): void {
        this._send({ cmd: 'alphasynth.setMasterTuning', cents });
    }

    /**
     * Replaces the song transposition layer (alphaTab `applyTranspositionPitches`):
     * semitones per channel added to the key of every note, so the shifted key
     * also selects the sample zone. Channels absent from `pitches` get 0.
     * Sounding notes on non-percussion channels move with the change.
     */
    applyTranspositionPitches(pitches: Map<number, number>): void {
        const copy = new Map<number, number>();
        for (const [ch, semitones] of pitches) {
            copy.set(ch, semitones);
        }
        this._send({ cmd: 'alphasynth.applyTranspositionPitches', pitches: copy });
    }

    /**
     * Sets the live transposition layer of one channel (alphaTab
     * `setChannelTranspositionPitch`), added to the song layer. Ignored on
     * percussion channels (channel 9 of each port).
     */
    setChannelTranspositionPitch(channel: number, semitones: number): void {
        this._send({ cmd: 'alphasynth.setChannelTranspositionPitch', channel, semitones });
    }

    /** Removes a previously loaded sound bank by its ID. */
    removeSoundBank(bankId: number): void {
        this._send({ cmd: 'alphasynth.removeBank', bankId });
    }

    /**
     * Clears the per-channel mixer state set through this player — mute,
     * solo and both transposition layers — like alphaTab's `resetChannelStates`.
     * Voices, MIDI controllers, the playback state and the position are unchanged.
     */
    resetChannelStates(): void {
        this._send({ cmd: 'alphasynth.resetChannelStates' });
    }

    /**
     * Current playback speed multiplier (time-stretch, pitch-preserving).
     * 1.0 = normal; 0.5 = half-tempo; 2.0 = double-tempo. Clamped to
     * `[MinPlaybackSpeed, MaxPlaybackSpeed]` on update.
     */
    get playbackSpeed(): number {
        return this._playbackSpeed;
    }

    /**
     * Sets the playback-speed multiplier. The new value is clamped to
     * `[MinPlaybackSpeed, MaxPlaybackSpeed]` before being forwarded to the
     * worker. No ring-buffer flush is performed — a slider drag therefore
     * produces no dropouts; the worker bridges the rate change with a short
     * master micro-fade.
     */
    setPlaybackSpeed(speed: number): void {
        let s = speed;
        if (s < SynthConstants.MinPlaybackSpeed) {
            s = SynthConstants.MinPlaybackSpeed;
        }
        if (s > SynthConstants.MaxPlaybackSpeed) {
            s = SynthConstants.MaxPlaybackSpeed;
        }
        this._playbackSpeed = s;
        this._send({ cmd: 'alphasynth.setPlaybackSpeed', speed: s });
    }

    // ─── External-media sync ─────────────────────────────────────────

    /**
     * Active {@link PlaybackMode}. Mirrored locally for immediate reads.
     */
    get playbackMode(): number {
        return this._playbackMode;
    }

    /**
     * Switches between synthesized playback and external-clock mode. See
     * {@link PlaybackMode}. Any transition kills voices and flushes the ring
     * buffer on the worker — stop playback first for a clean state.
     *
     * {@link PlaybackMode.ExternalClockMixed} is rejected. Other
     * out-of-range values are ignored by the worker.
     */
    setPlaybackMode(mode: number): void {
        if (mode !== PlaybackMode.Synthesized && mode !== PlaybackMode.ExternalClockOnly) {
            return;
        }
        this._playbackMode = mode;
        this._send({ cmd: 'alphasynth.setPlaybackMode', mode });
    }

    /**
     * Reports an external-media clock tick to the worker. Hosts call this
     * from `HTMLMediaElement.timeupdate` (or a finer rAF-based source) while
     * in {@link PlaybackMode.ExternalClockOnly}. The worker advances the
     * sequencer and emits `positionUpdate` for UI cursor highlighting.
     *
     * No-op in Synthesized mode.
     *
     * @param timeMs Current media time in milliseconds.
     */
    updateExternalTime(timeMs: number): void {
        this._send({ cmd: 'alphasynth.externalTimeUpdate', timeMs });
    }

    /**
     * Reports an external-media playback-rate change to the worker. This
     * is informational: the media element time-stretches itself, so the
     * worker does not touch `_playbackSpeed` while in external mode.
     * Hosts should forward this rate to their external
     * `IExternalMediaHandler` so the media element actually changes speed.
     */
    setExternalRate(rate: number): void {
        this._send({ cmd: 'alphasynth.setExternalRate', rate });
    }

    /**
     * Informs the worker of the external-media total length in ms. Used by
     * the tail interval of the piecewise-linear sync-point map — past the
     * last anchor, {@link SyncPointMath} interpolates from the last sync
     * point to `(durationMs, songEndMs)`.
     */
    setBackingTrackDuration(durationMs: number): void {
        this._send({ cmd: 'alphasynth.setBackingTrackDuration', durationMs });
    }

    /**
     * Installs the array of {@link BackingTrackSyncPoint} anchors that map
     * external-media time to synth MIDI time. An empty array restores
     * identity mapping (`syncTimeMs === synthTimeMs`). Entries may be
     * provided in any order — the sequencer defensively sorts by
     * `synthTick` ascending. Typically called after loading a score that
     * ships sync points (GPIF / alphaTex `\sync`); the points remain in
     * effect until replaced. Safe to call mid-playback.
     */
    updateSyncPoints(syncPoints: Array<BackingTrackSyncPoint>): void {
        this._send({ cmd: 'alphasynth.updateSyncPoints', syncPoints });
    }

    /** Requests the output to resume audio (e.g. after user gesture). */
    activate(): void {
        this._output?.activate();
    }

    /**
     * Stops playback, asks the synthesis thread to release its engine and
     * exporters (it answers `alphasynth.destroyed`), and disconnects from the
     * output. The output itself (thread, audio device) is released by its
     * owner. The player cannot be reconnected afterwards.
     */
    destroy(): void {
        const output = this._output;
        this._destroyed = true;
        this._queued.splice(0, this._queued.length);
        if (output === null) {
            return;
        }
        this._send({ cmd: 'alphasynth.destroy' });
        output.onMessage = null;
        this._output = null;
    }

    // ─── Audio exporter ──────────────────────────────────────────────

    /**
     * Creates a worker-side exporter and returns its id. Caller drives the
     * exporter via {@link renderAudioExporter} / {@link disposeAudioExporter}.
     * Use {@link createAudioExporter} for the ergonomic Promise-based facade
     * that returns a managed {@link AudioExporter} instance.
     *
     * When `options.soundFontBuffers` is non-empty the buffers are transferred
     * across the worker boundary (caller loses references). When empty and a
     * live worker is connected, the worker's bank cache is inherited — the
     * caller MUST have loaded at least one bank via {@link loadSoundFont}
     * before calling this method.
     *
     * @returns The exporter id used for subsequent `render`/`dispose` calls.
     */
    createAudioExporterCallback(
        options: AudioExportOptions,
        events: Array<MidiEvent>,
        tempoMap: Array<MidiTempoEvent>,
        timeSigMap: Array<MidiTimeSigEvent>,
        ticksPerBeat: number,
        durationTicks: number
    ): number {
        const exporterId = this._nextExporterId++;
        this._sendExporterCreate(exporterId, options, events, tempoMap, timeSigMap, ticksPerBeat, durationTicks);
        return exporterId;
    }

    private _sendExporterCreate(
        exporterId: number,
        options: AudioExportOptions,
        events: Array<MidiEvent>,
        tempoMap: Array<MidiTempoEvent>,
        timeSigMap: Array<MidiTimeSigEvent>,
        ticksPerBeat: number,
        durationTicks: number
    ): void {
        const inheritBanks = options.soundFontBuffers.length === 0;
        // Transfer any supplied buffers so the worker takes ownership.
        const transfer: Array<ArrayBuffer> = [];
        for (let i = 0; i < options.soundFontBuffers.length; i++) {
            transfer.push(options.soundFontBuffers[i]);
        }
        this._send(
            {
                cmd: 'alphasynth.exporter.create',
                exporterId: exporterId,
                options: options,
                inheritBanks: inheritBanks,
                events: events,
                tempoMap: tempoMap,
                timeSigMap: timeSigMap,
                ticksPerBeat: ticksPerBeat,
                durationTicks: durationTicks
            },
            transfer
        );
    }

    /** Requests up to `milliseconds` of audio from the given exporter. */
    renderAudioExporter(exporterId: number, milliseconds: number): void {
        this._send({ cmd: 'alphasynth.exporter.render', exporterId: exporterId, milliseconds: milliseconds });
    }

    /** Disposes the given exporter on the worker. */
    disposeAudioExporter(exporterId: number): void {
        this._send({ cmd: 'alphasynth.exporter.dispose', exporterId: exporterId });
    }

    /**
     * Primary ergonomic entry point. Resolves when the worker signals
     * `exporter.created`; rejects on `exporter.error`. The returned
     * {@link AudioExporter}'s `render`/`destroy` use the same transport.
     *
     * @async
     */
    createAudioExporter(
        options: AudioExportOptions,
        events: Array<MidiEvent>,
        tempoMap: Array<MidiTempoEvent>,
        timeSigMap: Array<MidiTimeSigEvent>,
        ticksPerBeat: number,
        durationTicks: number
    ): Promise<AudioExporter> {
        return new Promise<AudioExporter>(
            (resolve: (exporter: AudioExporter) => void, reject: (err: Error) => void) => {
                // Registered before the request goes out: a transport that
                // replies synchronously must find the pending entry.
                const id = this._nextExporterId++;
                const transport: AudioExporterTransport = new SynthPlayerExporterTransport(this, id);
                const exporter = new AudioExporter(id, transport);
                this._exporters.set(id, exporter);
                const pending: PendingCreate = { resolve: resolve, reject: reject };
                this._pendingCreates.set(id, pending);
                this._sendExporterCreate(id, options, events, tempoMap, timeSigMap, ticksPerBeat, durationTicks);
            }
        );
    }

    private _send(msg: AlphaSynthWorkerMessage, transfer?: Array<ArrayBuffer>): void {
        if (transfer === undefined) {
            transfer = [];
        }
        if (this._output !== null) {
            this._output.sendMessage(msg, transfer);
        } else if (!this._destroyed) {
            this._queued.push({ msg: msg, transfer: transfer });
        }
    }

    private _handleMessage(msg: AlphaSynthWorkerMessage): void {
        switch (msg.cmd) {
            case 'alphasynth.ready':
                this._isReady = true;
                (this.ready as EventEmitter).trigger();
                break;
            case 'alphasynth.bankLoaded':
                this._numberOfSoundFontsLoaded++;
                (this.bankLoaded as EventEmitter).trigger();
                (this.soundFontCountChanged as EventEmitterOfT<number>).trigger(this._numberOfSoundFontsLoaded);
                break;
            case 'alphasynth.bankRemoved':
                if (this._numberOfSoundFontsLoaded > 0) {
                    this._numberOfSoundFontsLoaded--;
                }
                (this.soundFontCountChanged as EventEmitterOfT<number>).trigger(this._numberOfSoundFontsLoaded);
                break;
            case 'alphasynth.bankInfo':
                (this.bankInfo as EventEmitterOfT<BankInfoEventArgs>).trigger(
                    new BankInfoEventArgs(msg.bankId, msg.name)
                );
                break;
            case 'alphasynth.midiLoaded': {
                this._isMidiLoaded = true;
                this._midiLoadPending = false;
                const info: PlaybackPosition = {
                    currentTick: 0,
                    currentTime: 0,
                    endTick: msg.endTick,
                    endTime: msg.endTime,
                    isSeek: false,
                    originalTempo: msg.originalTempo,
                    modifiedTempo: msg.modifiedTempo
                };
                this._loadedMidiInfo = info;
                (this.midiLoaded as EventEmitterOfT<PlaybackPosition>).trigger(info);
                break;
            }
            case 'alphasynth.soundFontLoadFailed':
                (this.soundFontLoadFailed as EventEmitterOfT<LoadFailedEventArgs>).trigger(
                    new LoadFailedEventArgs(msg.message)
                );
                break;
            case 'alphasynth.midiLoadFailed':
                this._isMidiLoaded = false;
                this._midiLoadPending = false;
                (this.midiLoadFailed as EventEmitterOfT<LoadFailedEventArgs>).trigger(
                    new LoadFailedEventArgs(msg.message)
                );
                break;
            case 'alphasynth.positionUpdate':
                this._currentPosition = {
                    currentTick: msg.currentTick,
                    currentTime: msg.currentTime,
                    endTick: msg.endTick,
                    endTime: msg.endTime,
                    isSeek: msg.isSeek,
                    originalTempo: msg.originalTempo,
                    modifiedTempo: msg.modifiedTempo
                };
                (this.positionChanged as EventEmitterOfT<PlaybackPosition>).trigger(this._currentPosition);
                break;
            case 'alphasynth.stateChanged':
                this._state = msg.isPlaying ? PlayerState.Playing : PlayerState.Paused;
                (this.stateChanged as EventEmitterOfT<PlayerStateChangedEventArgs>).trigger(
                    new PlayerStateChangedEventArgs(this._state, msg.stopped)
                );
                break;
            case 'alphasynth.finished':
                (this.playbackEnded as EventEmitter).trigger();
                break;
            case 'alphasynth.externalSeek':
                (this.externalSeekRequested as EventEmitterOfT<ExternalSeekEventArgs>).trigger(
                    new ExternalSeekEventArgs(msg.timeMs)
                );
                break;
            case 'alphasynth.countInFinished':
                (this.countInFinished as EventEmitter).trigger();
                break;
            case 'alphasynth.oneTimeFinished':
                (this.oneTimeFinished as EventEmitter).trigger();
                break;
            case 'alphasynth.midiEventsPlayed':
                if (this._midiEventsListener !== null) {
                    this._midiEventsListener.onEvents(msg.events);
                }
                (this.midiEventsPlayed as EventEmitterOfT<Array<MidiEvent>>).trigger(msg.events);
                break;
            case 'alphasynth.previewChanged':
                this._isPreviewing = msg.isPreviewing;
                (this.previewChanged as EventEmitterOfT<boolean>).trigger(msg.isPreviewing);
                break;
            case 'alphasynth.playbackRangeChanged': {
                const range: PlaybackRange | null =
                    msg.endTick > 0 ? { startTick: msg.startTick, endTick: msg.endTick } : null;
                this._playbackRange = range;
                (this.playbackRangeChanged as EventEmitterOfT<PlaybackRangeChangedEventArgs>).trigger(
                    new PlaybackRangeChangedEventArgs(range)
                );
                break;
            }
            case 'alphasynth.exporter.created': {
                const pending = this._pendingCreates.get(msg.exporterId);
                if (pending !== undefined) {
                    this._pendingCreates.delete(msg.exporterId);
                    const exporter = this._exporters.get(msg.exporterId);
                    if (exporter !== undefined) {
                        pending.resolve(exporter);
                    } else {
                        pending.reject(new Error(`exporter ${msg.exporterId} missing from local map`));
                    }
                }
                break;
            }
            case 'alphasynth.exporter.rendered': {
                const exporter = this._exporters.get(msg.exporterId);
                if (exporter !== undefined) {
                    exporter.deliverChunk(msg.chunk);
                }
                break;
            }
            case 'alphasynth.exporter.error': {
                const pending = this._pendingCreates.get(msg.exporterId);
                if (pending !== undefined) {
                    this._pendingCreates.delete(msg.exporterId);
                    pending.reject(new Error(msg.message));
                }
                const exporter = this._exporters.get(msg.exporterId);
                if (exporter !== undefined) {
                    exporter.deliverError(msg.message);
                }
                break;
            }
        }
    }

    /**
     * Internal hook called by {@link AudioExporter} to forward render/dispose
     * transport commands. Not part of the public API.
     */
    _sendExporterRender(exporterId: number, milliseconds: number): void {
        this.renderAudioExporter(exporterId, milliseconds);
    }

    /**
     * Internal hook called by {@link AudioExporter} to forward dispose
     * commands. Also removes the exporter from the demultiplexer map.
     */
    _sendExporterDispose(exporterId: number): void {
        this.disposeAudioExporter(exporterId);
        this._exporters.delete(exporterId);
    }
}

/**
 * Concrete {@link AudioExporterTransport} bound to a SynthPlayer instance.
 * The transport is an implementation detail of how SynthPlayer multiplexes
 * exporter traffic onto the single worker port.
 *
 * @internal
 */
class SynthPlayerExporterTransport implements AudioExporterTransport {
    private readonly _player: SynthPlayer;

    constructor(player: SynthPlayer, _exporterId: number) {
        this._player = player;
    }

    sendRender(exporterId: number, milliseconds: number): void {
        this._player._sendExporterRender(exporterId, milliseconds);
    }

    sendDispose(exporterId: number): void {
        this._player._sendExporterDispose(exporterId);
    }
}
