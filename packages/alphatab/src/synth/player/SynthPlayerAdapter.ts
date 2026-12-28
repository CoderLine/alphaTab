import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { ChannelTransposition } from '@coderline/alphasynth/player/ChannelTransposition';
import type { ISynthRendererOutput } from '@coderline/alphasynth/player/ISynthRendererOutput';
import { type ILogger as ISynthLogger, Logger as SynthLogger } from '@coderline/alphasynth/player/Logger';
import type { LogLevel as SynthLogLevel } from '@coderline/alphasynth/player/LogLevel';
import { MidiEventTypeCodes } from '@coderline/alphasynth/player/MidiEventTypeCode';
import type { OneShotOptions } from '@coderline/alphasynth/player/OneShotOptions';
import { PlayerState as SynthPlayerState } from '@coderline/alphasynth/player/PlayerState';
import type { SynthOutputDevice } from '@coderline/alphasynth/player/SynthOutputDevice';
import {
    type PlaybackPosition,
    type PlaybackRange as SynthPlaybackRange,
    SynthPlayer
} from '@coderline/alphasynth/player/SynthPlayer';
import { ThreadLock } from '@coderline/alphasynth/player/ThreadLock';
import { TimelinePlayerOutput } from '@coderline/alphasynth/player/TimelinePlayerOutput';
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
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import type { Score } from '@coderline/alphatab/model/Score';
import { ExternalMediaSynthOutput } from '@coderline/alphatab/synth/ExternalMediaSynthOutput';
import type { BackingTrackSyncPoint, IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IAudioExporterWorker } from '@coderline/alphatab/synth/IAudioExporter';
import type { IBackingTrackSynthOutput } from '@coderline/alphatab/synth/IBackingTrackSynthOutput';
import type { ISynthOutput, ISynthOutputDevice } from '@coderline/alphatab/synth/ISynthOutput';
import { MidiEventsPlayedEventArgs } from '@coderline/alphatab/synth/MidiEventsPlayedEventArgs';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import { PlaybackRangeChangedEventArgs } from '@coderline/alphatab/synth/PlaybackRangeChangedEventArgs';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import { PlayerStateChangedEventArgs } from '@coderline/alphatab/synth/PlayerStateChangedEventArgs';
import { PositionChangedEventArgs } from '@coderline/alphatab/synth/PositionChangedEventArgs';
import { SynthMidiConverter } from '@coderline/alphatab/synth/player/SynthMidiConverter';
import { SynthPlayerAudioExporter } from '@coderline/alphatab/synth/player/SynthPlayerAudioExporter';
import type { ISynthPlayerOutputFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import { SynthConstants } from '@coderline/alphatab/synth/SynthConstants';

/**
 * The synthesis output of a platform: the transport to the synthesis worker, the
 * device selection (empty where the platform has none) and the release of the
 * synthesis thread and audio device, as alphasynth's {@link ISynthRendererOutput}.
 * Implemented per platform (web: alphasynth's `WebAudioOutput`; .NET and Android:
 * the managed and Java thread hosts).
 * @internal
 */
export interface ISynthPlayerOutput extends ISynthRendererOutput {}

/**
 * Forwards the alphasynth log of the main thread to alphaTab's {@link Logger}.
 * @internal
 */
export class SynthLoggerBridge implements ISynthLogger {
    public debug(category: string, msg: string): void {
        Logger.debug(category, msg);
    }
    public info(category: string, msg: string): void {
        Logger.info(category, msg);
    }
    public warning(category: string, msg: string): void {
        Logger.warning(category, msg);
    }
    public error(category: string, msg: string): void {
        Logger.error(category, msg);
    }
}

/**
 * An alphasynth output device as alphaTab {@link ISynthOutputDevice}.
 * @internal
 */
export class SynthPlayerOutputDevice implements ISynthOutputDevice {
    public readonly deviceId: string;
    public readonly label: string;
    public readonly isDefault: boolean;

    public constructor(device: SynthOutputDevice) {
        this.deviceId = device.deviceId;
        this.label = device.label;
        this.isDefault = device.isDefault;
    }
}

/**
 * alphaTab's {@link ISynthOutput} for synthesized alphasynth playback: activation, the
 * device selection and {@link samplesPlayed} are meaningful, the sample transport is
 * internal to alphasynth.
 * @internal
 */
export class SynthPlayerOutputView implements ISynthOutput {
    public readonly ready: IEventEmitter = new EventEmitter(() => true);
    public readonly samplesPlayed: IEventEmitterOfT<number> = new EventEmitterOfT<number>();
    public readonly sampleRequest: IEventEmitter = new EventEmitter();

    private readonly _output: ISynthRendererOutput;

    public constructor(output: ISynthRendererOutput) {
        this._output = output;
        if (output instanceof TimelinePlayerOutput) {
            output.onFramesPlayed = (frames: number) => {
                (this.samplesPlayed as EventEmitterOfT<number>).trigger(frames);
            };
        }
    }

    public get sampleRate(): number {
        return this._output.sampleRate;
    }

    public open(_bufferTimeInMilliseconds: number): void {}
    public play(): void {}
    public pause(): void {}
    public addSamples(_samples: Float32Array): void {}
    public resetSamples(): void {}

    public destroy(): void {
        this._output.destroy();
    }

    public activate(): void {
        this._output.activate();
    }

    public async enumerateOutputDevices(): Promise<ISynthOutputDevice[]> {
        const devices = await this._output.enumerateOutputDevices();
        const result: ISynthOutputDevice[] = [];
        for (const d of devices) {
            result.push(new SynthPlayerOutputDevice(d));
        }
        return result;
    }

    public async setOutputDevice(device: ISynthOutputDevice | null): Promise<void> {
        await this._output.setOutputDevice(
            device ? { deviceId: device.deviceId, label: device.label, isDefault: device.isDefault } : null
        );
    }

    public async getOutputDevice(): Promise<ISynthOutputDevice | null> {
        const device = await this._output.getOutputDevice();
        return device ? new SynthPlayerOutputDevice(device) : null;
    }
}

/**
 * An {@link IAlphaSynth} on top of alphasynth's {@link SynthPlayer}.
 *
 * The player's output is a `TimelinePlayerOutput`, which hosts the player's timeline in
 * the calling thread. In synthesized playback its renderer, an {@link ISynthPlayerOutput}
 * (on the web a `WebAudioOutput`), plays the song and the frames it played move the
 * timeline; until it holds a sound font, the platform clock moves the timeline and the
 * playback is silent. With a backing-track output (audio element or external media handler) the
 * media time drives the timeline, whose seeks, loops and stops move the media, and the
 * renderer plays one-shots and, while the synthesizer is enabled, the song with the media. The
 * adapter holds the switches of the player ({@link isSynthesizerEnabled}, {@link isMediaEnabled})
 * and gives them to the host; it pauses a detached media and starts an attached one itself. Master
 * volume (times {@link synthesizerVolume} or {@link mediaVolume}) and playback speed apply to the
 * player and the attached media.
 *
 * One-time MIDI ({@link playOneTimeMidiFile}) plays as a one-shot on top of the
 * song, with the master volume, playback speed, channel volumes and transpositions
 * mirrored here, on the player's synthesis thread; {@link releaseOneTimeSynthesizer}
 * releases what it keeps between calls.
 *
 * Audio exports ({@link createAudioExporter}) render on the player's synthesis thread without a
 * media, otherwise on a silent output of the player's output factory with the sound fonts the
 * player keeps.
 *
 * State, position and loaded-song info are read from the player's mirrors; the
 * adapter maps them to alphaTab's types and semantics: the end of the count-in
 * re-emits `stateChanged(Playing)`, played events are mapped back to alphaTab
 * event classes.
 * @internal
 */
export class SynthPlayerAdapter implements IAlphaSynth {
    /** alphasynth master volume value for a gain of 1.0 (SysEx 14 bit convention). */
    public static readonly MasterVolumeUnity: number = 16383;

    /**
     * The bank select mode of every alphasynth player and export: track banks are
     * 14-bit (`MidiFileGenerator` writes CC 0 = bank >> 7 and CC 32 = bank & 0x7F).
     */
    public static readonly BankSelect: BankSelectMode = BankSelectMode.Mma;

    /**
     * The GS reverb type of every alphasynth player and export: Hall 2, which a GS reset
     * selects. alphaTab's MIDI carries no reset or effect type message.
     */
    public static readonly ReverbType: number = 4;

    /** The GS chorus type of every alphasynth player and export: Chorus 1, see {@link ReverbType}. */
    public static readonly ChorusType: number = 0;

    /**
     * How far, in milliseconds of playback, the song end may lie behind the end of a backing
     * track for the end of the media to end the song (see {@link onExternalMediaEnded}).
     */
    public static readonly MediaEndToleranceMs: number = 50;

    private readonly _player: SynthPlayer;
    private readonly _synthOutput: ISynthRendererOutput;
    private readonly _output: ISynthOutput;
    private readonly _backingTrackOutput: IBackingTrackSynthOutput | null;

    private readonly _outputs: ISynthPlayerOutputFactory | null;
    private _midi: SynthMidiConverter | null = null;
    private _bankIds: number[] = [];
    private _destroyed = false;
    private _readyForPlaybackEmitted = false;
    private _backingTrackDuration = -1;
    private _finishes = 0;
    /** {@link _finishes} before the last media time was handled. */
    private _finishesBeforeMediaTime = 0;

    private _masterVolume = 1;
    private _synthesizerVolume = 1;
    private _mediaVolume = 1;
    private _isMediaEnabled = true;
    private _isMediaFailed = false;
    private _isSynthesizerEnabled = false;
    private _soundFontRequestClaimed = false;
    private _metronomeVolume = 0;
    private _countInVolume = 0;
    private _playbackSpeed = 1;
    private _midiEventsPlayedFilter: MidiEventType[] = [];
    private readonly _channelVolumes: Map<number, number> = new Map<number, number>();
    /** The live programs and pans as {@link SynthPlayer.setProgram} and {@link SynthPlayer.setPan} take them. */
    private readonly _channelPrograms: Map<number, number> = new Map<number, number>();
    private readonly _channelPans: Map<number, number> = new Map<number, number>();
    private readonly _transposition: ChannelTransposition = new ChannelTransposition();

    private _loadedMidiInfoSource: PlaybackPosition | null = null;
    private _loadedMidiInfo?: PositionChangedEventArgs;
    private _currentPositionSource: PlaybackPosition | null = null;
    private _currentPosition = new PositionChangedEventArgs(0, 0, 0, 0, false, 120, 120);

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

    /**
     * Fired when the synthesizer of a player with a media was enabled while the player holds no
     * sound font; the facades answer with their default sound font when
     * {@link claimSoundFontRequest} allows it.
     * @internal
     */
    public readonly soundFontRequested: IEventEmitter = new EventEmitter();

    /**
     * @param synthOutput The transport to the alphasynth synthesis worker. The
     * player connects at once; outputs still starting keep the messages.
     * @param backingTrackOutput Selects external-clock playback following this
     * media output instead of synthesized audio.
     * @param bufferTimeInMilliseconds Passed to `backingTrackOutput.open`.
     * @param replayState Whether a new subscriber of {@link stateChanged},
     * {@link positionChanged} and {@link playbackRangeChanged} is called at once with
     * the current state (not a seek), position and playback range (only when a range
     * is set).
     * @param outputs Creates the {@link output} of a player without media, and the silent output an
     * audio export of a player with a media renders on; required with `backingTrackOutput`.
     */
    public constructor(
        synthOutput: ISynthRendererOutput,
        backingTrackOutput: IBackingTrackSynthOutput | null,
        bufferTimeInMilliseconds: number,
        replayState: boolean = false,
        outputs: ISynthPlayerOutputFactory | null = null
    ) {
        if (!SynthLogger.log) {
            SynthLogger.log = new SynthLoggerBridge();
        }
        this.ready = new EventEmitter(() => this.isReady);
        this.readyForPlayback = new EventEmitter(() => this.isReadyForPlayback);
        this.midiLoaded = new EventEmitterOfT<PositionChangedEventArgs>(() => this.loadedMidiInfo ?? null);
        if (replayState) {
            this.stateChanged = new EventEmitterOfT<PlayerStateChangedEventArgs>(
                () => new PlayerStateChangedEventArgs(this.state, false)
            );
            this.positionChanged = new EventEmitterOfT<PositionChangedEventArgs>(() => this.currentPosition);
            this.playbackRangeChanged = new EventEmitterOfT<PlaybackRangeChangedEventArgs>(() => {
                const range = this.playbackRange;
                return range ? new PlaybackRangeChangedEventArgs(range) : null;
            });
        } else {
            this.stateChanged = new EventEmitterOfT<PlayerStateChangedEventArgs>();
            this.positionChanged = new EventEmitterOfT<PositionChangedEventArgs>();
            this.playbackRangeChanged = new EventEmitterOfT<PlaybackRangeChangedEventArgs>();
        }
        this._synthOutput = synthOutput;
        this._backingTrackOutput = backingTrackOutput;
        this._outputs = outputs;
        if (backingTrackOutput) {
            this._output = backingTrackOutput;
        } else if (outputs && synthOutput instanceof TimelinePlayerOutput) {
            this._output = outputs.createOutputView(synthOutput);
        } else {
            this._output = new SynthPlayerOutputView(synthOutput);
        }
        this._player = new SynthPlayer();
        this._player.setBankSelectMode(SynthPlayerAdapter.BankSelect);
        this._player.setReverbType(SynthPlayerAdapter.ReverbType);
        this._player.setChorusType(SynthPlayerAdapter.ChorusType);
        this._wirePlayerEvents();
        if (backingTrackOutput) {
            this._wireBackingTrackOutput(backingTrackOutput);
            backingTrackOutput.open(bufferTimeInMilliseconds);
        }
        this.logLevel = Logger.logLevel;
        this._isSynthesizerEnabled = synthOutput instanceof TimelinePlayerOutput && synthOutput.rendersSong;
        this._player.connect(synthOutput);
        if (backingTrackOutput instanceof ExternalMediaSynthOutput) {
            const media = backingTrackOutput;
            this._setMediaPresent(media.handler !== undefined);
            media.handlerChanged.on(() => {
                this._setMediaPresent(media.handler !== undefined);
                if (
                    media.handler !== undefined &&
                    this._isMediaEnabled &&
                    this._player.state === SynthPlayerState.Playing
                ) {
                    media.play();
                }
            });
        }
    }

    /**
     * Tells the host whether the media can deliver time; without one an enabled synthesizer plays
     * on its own transport along the sync points.
     */
    private _setMediaPresent(present: boolean): void {
        const output = this._synthOutput;
        if (output instanceof TimelinePlayerOutput) {
            output.setMediaPresent(present);
        }
    }

    /**
     * Whether the synthesizer plays the song (`api.isSynthesizerEnabled`). Disabled, no
     * synthesizer exists for the song; one-shots still create one on demand. Changing it keeps
     * position and play state.
     */
    public get isSynthesizerEnabled(): boolean {
        return this._isSynthesizerEnabled;
    }

    public set isSynthesizerEnabled(value: boolean) {
        const output = this._synthOutput;
        if (value === this._isSynthesizerEnabled || !(output instanceof TimelinePlayerOutput)) {
            return;
        }
        this._isSynthesizerEnabled = value;
        output.setSynthesizerEnabled(value);
        if (!value) {
            this._player.destroyAudioExporters();
        }
        if (!value && this._isMediaFailed) {
            this.onMediaFailed();
        }
        if (value && this._backingTrackOutput !== null && this._player.numberOfSoundFontsLoaded === 0) {
            (this.soundFontRequested as EventEmitter).trigger();
        }
    }

    /**
     * Whether the backing track or external media takes part (`api.isMediaEnabled`). A detached
     * media is paused and gets no seeks, rates or play commands; its times are ignored. Attaching
     * sends it to the media time of the current position and plays it when the player plays.
     * Without a media it has no effect.
     */
    public get isMediaEnabled(): boolean {
        return this._isMediaEnabled;
    }

    public set isMediaEnabled(value: boolean) {
        const output = this._backingTrackOutput;
        if (value === this._isMediaEnabled) {
            return;
        }
        this._isMediaEnabled = value;
        const host = this._synthOutput;
        if (output === null || !(host instanceof TimelinePlayerOutput)) {
            return;
        }
        if (!value) {
            output.pause();
            host.setMediaAttached(false);
            return;
        }
        output.playbackRate = this._playbackSpeed;
        output.masterVolume = this._masterVolume * this._mediaVolume;
        // the host sends the media to the current position before it returns
        host.setMediaAttached(true);
        if (this._player.state === SynthPlayerState.Playing) {
            output.play();
        }
    }

    /**
     * The volume of everything the synthesizer plays, multiplied with {@link masterVolume}.
     */
    public get synthesizerVolume(): number {
        return this._synthesizerVolume;
    }

    public set synthesizerVolume(value: number) {
        this._synthesizerVolume = Math.max(value, SynthConstants.MinVolume);
        this._applyVolumes();
    }

    /**
     * The volume of the backing track or external media, multiplied with {@link masterVolume}.
     */
    public get mediaVolume(): number {
        return this._mediaVolume;
    }

    public set mediaVolume(value: number) {
        this._mediaVolume = Math.max(value, SynthConstants.MinVolume);
        this._applyVolumes();
    }

    private _applyVolumes(): void {
        this._player.setMasterVolume(
            this._masterVolume * this._synthesizerVolume * SynthPlayerAdapter.MasterVolumeUnity
        );
        if (this._backingTrackOutput) {
            this._backingTrackOutput.masterVolume = this._masterVolume * this._mediaVolume;
        }
    }

    /**
     * Whether the facade is to load its default sound font now: true once per period without a
     * sound font, while the synthesizer of a player with a media is enabled.
     * @internal
     */
    public claimSoundFontRequest(): boolean {
        if (
            this._destroyed ||
            !this._isSynthesizerEnabled ||
            this._backingTrackOutput === null ||
            this._soundFontRequestClaimed ||
            this._player.numberOfSoundFontsLoaded > 0
        ) {
            return false;
        }
        this._soundFontRequestClaimed = true;
        return true;
    }

    /**
     * The alphasynth player behind this adapter (audio export, diagnostics).
     */
    public get player(): SynthPlayer {
        return this._player;
    }

    /**
     * Whether this player has a media (backing track or external media); fixed for its life.
     */
    public get hasMedia(): boolean {
        return this._backingTrackOutput !== null;
    }

    /**
     * The sound fonts a player with a media keeps, in load order: views on bytes it owns, to be
     * copied before they are transferred. Empty for a player without media, whose exports render
     * on its own synthesis thread.
     */
    private _mediaSoundFonts(): Uint8Array[] {
        const soundFonts: Uint8Array[] = [];
        const output = this._synthOutput;
        if (output instanceof TimelinePlayerOutput && output.hasMedia) {
            for (const buffer of output.loadedBankBuffers) {
                soundFonts.push(new Uint8Array(buffer));
            }
        }
        return soundFonts;
    }

    // ---- state ------------------------------------------------------------

    public get output(): ISynthOutput {
        return this._output;
    }

    public get isReady(): boolean {
        return !this._destroyed && this._player.isReady;
    }

    public get isReadyForPlayback(): boolean {
        return (
            this.isReady &&
            this._player.isMidiLoaded &&
            (this._backingTrackOutput !== null || this._player.numberOfSoundFontsLoaded > 0)
        );
    }

    public get state(): PlayerState {
        return this._player.state === SynthPlayerState.Playing ? PlayerState.Playing : PlayerState.Paused;
    }

    public get logLevel(): LogLevel {
        return this._player.logLevel as number as LogLevel;
    }

    public set logLevel(value: LogLevel) {
        this._player.logLevel = value as number as SynthLogLevel;
    }

    public get masterVolume(): number {
        return this._masterVolume;
    }

    public set masterVolume(value: number) {
        value = Math.max(value, SynthConstants.MinVolume);
        this._masterVolume = value;
        this._applyVolumes();
    }

    public get metronomeVolume(): number {
        return this._metronomeVolume;
    }

    public set metronomeVolume(value: number) {
        value = Math.max(value, SynthConstants.MinVolume);
        this._metronomeVolume = value;
        this._player.setMetronomeVolume(value);
    }

    public get countInVolume(): number {
        return this._countInVolume;
    }

    public set countInVolume(value: number) {
        value = Math.max(value, SynthConstants.MinVolume);
        this._countInVolume = value;
        this._player.setCountIn(value);
    }

    public get playbackSpeed(): number {
        return this._playbackSpeed;
    }

    public set playbackSpeed(value: number) {
        value = Math.min(Math.max(value, SynthConstants.MinPlaybackSpeed), SynthConstants.MaxPlaybackSpeed);
        this._playbackSpeed = value;
        this._player.setPlaybackSpeed(value);
        if (this._backingTrackOutput && this._isMediaEnabled) {
            this._backingTrackOutput.playbackRate = value;
        }
    }

    public get midiEventsPlayedFilter(): MidiEventType[] {
        return this._midiEventsPlayedFilter;
    }

    public set midiEventsPlayedFilter(value: MidiEventType[]) {
        this._midiEventsPlayedFilter = value;
        const types = new Int32Array(value.length);
        for (let i = 0; i < value.length; i++) {
            types[i] = value[i] as number;
        }
        this._player.setMidiEventsFilter(MidiEventTypeCodes.buildFilterFromAlphaTabTypes(types));
    }

    public get loadedMidiInfo(): PositionChangedEventArgs | undefined {
        const info = this._player.loadedMidiInfo;
        if (!info) {
            return undefined;
        }
        if (info !== this._loadedMidiInfoSource) {
            this._loadedMidiInfoSource = info;
            this._loadedMidiInfo = SynthPlayerAdapter._toArgs(info);
        }
        return this._loadedMidiInfo;
    }

    public get currentPosition(): PositionChangedEventArgs {
        const p = this._player.currentPosition;
        if (p !== this._currentPositionSource) {
            this._currentPositionSource = p;
            this._currentPosition = SynthPlayerAdapter._toArgs(p);
        }
        return this._currentPosition;
    }

    public get tickPosition(): number {
        return this._player.tickPosition;
    }

    public set tickPosition(value: number) {
        this._player.seek(Math.max(0, value));
    }

    public get timePosition(): number {
        return this._player.timePosition;
    }

    public set timePosition(value: number) {
        this._player.seekTime(Math.max(0, value));
    }

    public get isLooping(): boolean {
        return this._player.isLooping;
    }

    public set isLooping(value: boolean) {
        this._player.isLooping = value;
    }

    public get playbackRange(): PlaybackRange | null {
        return SynthPlayerAdapter._toRange(this._player.playbackRange);
    }

    public set playbackRange(value: PlaybackRange | null) {
        if (value) {
            value.startTick = Math.max(0, value.startTick);
            value.endTick = Math.max(0, value.endTick);
            this._player.playbackRange = { startTick: value.startTick, endTick: value.endTick };
        } else {
            this._player.playbackRange = null;
        }
    }

    // ---- transport --------------------------------------------------------

    public destroy(): void {
        if (this._destroyed) {
            return;
        }
        this._destroyed = true;
        if (this.state === PlayerState.Playing) {
            // the media belongs to the host and would play on
            this.pause();
        }
        this._player.destroy();
        this._synthOutput.destroy();
        this._backingTrackOutput?.destroy();
    }

    public play(): boolean {
        this._player.activate();
        const accepted = this._player.play();
        // a listener of the playing state may have paused again
        if (
            accepted &&
            this._backingTrackOutput &&
            this._isMediaEnabled &&
            this._player.state === SynthPlayerState.Playing
        ) {
            this._backingTrackOutput.play();
        }
        return accepted;
    }

    public pause(): void {
        this._player.pause();
        this._backingTrackOutput?.pause();
    }

    public playPause(): void {
        if (this.state !== PlayerState.Paused || !this._player.isMidiLoaded) {
            this.pause();
        } else {
            this.play();
        }
    }

    public stop(): void {
        this._player.stop();
        this._backingTrackOutput?.pause();
    }

    public playOneTimeMidiFile(midi: MidiFile): void {
        const converted = SynthMidiConverter.fromMidiFile(midi);
        const player = this._player;
        player.activate();
        player.playOneShot(
            converted.events,
            converted.tempoMap,
            converted.timeSigMap,
            converted.ticksPerBeat,
            converted.durationTicks,
            converted.portCount,
            this._oneShotOptions()
        );
    }

    /**
     * Releases what one-time playback keeps between calls: the synthesizer on the
     * synthesis thread and, for a player following a media without the synthesized
     * song, the synthesis output itself. The next one-time playback creates them again.
     */
    public releaseOneTimeSynthesizer(): void {
        this._player.releaseOneShot();
    }

    /**
     * Plays the synthesized audio of a player following a media on `device`, so media
     * and synthesizer share the device the media plays on. Not used in synthesized
     * playback, whose {@link output} selects the device itself.
     */
    public async setSynthesizerOutputDevice(device: ISynthOutputDevice | null): Promise<void> {
        await this._synthOutput.setOutputDevice(
            device ? { deviceId: device.deviceId, label: device.label, isDefault: device.isDefault } : null
        );
    }

    // ---- devices and export -------------------------------------------------

    public async enumerateOutputDevices(): Promise<ISynthOutputDevice[]> {
        return await this._output.enumerateOutputDevices();
    }

    /**
     * Selects the device of {@link output}; a player with a media also plays its synthesized audio there.
     */
    public async setOutputDevice(device: ISynthOutputDevice | null): Promise<void> {
        await this._output.setOutputDevice(device);
        if (this._backingTrackOutput !== null) {
            await this.setSynthesizerOutputDevice(device);
        }
    }

    public async getOutputDevice(): Promise<ISynthOutputDevice | null> {
        return await this._output.getOutputDevice();
    }

    /**
     * Without a media the export renders on this player's synthesis thread with its loaded banks; with a media
     * on a silent output of the output factory, defaulting to the sound fonts this player keeps.
     */
    public createAudioExporter(): IAudioExporterWorker {
        if (this._backingTrackOutput === null) {
            return new SynthPlayerAudioExporter(this._player, null);
        }
        const outputs = this._outputs;
        if (outputs === null) {
            throw new AlphaTabError(AlphaTabErrorType.General, 'The player cannot create audio exporters');
        }
        return SynthPlayerAudioExporter.createSilent(outputs, () => this._mediaSoundFonts());
    }

    private _oneShotOptions(): OneShotOptions {
        const transpositions = new Map<number, number>();
        for (const channel of this._transposition.channels()) {
            transpositions.set(channel, this._transposition.keyShift(channel));
        }
        return {
            masterVolume: this._masterVolume * this._synthesizerVolume * SynthPlayerAdapter.MasterVolumeUnity,
            playbackSpeed: this._playbackSpeed,
            channelVolumes: SynthPlayerAdapter._copy(this._channelVolumes),
            channelPrograms: SynthPlayerAdapter._copy(this._channelPrograms),
            channelPans: SynthPlayerAdapter._copy(this._channelPans),
            channelTranspositions: transpositions
        };
    }

    private static _copy(map: Map<number, number>): Map<number, number> {
        const copy = new Map<number, number>();
        for (const [key, value] of map) {
            copy.set(key, value);
        }
        return copy;
    }

    /**
     * The media of the backing track played to its end. Its duration is the final media time:
     * a song ending there, or at most {@link MediaEndToleranceMs} later, finishes as at any media
     * time (`finished`, then a stop or, when looping, a restart of the media at the loop start).
     * A media ending clearly before the song stops playback without a `finished` event. When the
     * song already finished and looped since the last media time, the end belongs to that finish:
     * the media only starts again at the loop start.
     */
    public onExternalMediaEnded(): void {
        const output = this._backingTrackOutput;
        const player = this._player;
        if (!this._isMediaEnabled) {
            return;
        }
        const duration = output !== null ? output.backingTrackDuration : 0;
        if (
            output !== null &&
            player.state === SynthPlayerState.Playing &&
            this._finishes !== this._finishesBeforeMediaTime
        ) {
            output.pause();
            output.play();
            return;
        }
        if (output !== null && duration > 0 && player.state === SynthPlayerState.Playing) {
            const finishes = this._finishes;
            this._onMediaTime(output, duration);
            if (this._finishes === finishes && player.state === SynthPlayerState.Playing) {
                const position = this.currentPosition;
                if (position.endTime - position.currentTime <= SynthPlayerAdapter.MediaEndToleranceMs) {
                    this._onMediaTime(output, duration + SynthPlayerAdapter.MediaEndToleranceMs * this._playbackSpeed);
                }
            }
            if (this._finishes !== finishes) {
                if (player.state === SynthPlayerState.Playing) {
                    // the song looped: the ended media starts again at the loop start it was seeked to
                    output.pause();
                    output.play();
                }
                return;
            }
        }
        player.stop();
    }

    /**
     * The media cannot play its backing track: an enabled synthesizer goes on alone, otherwise the
     * player pauses. A backing track loaded later is played again.
     */
    public onMediaFailed(): void {
        this._isMediaFailed = true;
        this._setMediaPresent(false);
        if (this._isMediaEnabled && !this._isSynthesizerEnabled) {
            this.pause();
        }
    }

    // ---- loading ----------------------------------------------------------

    /**
     * Loads a sound font; a playing player pauses first only when a sound font is already loaded,
     * so the first one joins a playback that runs without sound.
     */
    public loadSoundFont(data: Uint8Array, append: boolean): void {
        if (this._player.numberOfSoundFontsLoaded > 0) {
            this.pause();
        }
        if (!append) {
            this._removeSoundBanks();
        }
        // the player transfers the buffer, never hand out the caller's memory
        const copy = data.slice().buffer as ArrayBuffer;
        this._player.loadSoundFont(copy);
    }

    public resetSoundFonts(): void {
        this.stop();
        this._removeSoundBanks();
        this._soundFontRequestClaimed = false;
        (this.soundFontLoaded as EventEmitter).trigger();
    }

    private _removeSoundBanks(): void {
        const bankIds = ThreadLock.run(this, () => {
            const ids = this._bankIds;
            this._bankIds = [];
            return ids;
        });
        for (const id of bankIds) {
            this._player.removeSoundBank(id);
        }
    }

    public loadMidiFile(midi: MidiFile): void {
        const converted = SynthMidiConverter.fromMidiFile(midi);
        this._midi = converted;
        this._readyForPlaybackEmitted = false;
        this._player.setPortCount(converted.portCount);
        this._player.loadMidi(
            converted.events,
            converted.tempoMap,
            converted.timeSigMap,
            converted.ticksPerBeat,
            converted.durationTicks
        );
        if (this._backingTrackOutput && !this._isSynthesizerEnabled) {
            // the media alone needs no sound font
            (this.soundFontLoaded as EventEmitter).trigger();
        }
    }

    /**
     * Loads the backing track of `score` into the media and sends the media to the media time of the
     * current position, which stays: a position set in `midiLoaded` survives.
     */
    public loadBackingTrack(score: Score): void {
        const output = this._backingTrackOutput;
        const backingTrack = score.backingTrack;
        if (output !== null && !(output instanceof ExternalMediaSynthOutput)) {
            this._setMediaPresent(backingTrack !== undefined && backingTrack.rawAudioFile !== undefined);
        }
        this._isMediaFailed = false;
        if (output && backingTrack) {
            output.loadBackingTrack(backingTrack);
            this._backingTrackDuration = -1;
            this._player.seek(this._player.tickPosition);
        }
    }

    /**
     * Sets the time axis of every mode: the media's times are read on it and the synthesizer
     * renders along it. An empty list plays at the score tempo. While an enabled media plays, it
     * keeps its time and the position moves to the tick of that time on the new axis; otherwise
     * the tick stays and the media is sent to its new media time.
     */
    public updateSyncPoints(syncPoints: BackingTrackSyncPoint[]): void {
        this._player.updateSyncPoints(SynthMidiConverter.convertSyncPoints(syncPoints));
    }

    // ---- mixer ------------------------------------------------------------

    public applyTranspositionPitches(transpositionPitches: Map<number, number>): void {
        this._transposition.setSong(transpositionPitches);
        this._player.applyTranspositionPitches(transpositionPitches);
    }

    public setChannelTranspositionPitch(channel: number, semitones: number): void {
        this._transposition.setLive(channel, semitones);
        this._player.setChannelTranspositionPitch(channel, semitones);
    }

    public setChannelMute(channel: number, mute: boolean): void {
        this._player.setMute(channel, mute);
    }

    public resetChannelStates(): void {
        this._transposition.clear();
        this._channelPrograms.clear();
        this._channelPans.clear();
        this._player.resetChannelStates();
    }

    public setChannelSolo(channel: number, solo: boolean): void {
        this._player.setSolo(channel, solo);
    }

    public setChannelVolume(channel: number, volume: number): void {
        const value = Math.max(volume, SynthConstants.MinVolume);
        this._channelVolumes.set(channel, value);
        this._player.setVolume(channel, value);
    }

    public setChannelProgram(channel: number, program: number | null): void {
        const value = SynthPlayerAdapter.toProgram(program);
        this._channelPrograms.set(channel, value);
        this._player.setProgram(channel, value);
    }

    public setChannelBalance(channel: number, balance: number | null): void {
        const value = SynthPlayerAdapter.toPan(balance);
        this._channelPans.set(channel, value);
        this._player.setPan(channel, value);
    }

    /** The program alphasynth plays for `program`; -1 plays the one of the song. */
    public static toProgram(program: number | null): number {
        if (program == null) {
            return -1;
        }
        return Math.max(0, Math.min(127, program)) | 0;
    }

    /** The CC10 value the MIDI generator gives `balance`; -1 plays the one of the song. */
    public static toPan(balance: number | null): number {
        if (balance == null) {
            return -1;
        }
        return MidiFileGenerator.toChannelShort(balance);
    }

    // ---- events -----------------------------------------------------------

    private _wirePlayerEvents(): void {
        const player = this._player;
        // alphasynth emitters with a value provider replay to new subscribers; these replays are skipped
        let wired = false;

        player.ready.on(() => {
            (this.ready as EventEmitter).trigger();
            this._reportReadyForPlayback();
        });

        player.bankInfo.on(e => {
            ThreadLock.run(this, () => {
                this._bankIds.push(e.bankId);
                return true;
            });
        });

        player.bankLoaded.on(() => {
            if (!wired) {
                return;
            }
            (this.soundFontLoaded as EventEmitter).trigger();
            this._readyForPlaybackEmitted = false;
            this._reportReadyForPlayback();
        });

        player.soundFontLoadFailed.on(e => {
            (this.soundFontLoadFailed as EventEmitterOfT<Error>).trigger(new Error(e.message));
        });

        player.midiLoaded.on(() => {
            if (!wired) {
                return;
            }
            (this.midiLoaded as EventEmitterOfT<PositionChangedEventArgs>).trigger(this.loadedMidiInfo!);
            this._reportReadyForPlayback();
        });

        player.midiLoadFailed.on(e => {
            (this.midiLoadFailed as EventEmitterOfT<Error>).trigger(new Error(e.message));
        });

        player.positionChanged.on(() => {
            (this.positionChanged as EventEmitterOfT<PositionChangedEventArgs>).trigger(this.currentPosition);
        });

        player.stateChanged.on(e => {
            if (!wired) {
                return;
            }
            (this.stateChanged as EventEmitterOfT<PlayerStateChangedEventArgs>).trigger(
                new PlayerStateChangedEventArgs(
                    e.state === SynthPlayerState.Playing ? PlayerState.Playing : PlayerState.Paused,
                    e.stopped
                )
            );
        });

        player.countInFinished.on(() => {
            // alphaTab re-enters the playing state when the count-in ends
            if (player.state === SynthPlayerState.Playing) {
                (this.stateChanged as EventEmitterOfT<PlayerStateChangedEventArgs>).trigger(
                    new PlayerStateChangedEventArgs(PlayerState.Playing, false)
                );
            }
        });

        player.playbackEnded.on(() => {
            this._finishes++;
            (this.finished as EventEmitter).trigger();
        });

        player.midiEventsPlayed.on(events => {
            const midi = this._midi;
            if (!midi) {
                return;
            }
            const mapped = midi.toAlphaTabEvents(events);
            if (mapped.length > 0) {
                (this.midiEventsPlayed as EventEmitterOfT<MidiEventsPlayedEventArgs>).trigger(
                    new MidiEventsPlayedEventArgs(mapped)
                );
            }
        });

        player.playbackRangeChanged.on(e => {
            if (!wired) {
                return;
            }
            (this.playbackRangeChanged as EventEmitterOfT<PlaybackRangeChangedEventArgs>).trigger(
                new PlaybackRangeChangedEventArgs(SynthPlayerAdapter._toRange(e.playbackRange))
            );
        });

        wired = true;
    }

    private _wireBackingTrackOutput(output: IBackingTrackSynthOutput): void {
        const player = this._player;
        output.timeUpdate.on(timeMs => {
            if (this._isMediaEnabled) {
                this._onMediaTime(output, timeMs);
            }
        });
        player.externalSeekRequested.on(e => {
            if (this._isMediaEnabled) {
                output.seekTo(e.timeMs);
            }
        });
        let wired = false;
        player.stateChanged.on(e => {
            // a finish or stop decided by the worker also stops the media
            if (wired && e.state !== SynthPlayerState.Playing) {
                output.pause();
            }
        });
        wired = true;
    }

    private _onMediaTime(output: IBackingTrackSynthOutput, timeMs: number): void {
        this._finishesBeforeMediaTime = this._finishes;
        const duration = output.backingTrackDuration;
        if (duration > 0 && duration !== this._backingTrackDuration) {
            this._backingTrackDuration = duration;
            this._player.setBackingTrackDuration(duration);
        }
        this._player.updateExternalTime(timeMs);
    }

    private _reportReadyForPlayback(): void {
        if (this.isReadyForPlayback && !this._readyForPlaybackEmitted) {
            this._readyForPlaybackEmitted = true;
            (this.readyForPlayback as EventEmitter).trigger();
        }
    }

    private static _toRange(range: SynthPlaybackRange | null): PlaybackRange | null {
        if (!range) {
            return null;
        }
        const mapped = new PlaybackRange();
        mapped.startTick = range.startTick;
        mapped.endTick = range.endTick;
        return mapped;
    }

    private static _toArgs(p: PlaybackPosition): PositionChangedEventArgs {
        return new PositionChangedEventArgs(
            p.currentTime,
            p.endTime,
            p.currentTick,
            p.endTick,
            p.isSeek,
            p.originalTempo,
            p.modifiedTempo
        );
    }
}
