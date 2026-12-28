import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import { Logger } from '@coderline/alphatab/Logger';
import type { LogLevel } from '@coderline/alphatab/LogLevel';
import type { MidiEventType } from '@coderline/alphatab/midi/MidiEvent';
import type { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiTickLookup } from '@coderline/alphatab/midi/MidiTickLookup';
import type { Score } from '@coderline/alphatab/model/Score';
import { BackingTrackSyncPoint, type IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IAudioExporterWorker } from '@coderline/alphatab/synth/IAudioExporter';
import type { ISynthOutput, ISynthOutputDevice } from '@coderline/alphatab/synth/ISynthOutput';
import type { MidiEventsPlayedEventArgs } from '@coderline/alphatab/synth/MidiEventsPlayedEventArgs';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import { PlaybackRangeChangedEventArgs } from '@coderline/alphatab/synth/PlaybackRangeChangedEventArgs';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import { PlayerStateChangedEventArgs } from '@coderline/alphatab/synth/PlayerStateChangedEventArgs';
import { PositionChangedEventArgs } from '@coderline/alphatab/synth/PositionChangedEventArgs';
import { SynthConstants } from '@coderline/alphatab/synth/SynthConstants';

/**
 * A {@link IAlphaSynth} implementation wrapping and underling other {@link IAlphaSynth}
 * allowing dynamic changing of the underlying instance without loosing aspects like the
 * main playback information and event listeners.
 *
 * @remarks
 * This wrapper is used when re-exposing the underlying player via {@link AlphaTabApiBase} to integrators.
 * Even with dynamic switching between synthesizer, backing tracks etc. aspects like volume, playbackspeed,
 * event listeners etc. should not be lost.
 *
 * @internal
 */
export class AlphaSynthWrapper implements IAlphaSynth {
    // relevant state information we want to remember when switching between player instances
    private _masterVolume: number = 1;
    private _metronomeVolume: number = 0;
    private _countInVolume: number = 0;
    private _playbackSpeed: number = 1;
    private _isLooping: boolean = false;
    private _midiEventsPlayedFilter: MidiEventType[] = [];
    private _isSynthesizerEnabled: boolean = false;
    private _synthesizerVolume: number = 1;
    private _isMediaEnabled: boolean = true;
    private _mediaVolume: number = 1;
    private readonly _channelVolumes: Map<number, number> = new Map<number, number>();
    private readonly _channelPrograms: Map<number, number> = new Map<number, number>();
    private readonly _channelBalances: Map<number, number> = new Map<number, number>();
    private readonly _channelMutes: Map<number, boolean> = new Map<number, boolean>();
    private readonly _channelSolos: Map<number, boolean> = new Map<number, boolean>();
    private readonly _channelTranspositionPitches: Map<number, number> = new Map<number, number>();

    private _instance?: IAlphaSynth;
    private _instanceEventUnregister?: (() => void)[];

    public midiTickShift = 0;

    /**
     * The song time in milliseconds of {@link midiTickShift} at 100 % playback speed.
     */
    public midiTimeShift = 0;

    public constructor() {
        this.ready = new EventEmitter(() => this.isReady);
        this.readyForPlayback = new EventEmitter(() => this.isReadyForPlayback);
        this.midiLoaded = new EventEmitterOfT<PositionChangedEventArgs>(() => {
            return this._instance?.loadedMidiInfo ?? null;
        });
        this.stateChanged = new EventEmitterOfT<PlayerStateChangedEventArgs>(() => {
            return new PlayerStateChangedEventArgs(this.state, false);
        });
        this.positionChanged = new EventEmitterOfT<PositionChangedEventArgs>(() => {
            return this.currentPosition;
        });
        this.playbackRangeChanged = new EventEmitterOfT<PlaybackRangeChangedEventArgs>(() => {
            const range = this.playbackRange;
            if (range) {
                return new PlaybackRangeChangedEventArgs(range);
            }
            return null;
        });
    }

