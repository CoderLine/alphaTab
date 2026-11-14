import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { Sf2Reader } from '@coderline/alphasynth/core/soundfont/Sf2Reader';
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
 * timeline's input reads and a periodic tick it can request.
 *
 * @public
 */
export interface PlaybackTimelineOutput extends SynthWorkerOutput {
    /** The clock moments of media times and ticks are read from. */
    readonly clock: ISynthClock;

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
 * The song position of a player whose time is defined by a media (backing track or external
 * media), kept in the thread that receives the media times and speaking the worker protocol of
 * {@link SynthPlayer}, so the player and its host stay as they are.
 *
 * The timeline holds the song as a {@link MidiSequencer} without a synthesizer, the play state,
 * the position, loop and playback range, sync points, playback speed and the played-events
 * filter, and it alone reports `positionUpdate`, `midiEventsPlayed`, `stateChanged`, `finished`,
 * `playbackRangeChanged`, `midiLoaded` and `externalSeek`, and it publishes the media's line
 * ({@link PlaybackTimelineOutput.publishMediaLine}). It moves only through two operations,
 * playing through to a position ({@link playTo}) and jumping to one ({@link jumpTo}); when to call
 * them is decided by its {@link ITimelineClockInput}, a {@link MediaClockInput}. Loop, range end
 * and song end are checked on every move.
 *
 * Sound fonts are validated and kept as bytes, never decoded: `loadBank` answers `bankInfo` and
 * `bankLoaded` with an id of the timeline's own counter, or `soundFontLoadFailed`. Mixer,
 * one-shot and decode messages are ignored, as nothing is rendered; audio exports are answered
 * with `exporter.error`. Messages run to completion; the timeline schedules no work of its own.
 * Transpilable to C#/Kotlin.
 *
 * @public
 */
export class PlaybackTimeline {
    private _output!: PlaybackTimelineOutput;
    private _input!: ITimelineClockInput;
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

    /** The clock input moving this timeline. */
    public get clockInput(): ITimelineClockInput {
        return this._input;
    }

    /**
     * Connects the timeline to its host and reports `ready`.
     *
     * @param sampleRate The sample rate of the song's tick↔sample conversion.
     */
    public init(sampleRate: number, output: PlaybackTimelineOutput): void {
        this._sampleRate = sampleRate;
        this._output = output;
        this._input = new MediaClockInput(this, output);
        output.sendToMain({ cmd: 'alphasynth.ready' });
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
                // the mapping of the media time to the song changed: report the position anew
                this._emitPosition(this._positionSyncMs, true);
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
     * where it is.
     *
     * @param reportAlways Whether the position is reported also when it did not move.
     */
    public playTo(syncTimeMs: number, reportAlways: boolean): void {
        const sequencer = this._sequencer;
        if (sequencer.converter === null) {
            return;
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
                this._reportPlayed(firstEvent);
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

    /** Stops the clock input; no message is sent afterwards. */
    public destroy(): void {
        if (this._destroyed) {
            return;
        }
        this._playing = false;
        this._input?.destroy();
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

    /** Starts playing at the position; ignored without a song or while playing. No count-in. */
    private _play(): void {
        if (!this._midiLoaded || this._playing) {
            return;
        }
        this._playing = true;
        this._sequencer.play();
        this._output.sendToMain({ cmd: 'alphasynth.stateChanged', isPlaying: true, stopped: false });
        this._input.play();
    }

    private _pause(): void {
        this._playing = false;
        this._sequencer.pause();
        this._output.sendToMain({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: false });
        this._input.pause();
    }

    /**
     * Stops at the playback range start (tick 0 without a range): the position is reported as a
     * seek, then the stopped state, then the media is asked to seek there.
     */
    private _resetToStopped(): void {
        this._playing = false;
        this._input.pause();
        const sequencer = this._sequencer;
        sequencer.pause();
        const startTick = this._rangeEndTick > 0 ? this._rangeStartTick : 0;
        sequencer.seek(startTick);
        this._sendPosition(startTick, this._timeOfTick(startTick), true);
        this._output.sendToMain({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: true });
        this._moveInputTo(startTick);
    }

    /**
     * Seeks to `requestedTick`, kept inside the playback range; reported as a seek, then the media
     * is asked to follow. Playback continues from there.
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
        this._emitPosition(this._positionSyncMs, true);
    }

    /**
     * Ends or loops playback once `tick` reached the end of the song or the playback range:
     * `finished` is reported, then playback restarts at the range start (loop) or stops there;
     * either way the media is asked to seek there. Only a playing timeline finishes.
     */
    private _checkEnd(tick: number): void {
        if (!this._playing) {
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
        const converter = this._sequencer.converter;
        const synthTimeMs = converter !== null ? (converter.ticksToSamples(tick) / this._sampleRate) * 1000 : 0;
        const syncTimeMs = this._sequencer.synthTimeToSyncTimeMs(synthTimeMs);
        this._positionSyncMs = syncTimeMs;
        this._input.seek(syncTimeMs);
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

    /** Reports the events the sequencer passed from index `firstEvent` that pass the filter. */
    private _reportPlayed(firstEvent: number): void {
        const mask = this._playedFilter;
        if (mask === null) {
            return;
        }
        const sequencer = this._sequencer;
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
