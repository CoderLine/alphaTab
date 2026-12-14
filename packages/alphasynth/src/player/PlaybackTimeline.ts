import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { Sf2Reader } from '@coderline/alphasynth/core/soundfont/Sf2Reader';
import { CountInPlanner } from '@coderline/alphasynth/player/CountInPlanner';
import type { ISynthClock } from '@coderline/alphasynth/player/ISynthClock';
import type { ITimelineClockInput } from '@coderline/alphasynth/player/ITimelineClockInput';
import { Logger } from '@coderline/alphasynth/player/Logger';
import { LogLevel } from '@coderline/alphasynth/player/LogLevel';
import type { MediaLine } from '@coderline/alphasynth/player/MediaClock';
import { MediaClockInput } from '@coderline/alphasynth/player/MediaClockInput';
import { MidiEventTypeCodes } from '@coderline/alphasynth/player/MidiEventTypeCode';
import { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
import type { MidiEvent, MidiFile, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import type { SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import type { TickSampleConverter } from '@coderline/alphasynth/player/TickSampleConverter';

/**
 * The host of a {@link PlaybackTimeline}: the message channel to the player, plus the clock the
 * timeline's input reads, a periodic tick it can request and the channel to the renderer.
 *
 * @internal
 */
export interface PlaybackTimelineOutput extends SynthWorkerOutput {
    /** The clock moments of media times and ticks are read from; `null` for a host without one. */
    readonly clock: ISynthClock | null;

    /**
     * Sends `msg` to the renderer, for an input whose clock is the renderer
     * ({@link PlayedFramesClockInput}). Dropped while the host has no renderer.
     */
    sendToRenderer(msg: AlphaSynthWorkerMessage): void;

    /**
     * Requests {@link PlaybackTimeline.tick} every `intervalMs` milliseconds, queued like all other
     * work of the timeline. A request while ticking restarts the period.
     */
    startTicking(intervalMs: number): void;

    /** Ends the ticks; none arrives after this call. */
    stopTicking(): void;

    /**
     * Receives the media's line whenever it changes, for a renderer that plays the song with
     * the media (`alphasynth.mediaLine`). The line is not changed afterwards.
     */
    publishMediaLine(line: MediaLine): void;
}

/**
 * The song position of a player, kept in the thread that hosts the player and speaking the worker
 * protocol of {@link SynthPlayer}, so the player and its host stay as they are.
 *
 * The timeline holds the song as a {@link MidiSequencer} without a synthesizer, the play state,
 * the position, loop and playback range, sync points, playback speed, the count-in volume and the
 * played-events filter, and it alone reports `positionUpdate`, `midiEventsPlayed`, `stateChanged`,
 * `finished`, `countInFinished`, `playbackRangeChanged`, `midiLoaded` and `externalSeek`, and it
 * publishes the media's line ({@link PlaybackTimelineOutput.publishMediaLine}). When to move is
 * decided by its {@link ITimelineClockInput}, which the host gives it and can switch. A
 * {@link MediaClockInput} moves it by media time, playing through to a position ({@link playTo})
 * or jumping to one ({@link jumpTo}), and a {@link WallClockInput} plays it through on the
 * platform clock; loop, range end and song end are then checked on every move. A
 * {@link PlayedFramesClockInput} moves it by the song samples its renderer reports as played
 * ({@link followSample}, {@link passLoopSeams}, {@link settleAt}, {@link endAt} and the count-in
 * operations); the renderer renders ahead, so it decides loop seams and ends, and positions use
 * the renderer's formula (tick from the sample through the tempo map, time divided by the speed,
 * both clamped to the end). A play with a count-in volume above 0 starts with a count-in planned
 * by {@link CountInPlanner}, whose clicks the timeline reports from its own copy of it.
 *
 * Sound fonts are validated and kept as bytes, never decoded: `loadBank` answers `bankInfo` and
 * `bankLoaded` with an id of the timeline's own counter, or `soundFontLoadFailed`. Mixer,
 * one-shot and decode messages are ignored, as nothing is rendered; audio exports are answered
 * with `exporter.error`. Messages run to completion; the timeline schedules no work of its own.
 * Transpilable to C#/Kotlin.
 *
 * @internal
 */
export class PlaybackTimeline {
    private _output!: PlaybackTimelineOutput;
    private _input!: ITimelineClockInput;
    /** Whether {@link init} or {@link useClockInput} gave the timeline an input. */
    private _hasInput: boolean = false;
    private _sampleRate: number = 44100;
    private readonly _sequencer: MidiSequencer = new MidiSequencer();
    private _mainConverter: TickSampleConverter | null = null;

    private _midiLoaded: boolean = false;
    private _playing: boolean = false;
    private _destroyed: boolean = false;

    /** The position in media ("sync") milliseconds; never decreases outside a jump or seek. */
    private _positionSyncMs: number = 0;
    private _playbackSpeed: number = 1;

    private _loopEnabled: boolean = false;
    private _rangeStartTick: number = 0;
    private _rangeEndTick: number = 0;

    private _endTicks: number = 0;
    private _endSamples: number = 0;
    private _endTimeMs: number = 0;

    /** Filter mask indexed by `MidiEventTypeCode`; null = nothing is reported. */
    private _playedFilter: Int32Array | null = null;

    private _countInVolume: number = 0;
    /** The count-in of the current play while {@link _inCountIn}; no song positions meanwhile. */
    private readonly _countIn: MidiSequencer = new MidiSequencer();
    private _inCountIn: boolean = false;
    /** The renderer reported the count-in as rendered; a seek then goes to the song directly. */
    private _countInRendered: boolean = false;

    /** The song as loaded, for planning count-ins. */
    private _events: Array<MidiEvent> = [];
    private _tempoMap: Array<MidiTempoEvent> = [];
    private _timeSigMap: Array<MidiTimeSigEvent> = [];
    private _ticksPerBeat: number = 480;

    private readonly _bankBuffers: Array<ArrayBuffer> = [];
    private readonly _bankIds: Array<number> = [];
    private _nextBankId: number = 0;

    /** Whether the timeline plays (between play and the next pause, stop or end). */
    public get isPlaying(): boolean {
        return this._playing;
    }

    /** The position in media milliseconds, before the sync points map it to song time. */
    public get positionSyncMs(): number {
        return this._positionSyncMs;
    }

    /** The current position in MIDI ticks. */
    public get currentTick(): number {
        return this._sequencer.currentTick;
    }

    /** The current position in song samples. */
    public get currentSample(): number {
        return this._sequencer.currentSample;
    }

    /** Whether a play's count-in is in progress: its clicks are reported, no song positions. */
    public get isInCountIn(): boolean {
        return this._inCountIn;
    }

    /** The length of the count-in in progress, in its samples. */
    public get countInSamples(): number {
        return this._countIn.durationSamples;
    }

    /** The sample the count-in in progress has been played through to. */
    public get countInSample(): number {
        return this._countIn.currentSample;
    }

    /** The sample rate of the tick↔sample conversion, given by {@link init}. */
    public get sampleRate(): number {
        return this._sampleRate;
    }

    /** The playback speed, which divides the reported song times. */
    public get playbackSpeed(): number {
        return this._playbackSpeed;
    }

    /**
     * The bytes of the loaded sound fonts, in load order. Owned by the timeline; callers copy them
     * before transferring.
     */
    public get loadedBankBuffers(): Array<ArrayBuffer> {
        return this._bankBuffers;
    }

    /** The ids the timeline gave the loaded sound fonts, parallel to {@link loadedBankBuffers}. */
    public get loadedBankIds(): Array<number> {
        return this._bankIds;
    }

    /** Whether sync points are set: they then map the time axis to the song. */
    public get hasSyncPoints(): boolean {
        return this._sequencer.syncPoints.length > 0;
    }

    /** The song sample at media time `syncTimeMs` (milliseconds of the time axis), through the sync points. */
    public songSampleAtSyncTime(syncTimeMs: number): number {
        return (this._sequencer.syncTimeToSynthTimeMs(syncTimeMs) / 1000) * this._sampleRate;
    }

    /** The clock input moving this timeline. */
    public get clockInput(): ITimelineClockInput {
        return this._input;
    }

    /**
     * Connects the timeline to its host and reports `ready`.
     *
     * @param sampleRate The sample rate of the song's tick↔sample conversion; for an input whose
     * clock is a renderer, the renderer's sample rate.
     * @param input The clock input moving the timeline; `null` for a {@link MediaClockInput}.
     */
    public init(sampleRate: number, output: PlaybackTimelineOutput, input: ITimelineClockInput | null = null): void {
        this._sampleRate = sampleRate;
        this._output = output;
        this._input = input ?? new MediaClockInput(this, output);
        this._hasInput = true;
        output.sendToMain({ cmd: 'alphasynth.ready' });
    }

    /**
     * Moves the timeline by `input` from now on; the previous input gets no further calls and is
     * not destroyed. An input that does not render ahead continues from the current position.
     */
    public useClockInput(input: ITimelineClockInput): void {
        this._input = input;
        this._hasInput = true;
        if (!input.rendersAhead && this._sequencer.converter !== null) {
            const synthTimeMs = (this._sequencer.currentSample / this._sampleRate) * 1000;
            this._positionSyncMs = this._sequencer.synthTimeToSyncTimeMs(synthTimeMs);
        }
    }

    /** Called by the host on every tick it was asked for. */
    public tick(): void {
        if (!this._destroyed) {
            this._input.tick();
        }
    }

    /** Dispatches a message of the player. */
    public handleMessage(msg: AlphaSynthWorkerMessage): void {
        if (this._destroyed) {
            return;
        }
        if (Logger.isEnabled(LogLevel.Debug)) {
            Logger.debug('PlaybackTimeline', `command ${msg.cmd}`);
        }
        if (this._input.handleMessage(msg)) {
            return;
        }
        switch (msg.cmd) {
            case 'alphasynth.setLogLevel':
                Logger.logLevel = msg.level;
                break;
            case 'alphasynth.setMidiEventsFilter':
                this._setPlayedFilter(msg.mask);
                break;
            case 'alphasynth.setCountIn':
                this._countInVolume = msg.volume;
                break;
            case 'alphasynth.loadBank':
                this._loadBank(msg.buffer);
                break;
            case 'alphasynth.removeBank': {
                const index = this._bankIds.indexOf(msg.bankId);
                if (index >= 0) {
                    this._bankIds.splice(index, 1);
                    this._bankBuffers.splice(index, 1);
                }
                this._output.sendToMain({ cmd: 'alphasynth.bankRemoved', bankId: msg.bankId });
                break;
            }
            case 'alphasynth.loadMidi':
                try {
                    this._loadMidi(msg.events, msg.tempoMap, msg.timeSigMap, msg.ticksPerBeat, msg.durationTicks);
                } catch (err) {
                    this._midiLoaded = false;
                    const message = err instanceof Error ? err.message : String(err);
                    Logger.error('PlaybackTimeline', `MIDI load failed: ${message}`);
                    this._output.sendToMain({ cmd: 'alphasynth.midiLoadFailed', message });
                }
                break;
            case 'alphasynth.play':
                this._play();
                break;
            case 'alphasynth.pause':
                this._pause();
                break;
            case 'alphasynth.stop':
                if (this._midiLoaded) {
                    this._resetToStopped();
                }
                break;
            case 'alphasynth.seek':
                this._seek(msg.tick);
                break;
            case 'alphasynth.seekTime':
                this._seekTime(msg.timeMs);
                break;
            case 'alphasynth.setPlaybackRange':
                this._setPlaybackRange(msg.startTick, msg.endTick);
                break;
            case 'alphasynth.setLoopEnabled':
                this._loopEnabled = msg.enabled;
                break;
            case 'alphasynth.setPlaybackSpeed':
                this._setPlaybackSpeed(msg.speed);
                break;
            case 'alphasynth.setBackingTrackDuration':
                this._sequencer.setBackingTrackDurationMs(msg.durationMs);
                break;
            case 'alphasynth.updateSyncPoints':
                this._sequencer.setSyncPoints(msg.syncPoints);
                if (!this._input.rendersAhead) {
                    this._onSyncPointsChanged();
                }
                break;
            case 'alphasynth.exporter.create':
                this._output.sendToMain({
                    cmd: 'alphasynth.exporter.error',
                    exporterId: msg.exporterId,
                    message: 'a player following a media renders no audio'
                });
                break;
            case 'alphasynth.exporter.render':
                this._output.sendToMain({
                    cmd: 'alphasynth.exporter.error',
                    exporterId: msg.exporterId,
                    message: `unknown exporterId ${msg.exporterId}`
                });
                break;
            case 'alphasynth.destroy':
                this.destroy();
                this._output.sendToMain({ cmd: 'alphasynth.destroyed' });
                break;
        }
    }

    /**
     * Plays through to `syncTimeMs` (media milliseconds) if it lies ahead of the position: the
     * sequencer advances and the events in between are reported in order, then the position;
     * loop, range end and song end are checked. A target at or behind the position leaves it
     * where it is. A count-in in progress ends first, with its remaining clicks.
     *
     * @param reportAlways Whether the position is reported also when it did not move.
     */
    public playTo(syncTimeMs: number, reportAlways: boolean): void {
        const sequencer = this._sequencer;
        if (sequencer.converter === null) {
            return;
        }
        if (this._inCountIn) {
            this._leaveCountIn();
        }
        let moved = false;
        if (syncTimeMs > this._positionSyncMs) {
            moved = true;
            this._positionSyncMs = syncTimeMs;
            const targetSample = Math.round((sequencer.syncTimeToSynthTimeMs(syncTimeMs) / 1000) * this._sampleRate);
            const samples = targetSample - sequencer.currentSample;
            if (samples > 0) {
                if (!sequencer.isPlaying) {
                    sequencer.play();
                }
                const firstEvent = sequencer.eventIndex;
                sequencer.advance(null, samples);
                this._reportPlayed(sequencer, firstEvent);
            }
        }
        if (moved || reportAlways) {
            this._emitPosition(this._positionSyncMs, false);
        }
        if (moved) {
            this._checkEnd(sequencer.syncTimeToTick(this._positionSyncMs));
        }
    }

    /**
     * Jumps to `syncTimeMs` (media milliseconds) without reporting the events in between; the
     * position is reported as a seek, then loop, range end and song end are checked.
     */
    public jumpTo(syncTimeMs: number): void {
        const sequencer = this._sequencer;
        if (sequencer.converter === null) {
            return;
        }
        this._positionSyncMs = syncTimeMs;
        const tick = sequencer.syncTimeToTick(syncTimeMs);
        sequencer.seek(tick);
        this._emitPosition(syncTimeMs, true);
        this._checkEnd(tick);
    }

    /**
     * Places a paused timeline at `syncTimeMs` (media milliseconds) without reporting events.
     *
     * @param isSeek Whether the position is reported as a seek.
     */
    public placeAt(syncTimeMs: number, isSeek: boolean): void {
        const sequencer = this._sequencer;
        if (sequencer.converter === null) {
            return;
        }
        this._positionSyncMs = syncTimeMs;
        sequencer.seek(sequencer.syncTimeToTick(syncTimeMs));
        this._emitPosition(syncTimeMs, isSeek);
    }

    /** Reports the current position again (not as a seek). */
    public reportPosition(): void {
        if (this._sequencer.converter !== null) {
            this._emitPosition(this._positionSyncMs, false);
        }
    }

    /**
     * Plays a playing timeline through to song sample `sample` if it lies ahead, reporting the
     * events in between; a count-in in progress ends first, with its remaining clicks. With
     * `periodic`, the position is reported. Loop, range end and song end are not checked: a
     * renderer reports them.
     */
    public followSample(sample: number, periodic: boolean): void {
        if (!this._playing || this._sequencer.converter === null) {
            return;
        }
        if (this._inCountIn) {
            this._leaveCountIn();
        }
        this._advanceTo(this._sequencer, sample);
        if (periodic) {
            this._sendPositionForSample(this._sequencer.currentSample, false);
        }
    }

    /**
     * The listener heard `count` loop seams: for each, the remaining events of the pass up to song
     * sample `passEndSample` are reported, then `finished`, and the timeline continues at the loop
     * start without reporting a seek.
     */
    public passLoopSeams(count: number, passEndSample: number): void {
        if (!this._playing || this._sequencer.converter === null) {
            return;
        }
        const sequencer = this._sequencer;
        const startTick = this._rangeEndTick > 0 ? this._rangeStartTick : 0;
        for (let i = 0; i < count; i++) {
            this._advanceTo(sequencer, passEndSample);
            this._output.sendToMain({ cmd: 'alphasynth.finished' });
            sequencer.seek(startTick);
        }
    }

    /** A pause faded out at song sample `sample`: a paused timeline places itself there, reported as a seek. */
    public settleAt(sample: number): void {
        const converter = this._sequencer.converter;
        if (this._playing || converter === null) {
            return;
        }
        this._sequencer.seek(converter.samplesToTicks(sample));
        this._sendPositionForSample(sample, true);
    }

    /**
     * The listener heard the end of the song or playback range at song sample `sample`: the
     * timeline plays through to it ({@link followSample}), reports `finished` and stops at the
     * range start.
     */
    public endAt(sample: number, periodic: boolean): void {
        if (!this._playing) {
            return;
        }
        this.followSample(sample, periodic);
        Logger.debug('PlaybackTimeline', 'the renderer reached the end');
        this._output.sendToMain({ cmd: 'alphasynth.finished' });
        this._resetToStopped();
    }

    /** Plays the count-in in progress through to its sample `sample`, reporting its clicks. */
    public playCountInTo(sample: number): void {
        if (this._playing && this._inCountIn) {
            this._advanceTo(this._countIn, sample);
        }
    }

    /** The renderer rendered the whole count-in: `countInFinished` is reported. */
    public countInRendered(): void {
        if (this._playing && this._inCountIn && !this._countInRendered) {
            this._countInRendered = true;
            this._output.sendToMain({ cmd: 'alphasynth.countInFinished' });
        }
    }

    /** Stops the clock input; no message is sent afterwards. */
    public destroy(): void {
        if (this._destroyed) {
            return;
        }
        this._playing = false;
        if (this._hasInput) {
            this._input.destroy();
        }
        this._destroyed = true;
        this._bankBuffers.splice(0, this._bankBuffers.length);
        this._bankIds.splice(0, this._bankIds.length);
    }

    // ─── sound fonts ─────────────────────────────────────────────────

    /**
     * Validates the RIFF structure of an SF2/SF3 file (the checks of `Sf2SoundBank.load` before
     * any preset is resolved or sample decoded) and keeps its bytes.
     */
    private _loadBank(buffer: ArrayBuffer): void {
        try {
            const raw = Sf2Reader.parse(buffer);
            Sf2Reader.validate(raw);
            const bankId = this._nextBankId++;
            this._bankBuffers.push(buffer);
            this._bankIds.push(bankId);
            this._output.sendToMain({ cmd: 'alphasynth.bankInfo', bankId: bankId, name: raw.name });
            this._output.sendToMain({ cmd: 'alphasynth.bankLoaded' });
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            Logger.error('PlaybackTimeline', `sound font load failed: ${message}`);
            this._output.sendToMain({ cmd: 'alphasynth.soundFontLoadFailed', message });
        }
    }

    // ─── song ────────────────────────────────────────────────────────

    private _loadMidi(
        events: Array<MidiEvent>,
        tempoMap: Array<MidiTempoEvent>,
        timeSigMap: Array<MidiTimeSigEvent>,
        ticksPerBeat: number,
        durationTicks: number
    ): void {
        if (this._playing) {
            this._resetToStopped();
        }
        this._events = events;
        this._tempoMap = tempoMap;
        this._timeSigMap = timeSigMap;
        this._ticksPerBeat = ticksPerBeat;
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
        this._mainConverter = this._sequencer.converter;
        this._endSamples = this._sequencer.durationSamples;
        this._endTicks = durationTicks;
        this._endTimeMs = ((this._endSamples / this._sampleRate) * 1000) / this._playbackSpeed;
        this._positionSyncMs = 0;
        this._midiLoaded = true;

        this._sendPosition(0, 0, true);
        Logger.info('PlaybackTimeline', `MIDI loaded: ${events.length} events, ${durationTicks} ticks`);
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

    // ─── transport ───────────────────────────────────────────────────

    /**
     * Starts playing at the position, after a count-in when the count-in volume is above 0;
     * ignored without a song or while playing.
     */
    private _play(): void {
        if (!this._midiLoaded || this._playing) {
            return;
        }
        this._playing = true;
        const countIn = this._countInVolume > 0;
        if (countIn) {
            this._startCountIn(this._sequencer.currentTick);
        }
        this._sequencer.play();
        this._output.sendToMain({ cmd: 'alphasynth.stateChanged', isPlaying: true, stopped: false });
        this._input.play(countIn);
    }

    /** Starts the count-in leading into `tick`; its clicks are reported as the input plays it. */
    private _startCountIn(tick: number): void {
        const plan = CountInPlanner.plan(
            this._events,
            this._tempoMap,
            this._timeSigMap,
            this._ticksPerBeat,
            this._endTicks,
            tick
        );
        this._countIn.load(CountInPlanner.toMidiFile(plan), this._sampleRate);
        this._countIn.play();
        this._inCountIn = true;
        this._countInRendered = false;
    }

    /** Ends the count-in in progress, reporting its clicks not reported yet. */
    private _leaveCountIn(): void {
        this._advanceTo(this._countIn, this._countIn.durationSamples);
        this._inCountIn = false;
    }

    /** Pauses a playing timeline; ignored while paused, as alphaTab's `AlphaSynth.pause`. */
    private _pause(): void {
        if (!this._playing) {
            return;
        }
        this._playing = false;
        this._inCountIn = false;
        this._sequencer.pause();
        this._output.sendToMain({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: false });
        this._input.pause();
    }

    /**
     * Stops at the playback range start (tick 0 without a range): the position is reported as a
     * seek, then the stopped state, then the input is stopped there.
     */
    private _resetToStopped(): void {
        this._playing = false;
        this._inCountIn = false;
        const sequencer = this._sequencer;
        sequencer.pause();
        const startTick = this._rangeEndTick > 0 ? this._rangeStartTick : 0;
        sequencer.seek(startTick);
        this._sendPosition(startTick, this._timeOfTick(startTick), true);
        this._output.sendToMain({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: true });
        const syncTimeMs = this._syncTimeOfTick(startTick);
        this._positionSyncMs = syncTimeMs;
        this._input.stop(startTick, syncTimeMs);
    }

    /**
     * Seeks to `requestedTick`, kept inside the playback range; reported as a seek, then the input
     * is asked to follow. Playback continues from there; a count-in not yet rendered restarts
     * towards the new tick.
     */
    private _seek(requestedTick: number): void {
        let tick = requestedTick > 0 ? requestedTick : 0;
        if (this._rangeEndTick > 0) {
            if (tick < this._rangeStartTick) {
                tick = this._rangeStartTick;
            } else if (tick > this._rangeEndTick) {
                tick = this._rangeEndTick;
            }
        }
        if (this._inCountIn) {
            if (this._countInRendered) {
                this._inCountIn = false;
            } else {
                this._startCountIn(tick);
            }
        }
        this._sequencer.seek(tick);
        this._sendPosition(tick, this._timeOfTick(tick), true);
        this._moveInputTo(tick);
    }

    /** Seeks to a song time in the reported (playback-speed scaled) milliseconds of `positionUpdate`. */
    private _seekTime(timeMs: number): void {
        const converter = this._mainConverter;
        if (converter === null) {
            return;
        }
        const ms = timeMs > 0 ? timeMs : 0;
        this._seek(converter.samplesToTicks(Math.round(((ms * this._playbackSpeed) / 1000) * this._sampleRate)));
    }

    /** Sets (`endTick > 0`) or clears the playback range; setting one seeks to its start. */
    private _setPlaybackRange(startTick: number, endTick: number): void {
        const end = endTick > 0 ? endTick : 0;
        const start = end > 0 && startTick > 0 ? (startTick < end ? startTick : end) : 0;
        this._rangeStartTick = start;
        this._rangeEndTick = end;
        if (end > 0 && this._midiLoaded) {
            this._seek(start);
        }
        this._output.sendToMain({ cmd: 'alphasynth.playbackRangeChanged', startTick: start, endTick: end });
    }

    /**
     * The media changes its rate itself; the speed scales the reported times (`currentTime` and
     * `endTime` are song time divided by the speed), and the position is reported anew.
     */
    private _setPlaybackSpeed(speed: number): void {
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
        this._input.setPlaybackSpeed(clamped);
        if (this._input.rendersAhead) {
            this._sendPositionForSample(this._sequencer.currentSample, true);
        } else {
            this._emitPosition(this._positionSyncMs, true);
        }
    }

    /**
     * Ends or loops playback once `tick` reached the end of the song or the playback range:
     * `finished` is reported, then playback restarts at the range start (loop) or stops there;
     * either way the media is asked to seek there. Only a playing timeline finishes.
     */
    private _checkEnd(tick: number): void {
        if (!this._playing || this._input.rendersAhead) {
            return;
        }
        const endTick = this._rangeEndTick > 0 ? this._rangeEndTick : this._endTicks;
        if (tick < endTick) {
            return;
        }
        Logger.debug('PlaybackTimeline', `the media reached the end (tick ${tick}); loop=${this._loopEnabled}`);
        this._output.sendToMain({ cmd: 'alphasynth.finished' });
        if (this._loopEnabled) {
            const startTick = this._rangeEndTick > 0 ? this._rangeStartTick : 0;
            this._sequencer.seek(startTick);
            this._sendPosition(startTick, this._timeOfTick(startTick), true);
            this._moveInputTo(startTick);
        } else {
            this._resetToStopped();
        }
    }

    /** Moves the position to `tick` in the media's time and lets the clock input follow. */
    private _moveInputTo(tick: number): void {
        const syncTimeMs = this._syncTimeOfTick(tick);
        this._positionSyncMs = syncTimeMs;
        this._input.seek(tick, syncTimeMs);
    }

    /**
     * New sync points for an input that does not render ahead. A playing timeline following a media
     * keeps the media time and jumps to its tick on the new axis. Otherwise the tick stays and the
     * input is moved to its new media time; during a count-in the input starts there when it ends.
     */
    private _onSyncPointsChanged(): void {
        const sequencer = this._sequencer;
        if (sequencer.converter === null) {
            return;
        }
        if (this._playing && this._input instanceof MediaClockInput) {
            this.jumpTo(this._positionSyncMs);
            return;
        }
        const tick = sequencer.currentTick;
        const syncTimeMs = this._syncTimeOfTick(tick);
        this._positionSyncMs = syncTimeMs;
        if (this._inCountIn) {
            return;
        }
        this._emitPosition(syncTimeMs, true);
        this._input.seek(tick, syncTimeMs);
    }

    /** The media time of `tick`, through the sync points. */
    private _syncTimeOfTick(tick: number): number {
        const converter = this._sequencer.converter;
        const synthTimeMs = converter !== null ? (converter.ticksToSamples(tick) / this._sampleRate) * 1000 : 0;
        return this._sequencer.synthTimeToSyncTimeMs(synthTimeMs);
    }

    /**
     * Plays `sequencer` through to its sample `sample` if it lies ahead, reporting the events in
     * between that pass the filter.
     */
    private _advanceTo(sequencer: MidiSequencer, sample: number): void {
        const samples = sample - sequencer.currentSample;
        if (samples <= 0) {
            return;
        }
        if (!sequencer.isPlaying) {
            sequencer.play();
        }
        const firstEvent = sequencer.eventIndex;
        sequencer.advance(null, samples);
        this._reportPlayed(sequencer, firstEvent);
    }

    // ─── reports ─────────────────────────────────────────────────────

    private _setPlayedFilter(mask: Int32Array): void {
        let any = false;
        for (let i = 0; i < mask.length; i++) {
            if (mask[i] === 1) {
                any = true;
                break;
            }
        }
        this._playedFilter = any ? mask : null;
    }

    /** Reports the events `sequencer` passed from index `firstEvent` that pass the filter. */
    private _reportPlayed(sequencer: MidiSequencer, firstEvent: number): void {
        const mask = this._playedFilter;
        if (mask === null) {
            return;
        }
        const end = sequencer.eventIndex;
        const events: Array<MidiEvent> = [];
        for (let i = firstEvent; i < end; i++) {
            const ev = sequencer.eventAt(i);
            const code = MidiEventTypeCodes.fromTag(ev.type);
            if (code >= 0 && code < mask.length && mask[code] === 1) {
                events.push(ev);
            }
        }
        if (events.length > 0) {
            this._output.sendToMain({ cmd: 'alphasynth.midiEventsPlayed', events: events });
        }
    }

    /** Song time in reported milliseconds of `tick`. */
    private _timeOfTick(tick: number): number {
        const converter = this._sequencer.converter;
        const samples = converter !== null ? converter.ticksToSamples(tick) : 0;
        return ((samples / this._sampleRate) * 1000) / this._playbackSpeed;
    }

    /**
     * Reports the position of song sample `sample` as a renderer computes it: the tick through the
     * tempo map and the song time divided by the playback speed, both clamped to the song's end.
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
     * Reports the sequencer's tick with the song time of the media time `syncTimeMs`, divided by
     * the playback speed.
     */
    private _emitPosition(syncTimeMs: number, isSeek: boolean): void {
        const sequencer = this._sequencer;
        const synthTimeMs = sequencer.syncTimeToSynthTimeMs(syncTimeMs);
        const currentTick = sequencer.currentTick;
        const tick = Math.floor(currentTick < this._endTicks ? currentTick : this._endTicks);
        this._sendPosition(tick, synthTimeMs / this._playbackSpeed, isSeek);
    }

    /**
     * Sends a `positionUpdate` with the tempo fields of `tick`: `originalTempo` is the MIDI tempo,
     * `modifiedTempo` the tempo of the sync-point segment (the MIDI tempo without sync points)
     * times the playback speed.
     */
    private _sendPosition(tick: number, timeMs: number, isSeek: boolean): void {
        const converter = this._sequencer.converter;
        const originalTempo = converter !== null ? converter.tempoBpmAtTick(tick) : 0;
        let syncTempo = originalTempo;
        const syncPoints = this._sequencer.syncPoints;
        if (syncPoints.length > 0) {
            let index = 0;
            while (index + 1 < syncPoints.length && syncPoints[index + 1].synthTick <= tick) {
                index++;
            }
            syncTempo = syncPoints[index].syncBpm;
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
}