    public get instance(): IAlphaSynth | undefined {
        return this._instance;
    }

    public set instance(value: IAlphaSynth | undefined) {
        this._instance = value;

        // unregister all events from previous instance
        const unregister = this._instanceEventUnregister;
        if (unregister) {
            for (const e of unregister) {
                e();
            }
        }

        if (value) {
            // regsiter to events of new player and forward them to existing listeners
            const newUnregister: (() => void)[] = [];
            newUnregister.push(value.readyForPlayback.on(() => (this.readyForPlayback as EventEmitter).trigger()));
            newUnregister.push(value.finished.on(() => (this.finished as EventEmitter).trigger()));
            newUnregister.push(value.soundFontLoaded.on(() => (this.soundFontLoaded as EventEmitter).trigger()));
            newUnregister.push(
                value.soundFontLoadFailed.on(e => (this.soundFontLoadFailed as EventEmitterOfT<Error>).trigger(e))
            );
            newUnregister.push(
                value.midiLoaded.on(e => {
                    (this.midiLoaded as EventEmitterOfT<PositionChangedEventArgs>).trigger(
                        this._shiftPositionChangedEventArgsToApi(e)!
                    );
                })
            );
            newUnregister.push(
                value.midiLoadFailed.on(e => (this.midiLoadFailed as EventEmitterOfT<Error>).trigger(e))
            );
            newUnregister.push(
                value.stateChanged.on(e =>
                    (this.stateChanged as EventEmitterOfT<PlayerStateChangedEventArgs>).trigger(e)
                )
            );
            newUnregister.push(
                value.positionChanged.on(e => {
                    (this.positionChanged as EventEmitterOfT<PositionChangedEventArgs>).trigger(
                        this._shiftPositionChangedEventArgsToApi(e)!
                    );
                })
            );
            newUnregister.push(
                value.midiEventsPlayed.on(e =>
                    (this.midiEventsPlayed as EventEmitterOfT<MidiEventsPlayedEventArgs>).trigger(e)
                )
            );
            newUnregister.push(
                value.playbackRangeChanged.on(e =>
                    (this.playbackRangeChanged as EventEmitterOfT<PlaybackRangeChangedEventArgs>).trigger(
                        this._shiftPlaybackRangeChangedEventArgsToApi(e)
                    )
                )
            );

            this._instanceEventUnregister = newUnregister;

            // players may fire ready on registration when already ready
            let readyForwarded = false;
            newUnregister.push(
                value.ready.on(() => {
                    readyForwarded = true;
                    this._onInstanceReady(value);
                })
            );
            if (!readyForwarded && value.isReady) {
                this._onInstanceReady(value);
            }

            value.synthesizerVolume = this._synthesizerVolume;
            value.mediaVolume = this._mediaVolume;
            value.isMediaEnabled = this._isMediaEnabled;
            value.isSynthesizerEnabled = this._isSynthesizerEnabled;
        } else {
            this._instanceEventUnregister = undefined;
        }
    }

    private _onInstanceReady(value: IAlphaSynth) {
        value.masterVolume = this._masterVolume;
        value.metronomeVolume = this._metronomeVolume;
        value.countInVolume = this._countInVolume;
        value.playbackSpeed = this._playbackSpeed;
        value.isLooping = this._isLooping;
        value.midiEventsPlayedFilter = this._midiEventsPlayedFilter;
        for (const [channel, volume] of this._channelVolumes) {
            value.setChannelVolume(channel, volume);
        }
        for (const [channel, program] of this._channelPrograms) {
            value.setChannelProgram(channel, program);
        }
        for (const [channel, balance] of this._channelBalances) {
            value.setChannelBalance(channel, balance);
        }
        for (const [channel, mute] of this._channelMutes) {
            value.setChannelMute(channel, mute);
        }
        for (const [channel, solo] of this._channelSolos) {
            value.setChannelSolo(channel, solo);
        }
        for (const [channel, semitones] of this._channelTranspositionPitches) {
            value.setChannelTranspositionPitch(channel, semitones);
        }
        (this.ready as EventEmitter).trigger();
    }

    public get output(): ISynthOutput {
        return this._instance!.output;
    }

    public get isReady(): boolean {
        return this._instance ? this._instance!.isReady : false;
    }

    public get isReadyForPlayback(): boolean {
        return this._instance ? this._instance!.isReadyForPlayback : false;
    }

    public get state(): PlayerState {
        return this._instance ? this._instance!.state : PlayerState.Paused;
    }

    public get logLevel(): LogLevel {
        return Logger.logLevel;
    }

    public set logLevel(value: LogLevel) {
        Logger.logLevel = value;
        if (this._instance) {
            this._instance!.logLevel = value;
        }
    }

    public get masterVolume(): number {
        return this._masterVolume;
    }

    public set masterVolume(value: number) {
        value = Math.max(value, SynthConstants.MinVolume);
        this._masterVolume = value;
        if (this._instance) {
            this._instance!.masterVolume = value;
        }
    }

    public get metronomeVolume(): number {
        return this._metronomeVolume;
    }

    public set metronomeVolume(value: number) {
        value = Math.max(value, SynthConstants.MinVolume);
        this._metronomeVolume = value;
        if (this._instance) {
            this._instance!.metronomeVolume = value;
        }
    }

    public get playbackSpeed(): number {
        return this._playbackSpeed;
    }

    public set playbackSpeed(value: number) {
        this._playbackSpeed = value;
        if (this._instance) {
            this._instance!.playbackSpeed = value;
        }
    }

    public get loadedMidiInfo(): PositionChangedEventArgs | undefined {
        return this._instance ? this._shiftPositionChangedEventArgsToApi(this._instance.loadedMidiInfo) : undefined;
    }
    public get currentPosition(): PositionChangedEventArgs {
        return this._instance
            ? this._shiftPositionChangedEventArgsToApi(this._instance.currentPosition)!
            : new PositionChangedEventArgs(0, 0, 0, 0, false, 120, 120);
    }

    public get tickPosition(): number {
        return this._instance ? this._shiftTickToApi(this._instance.tickPosition) : 0;
    }

    public set tickPosition(value: number) {
        if (this._instance) {
            this._instance.tickPosition = this._shiftTickToPlayer(value);
        }
    }

    public get timePosition(): number {
        return this._instance ? this._shiftTimeToApi(this._instance!.timePosition) : 0;
    }

    public set timePosition(value: number) {
        if (this._instance) {
            this._instance.timePosition = this._shiftTimeToPlayer(value);
        }
    }

    public get playbackRange(): PlaybackRange | null {
        return this._instance ? this._shiftPlaybackRangeToApi(this._instance.playbackRange) : null;
    }

    public set playbackRange(value: PlaybackRange | null) {
        if (this._instance) {
            this._instance!.playbackRange = this._shiftPlaybackRangeToPlayer(value);
        }
    }

    public get isLooping(): boolean {
        return this._isLooping;
    }

    public set isLooping(value: boolean) {
        this._isLooping = value;
        if (this._instance) {
            this._instance!.isLooping = value;
        }
    }

    /**
     * Kept across instances: applied to each instance when it is set.
     */
    public get isSynthesizerEnabled(): boolean {
        return this._isSynthesizerEnabled;
    }

    public set isSynthesizerEnabled(value: boolean) {
        this._isSynthesizerEnabled = value;
        if (this._instance) {
            this._instance.isSynthesizerEnabled = value;
        }
    }

    /**
     * Kept across instances: applied to each instance when it is set.
     */
    public get synthesizerVolume(): number {
        return this._synthesizerVolume;
    }

    public set synthesizerVolume(value: number) {
        this._synthesizerVolume = value;
        if (this._instance) {
            this._instance.synthesizerVolume = value;
        }
    }

    /**
     * Kept across instances: applied to each instance when it is set.
     */
    public get isMediaEnabled(): boolean {
        return this._isMediaEnabled;
    }

    public set isMediaEnabled(value: boolean) {
        this._isMediaEnabled = value;
        if (this._instance) {
            this._instance.isMediaEnabled = value;
        }
    }

    /**
     * Kept across instances: applied to each instance when it is set.
     */
    public get mediaVolume(): number {
        return this._mediaVolume;
    }

    public set mediaVolume(value: number) {
        this._mediaVolume = value;
        if (this._instance) {
            this._instance.mediaVolume = value;
        }
    }

    /** Empty without an instance. */
    public async enumerateOutputDevices(): Promise<ISynthOutputDevice[]> {
        if (this._instance) {
            return await this._instance.enumerateOutputDevices();
        }
        const none: ISynthOutputDevice[] = [];
        return none;
    }

    /** No effect without an instance. */
    public async setOutputDevice(device: ISynthOutputDevice | null): Promise<void> {
        if (this._instance) {
            await this._instance.setOutputDevice(device);
        }
    }

    /** `null` without an instance. */
    public async getOutputDevice(): Promise<ISynthOutputDevice | null> {
        if (this._instance) {
            return await this._instance.getOutputDevice();
        }
        return null;
    }

    /**
     * The exporter of the instance.
     * @throws AlphaTabError without an instance.
     */
    public createAudioExporter(): IAudioExporterWorker {
        if (!this._instance) {
            throw new AlphaTabError(AlphaTabErrorType.General, 'No player is active');
        }
        return this._instance.createAudioExporter();
    }

    public get countInVolume(): number {
        return this._countInVolume;
    }

    public set countInVolume(value: number) {
        this._countInVolume = value;
        if (this._instance) {
            this._instance.countInVolume = value;
        }
    }

    public get midiEventsPlayedFilter(): MidiEventType[] {
        return this._midiEventsPlayedFilter;
    }

    public set midiEventsPlayedFilter(value: MidiEventType[]) {
        this._midiEventsPlayedFilter = value;
        if (this._instance) {
            this._instance.midiEventsPlayedFilter = value;
        }
    }

    public destroy(): void {
        if (this._instance) {
            this._instance!.destroy();
            this.instance = undefined;
        }
    }

    public play(): boolean {
        return this._instance ? this._instance!.play() : false;
    }

    public pause(): void {
        if (this._instance) {
            this._instance!.pause();
        }
    }

    public playPause(): void {
        if (this._instance) {
            this._instance!.playPause();
        }
    }

    public stop(): void {
        if (this._instance) {
            this._instance!.stop();
        }
    }

    public playOneTimeMidiFile(midi: MidiFile): void {
        if (this._instance) {
            this._instance!.playOneTimeMidiFile(midi);
        }
    }

    public releaseOneTimeSynthesizer(): void {
        if (this._instance) {
            this._instance.releaseOneTimeSynthesizer();
        }
    }

    public loadSoundFont(data: Uint8Array, append: boolean): void {
        if (this._instance) {
            this._instance!.loadSoundFont(data, append);
        }
    }

    public resetSoundFonts(): void {
        if (this._instance) {
            this._instance!.resetSoundFonts();
        }
    }

    public loadMidiFile(midi: MidiFile): void {
        if (this._instance) {
            this._instance!.loadMidiFile(midi);
        }
    }

    public loadBackingTrack(score: Score): void {
        if (this._instance) {
            this._instance!.loadBackingTrack(score);
        }
    }

    public updateSyncPoints(syncPoints: BackingTrackSyncPoint[]): void {
        if (this._instance) {
            this._instance!.updateSyncPoints(
                AlphaSynthWrapper.shiftSyncPointsToPlayer(syncPoints, this.midiTickShift, this.midiTimeShift)
            );
        }
    }

    public applyTranspositionPitches(transpositionPitches: Map<number, number>): void {
        if (this._instance) {
            this._instance!.applyTranspositionPitches(transpositionPitches);
        }
    }

    /** Kept across instances: applied to each instance when it is ready. */
    public setChannelTranspositionPitch(channel: number, semitones: number): void {
        this._channelTranspositionPitches.set(channel, semitones);
        if (this._instance) {
            this._instance!.setChannelTranspositionPitch(channel, semitones);
        }
    }

    /** Kept across instances: applied to each instance when it is ready. */
    public setChannelMute(channel: number, mute: boolean): void {
        this._channelMutes.set(channel, mute);
        if (this._instance) {
            this._instance!.setChannelMute(channel, mute);
        }
    }

    public resetChannelStates(): void {
        this._channelPrograms.clear();
        this._channelBalances.clear();
        this._channelMutes.clear();
        this._channelSolos.clear();
        this._channelTranspositionPitches.clear();
        if (this._instance) {
            this._instance!.resetChannelStates();
        }
    }

    /** Kept across instances: applied to each instance when it is ready. */
    public setChannelSolo(channel: number, solo: boolean): void {
        this._channelSolos.set(channel, solo);
        if (this._instance) {
            this._instance!.setChannelSolo(channel, solo);
        }
    }

    /** Kept across instances: applied to each instance when it is ready. */
    public setChannelVolume(channel: number, volume: number): void {
        this._channelVolumes.set(channel, volume);
        if (this._instance) {
            this._instance!.setChannelVolume(channel, volume);
        }
    }

    /** Kept across instances: applied to each instance when it is ready. */
    public setChannelProgram(channel: number, program: number | null): void {
        if (program == null) {
            this._channelPrograms.delete(channel);
        } else {
            this._channelPrograms.set(channel, program);
        }
        if (this._instance) {
            this._instance!.setChannelProgram(channel, program);
        }
    }

    /** Kept across instances: applied to each instance when it is ready. */
    public setChannelBalance(channel: number, balance: number | null): void {
        if (balance == null) {
            this._channelBalances.delete(channel);
        } else {
            this._channelBalances.set(channel, balance);
        }
        if (this._instance) {
            this._instance!.setChannelBalance(channel, balance);
        }
    }

    public readonly ready: IEventEmitter;
    public readonly readyForPlayback: IEventEmitter;
    public readonly finished: IEventEmitter = new EventEmitter();
    public readonly soundFontLoaded: IEventEmitter = new EventEmitter();
    public readonly soundFontLoadFailed: IEventEmitterOfT<Error> = new EventEmitterOfT<Error>();
    public readonly midiLoaded: IEventEmitterOfT<PositionChangedEventArgs>;
    public readonly midiLoadFailed: IEventEmitterOfT<Error> = new EventEmitterOfT<Error>();
    public readonly stateChanged: IEventEmitterOfT<PlayerStateChangedEventArgs>;
    public readonly positionChanged: IEventEmitterOfT<PositionChangedEventArgs>;
    public readonly midiEventsPlayed: IEventEmitterOfT<MidiEventsPlayedEventArgs> =
        new EventEmitterOfT<MidiEventsPlayedEventArgs>();
    public readonly playbackRangeChanged: IEventEmitterOfT<PlaybackRangeChangedEventArgs>;

    private _shiftPlaybackRangeChangedEventArgsToApi(e: PlaybackRangeChangedEventArgs): PlaybackRangeChangedEventArgs {
        if (e.playbackRange == null) {
            return e;
        }

        const tickShift = this.midiTickShift;
        if (tickShift > 0) {
            return new PlaybackRangeChangedEventArgs(this._shiftPlaybackRangeToApi(e.playbackRange));
        } else {
            return e;
        }
    }

    private _shiftPlaybackRangeToApi(e: PlaybackRange | null): PlaybackRange | null {
        if (e == null) {
            return e;
        }

        const tickShift = this.midiTickShift;
        if (tickShift > 0) {
            const range = new PlaybackRange();
            range.startTick = e.startTick - tickShift;
            range.endTick = e.endTick - tickShift;
            return range;
        } else {
            return e;
        }
    }

    private _shiftPlaybackRangeToPlayer(e: PlaybackRange | null): PlaybackRange | null {
        return AlphaSynthWrapper.shiftPlaybackRangeToPlayer(e, this.midiTickShift);
    }

    /**
     * Moves a playback range from the score's ticks to the ones of a MIDI file shifted for a lead-in.
     * @param e The playback range in the score's ticks, left unchanged.
     * @param tickShift The tick shift of the MIDI file.
     * @returns The playback range in the ticks of the MIDI file.
     */
    public static shiftPlaybackRangeToPlayer(e: PlaybackRange | null, tickShift: number): PlaybackRange | null {
        if (e == null) {
            return e;
        }

        if (tickShift > 0) {
            const range = new PlaybackRange();
            range.startTick = e.startTick + tickShift;
            range.endTick = e.endTick + tickShift;
            return range;
        } else {
            return e;
        }
    }

    private _shiftPositionChangedEventArgsToApi(
        e: PositionChangedEventArgs | undefined
    ): PositionChangedEventArgs | undefined {
        if (!e) {
            return e;
        }

        const tickShift = this.midiTickShift;
        return tickShift > 0
            ? new PositionChangedEventArgs(
                  this._shiftTimeToApi(e.currentTime),
                  this._shiftTimeToApi(e.endTime),
                  e.currentTick - tickShift,
                  e.endTick - tickShift,
                  e.isSeek,
                  e.originalTempo,
                  e.modifiedTempo
              )
            : e;
    }

    private _shiftTickToApi(tickPosition: number): number {
        return tickPosition - this.midiTickShift;
    }

    private _shiftTickToPlayer(tickPosition: number): number {
        return tickPosition + this.midiTickShift;
    }

    /**
     * Moves sync points from the score's time axes to the ones of a MIDI file shifted for a lead-in.
     * @remarks
     * Where the lead-in does not start at media time 0 (see {@link MidiTickLookup.leadInSyncTime}), a sync point at
     * the start of the MIDI file places it.
     * @param syncPoints The sync points of the score, left unchanged.
     * @param tickShift The tick shift of the MIDI file.
     * @param timeShift The song time in milliseconds of the tick shift.
     * @returns The sync points on the time axes of the MIDI file.
     */
    public static shiftSyncPointsToPlayer(
        syncPoints: BackingTrackSyncPoint[],
        tickShift: number,
        timeShift: number
    ): BackingTrackSyncPoint[] {
        if (tickShift <= 0) {
            return syncPoints;
        }

        const shifted: BackingTrackSyncPoint[] = [];
        const leadInSyncTime = MidiTickLookup.leadInSyncTime(syncPoints, timeShift);
        if (leadInSyncTime > 0) {
            const first = syncPoints[0];
            const start = new BackingTrackSyncPoint();
            start.masterBarIndex = first.masterBarIndex;
            start.masterBarOccurence = first.masterBarOccurence;
            start.synthBpm = first.synthBpm;
            start.syncTime = leadInSyncTime;
            start.updateSyncBpm(first.synthTime + timeShift, first.syncTime);
            shifted.push(start);
        }
        for (const p of syncPoints) {
            const point = new BackingTrackSyncPoint();
            point.masterBarIndex = p.masterBarIndex;
            point.masterBarOccurence = p.masterBarOccurence;
            point.synthBpm = p.synthBpm;
            point.synthTime = p.synthTime + timeShift;
            point.synthTick = p.synthTick + tickShift;
            point.syncTime = p.syncTime;
            point.syncBpm = p.syncBpm;
            shifted.push(point);
        }
        return shifted;
    }

    private _shiftTimeToApi(timePosition: number): number {
        return timePosition - this.midiTimeShift / this._playbackSpeed;
    }

    private _shiftTimeToPlayer(timePosition: number): number {
        return timePosition + this.midiTimeShift / this._playbackSpeed;
    }
}
