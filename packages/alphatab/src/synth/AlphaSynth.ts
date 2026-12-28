import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { AudioExporterCore } from '@coderline/alphasynth/player/AudioExporterCore';
import { TimelinePlayerOutput } from '@coderline/alphasynth/player/TimelinePlayerOutput';
import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import { Environment } from '@coderline/alphatab/Environment';
import type { IEventEmitter, IEventEmitterOfT } from '@coderline/alphatab/EventEmitter';
import { Logger } from '@coderline/alphatab/Logger';
import type { LogLevel } from '@coderline/alphatab/LogLevel';
import type { MidiEventType } from '@coderline/alphatab/midi/MidiEvent';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import type { Score } from '@coderline/alphatab/model/Score';
import { AudioElementBackingTrackSynthOutput } from '@coderline/alphatab/platform/javascript/AudioElementBackingTrackSynthOutput';
import { WebSynthOutputFactory } from '@coderline/alphatab/platform/javascript/BrowserSynthSupport';
import { WebWorkerFactories } from '@coderline/alphatab/platform/javascript/WebWorkerFactories';
import type { Settings } from '@coderline/alphatab/Settings';
import type { BackingTrackSyncPoint, IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import {
    type AudioExportChunk,
    AudioExportOptions,
    type IAudioExporterWorker
} from '@coderline/alphatab/synth/IAudioExporter';
import type { ISynthOutput, ISynthOutputDevice } from '@coderline/alphatab/synth/ISynthOutput';
import type { MidiEventsPlayedEventArgs } from '@coderline/alphatab/synth/MidiEventsPlayedEventArgs';
import type { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import type { PlaybackRangeChangedEventArgs } from '@coderline/alphatab/synth/PlaybackRangeChangedEventArgs';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import type { PlayerStateChangedEventArgs } from '@coderline/alphatab/synth/PlayerStateChangedEventArgs';
import type { PositionChangedEventArgs } from '@coderline/alphatab/synth/PositionChangedEventArgs';
import { InProcessSynthPlayerOutput } from '@coderline/alphatab/synth/player/InProcessSynthPlayerOutput';
import { SynthMidiConverter } from '@coderline/alphatab/synth/player/SynthMidiConverter';
import { SynthOutputAudioSink } from '@coderline/alphatab/synth/player/SynthOutputAudioSink';
import { SynthPlayerAdapter } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import { SynthPlayerAudioExporter } from '@coderline/alphatab/synth/player/SynthPlayerAudioExporter';
import {
    type ISynthPlayerOutputFactory,
    SynthPlayerFactory
} from '@coderline/alphatab/synth/player/SynthPlayerFactory';

/**
 * The SoundFont and MIDI player of alphaTab, usable without an alphaTab API object.
 *
 * @remarks
 * There are two ways to get a player:
 *
 * * {@link createWithPlatformOutput} creates the player alphaTab itself uses: it synthesizes on a worker
 *   (web) or thread (.NET, Android, JVM) and plays through the platform's audio device. On .NET and the JVM a
 *   second factory, `createWithAudioDevice`, plays through an audio device given by the caller.
 * * The constructor creates a player pushing the synthesized samples into an own {@link ISynthOutput}. It
 *   synthesizes in the thread that uses it: the audio is rendered in the thread in which the output fires
 *   `sampleRequest`, which on the web is the main thread and competes with the UI. Choose it when the samples
 *   go somewhere alphaTab has no output for.
 *
 * {@link exportAudio} and {@link AlphaSynthAudioExporter} render audio synchronously in the calling thread,
 * without worker or audio device (for example in Node.js).
 *
 * For a constructed player the output is opened in the constructor and the synthesizer is ready once the
 * output fires `ready`; from then on loading and seeking take effect before the call returns (calls made
 * earlier take effect when the output becomes ready). Each `sampleRequest` is answered with one call of
 * `addSamples` (an empty array when nothing plays); the frames the output reports through `samplesPlayed`
 * move the playback position. Seeks, stops and pauses call `resetSamples`. The class is not thread-safe.
 * @partial
 * @public
 */
export class AlphaSynth implements IAlphaSynth {
    private readonly _output: ISynthOutput;
    private readonly _sink: SynthOutputAudioSink;
    private readonly _player: SynthPlayerAdapter;
    private readonly _soundFonts: Uint8Array[] = [];
    private _soundFontLoadFailures: number = 0;
    private _destroyed: boolean = false;

    /** @inheritdoc */
    public readonly ready: IEventEmitter;
    /** @inheritdoc */
    public readonly readyForPlayback: IEventEmitter;
    /** @inheritdoc */
    public readonly finished: IEventEmitter;
    /** @inheritdoc */
    public readonly soundFontLoaded: IEventEmitter;
    /** @inheritdoc */
    public readonly soundFontLoadFailed: IEventEmitterOfT<Error>;
    /** @inheritdoc */
    public readonly midiLoaded: IEventEmitterOfT<PositionChangedEventArgs>;
    /** @inheritdoc */
    public readonly midiLoadFailed: IEventEmitterOfT<Error>;
    /** @inheritdoc */
    public readonly stateChanged: IEventEmitterOfT<PlayerStateChangedEventArgs>;
    /** @inheritdoc */
    public readonly positionChanged: IEventEmitterOfT<PositionChangedEventArgs>;
    /** @inheritdoc */
    public readonly midiEventsPlayed: IEventEmitterOfT<MidiEventsPlayedEventArgs>;
    /** @inheritdoc */
    public readonly playbackRangeChanged: IEventEmitterOfT<PlaybackRangeChangedEventArgs>;

    /**
     * Initializes a new player pushing the synthesized audio into `output`.
     * @param output The output to use for playing the generated samples.
     * @param bufferTimeInMilliseconds The amount of audio, in milliseconds, the output is opened to buffer.
     * @remarks
     * The player synthesizes in the thread in which `output` fires `sampleRequest`; on the web that is usually
     * the main thread, where synthesis competes with rendering and user input and playback stutters when the
     * thread is busy. {@link createWithPlatformOutput} synthesizes on a worker or thread of its own instead.
     * @example
     * JavaScript
     * ```js
     * const player = new alphaTab.synth.AlphaSynth(new MyOutput(), 500);
     * player.loadSoundFont(soundFontData, false);
     * player.loadMidiFile(midiFile);
     * player.play();
     * ```
     *
     * @example
     * C#
     * ```cs
     * var player = new AlphaSynth(new MyOutput(), 500);
     * player.LoadSoundFont(soundFontData, false);
     * player.LoadMidiFile(midiFile);
     * player.Play();
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val player = AlphaSynth(MyOutput(), 500.0)
     * player.loadSoundFont(soundFontData, false)
     * player.loadMidiFile(midiFile)
     * player.play()
     * ```
     */
    public constructor(output: ISynthOutput, bufferTimeInMilliseconds: number) {
        this._output = output;
        const sink = new SynthOutputAudioSink(output);
        const renderer = new InProcessSynthPlayerOutput(output.sampleRate, sink, false);
        sink.attach(renderer);
        this._sink = sink;
        const host = new TimelinePlayerOutput(false, output.sampleRate, null, () => renderer, true);
        const player = new SynthPlayerAdapter(host, null, bufferTimeInMilliseconds, true);
        this._player = player;

        this.ready = player.ready;
        this.readyForPlayback = player.readyForPlayback;
        this.finished = player.finished;
        this.soundFontLoaded = player.soundFontLoaded;
        this.soundFontLoadFailed = player.soundFontLoadFailed;
        this.midiLoaded = player.midiLoaded;
        this.midiLoadFailed = player.midiLoadFailed;
        this.stateChanged = player.stateChanged;
        this.positionChanged = player.positionChanged;
        this.midiEventsPlayed = player.midiEventsPlayed;
        this.playbackRangeChanged = player.playbackRangeChanged;

        player.soundFontLoadFailed.on(() => {
            this._soundFontLoadFailures++;
        });
        let wired = false;
        player.stateChanged.on((e: PlayerStateChangedEventArgs) => {
            if (wired && e.state === PlayerState.Paused && !this._destroyed) {
                output.pause();
            }
        });
        wired = true;

        output.ready.on(() => {
            renderer.start();
        });
        output.open(bufferTimeInMilliseconds);
    }

    /**
     * Creates the player alphaTab itself uses, playing through the audio output of the platform.
     * @param settings The settings of the player: `player.playerMode` (which is `Disabled` by default) selects
     * the player, `player.outputMode`
     * and `player.bufferTimeInMilliseconds` configure its audio output, `core.scriptFile` and `core.logLevel`
     * its worker (web).
     * @returns The player; it is not an instance of {@link AlphaSynth}.
     * @throws {@link AlphaTabError} for `PlayerMode.Disabled`, for the backing-track modes on a platform whose
     * core package has no backing-track output (.NET, JVM, Android) and where the platform cannot play (on the
     * web without Web Audio API and web workers, for example in Node.js).
     * @remarks
     * The player synthesizes on a worker (web: alphaTab's worker and audio worklet, set up by the bundler
     * plugins or `core.scriptFile`) or thread (.NET, JVM, Android). Its audio device is the Web Audio API on
     * the web; the core packages of .NET and the JVM have no audio device, there the player renders but
     * nothing is heard: use `createWithAudioDevice` with a device (for example the NAudio device of
     * `AlphaTab.Windows` or the AudioTrack device of the Android package) instead. On .NET the events are
     * raised through the `SynchronizationContext` current at creation. Without one, and on the JVM, they are
     * raised on the synthesis threads or in the thread that calls the player.
     *
     * `player.playerMode` decides what the player plays:
     * * `EnabledSynthesizer` and `EnabledAutomatic`: the synthesizer plays the song.
     * * `EnabledBackingTrack` and `EnabledBackingTrackWithSynthesizer` (web): the player follows the backing
     *   track of the score given to {@link IAlphaSynth.loadBackingTrack}, played by an audio element
     *   ({@link IAlphaSynth.output} is an `IAudioElementBackingTrackSynthOutput`).
     * * `EnabledExternalMedia` and `EnabledExternalMediaWithSynthesizer`: the player follows an external media
     *   connected through {@link IAlphaSynth.output}, an `IExternalMediaSynthOutput`.
     *
     * The modes with synthesizer start with {@link IAlphaSynth.isSynthesizerEnabled} set; both switches can be
     * changed at runtime. A different media kind needs a new player. No SoundFont is loaded: call
     * {@link IAlphaSynth.loadSoundFont} once the player is ready.
     * @since 1.10.0
     * @example
     * JavaScript
     * ```js
     * const settings = new alphaTab.Settings();
     * settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
     * const player = alphaTab.synth.AlphaSynth.createWithPlatformOutput(settings);
     * player.ready.on(() => {
     *   player.loadSoundFont(soundFontData, false);
     *   player.loadMidiFile(midiFile);
     * });
     * player.readyForPlayback.on(() => player.play());
     * ```
     *
     * @example
     * C#
     * ```cs
     * var settings = new Settings();
     * settings.Player.PlayerMode = PlayerMode.EnabledSynthesizer;
     * var player = AlphaSynth.CreateWithPlatformOutput(settings);
     * player.Ready.On(() =>
     * {
     *     player.LoadSoundFont(soundFontData, false);
     *     player.LoadMidiFile(midiFile);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val settings = Settings()
     * settings.player.playerMode = PlayerMode.EnabledSynthesizer
     * val player = AlphaSynth.createWithPlatformOutput(settings)
     * player.ready.on {
     *     player.loadSoundFont(soundFontData, false)
     *     player.loadMidiFile(midiFile)
     * }
     * ```
     */
    public static createWithPlatformOutput(settings: Settings): IAlphaSynth {
        return SynthPlayerFactory.createForPlayerMode(
            () => AlphaSynth._createPlatformOutputs(settings),
            settings,
            (outputs, s) => AlphaSynth._createPlatformBackingTrackPlayer(outputs, s)
        );
    }

    /**
     * The synthesis outputs of the platform: alphaTab's worker and the Web Audio API.
     * @target web
     * @partial
     */
    private static _createPlatformOutputs(settings: Settings): ISynthPlayerOutputFactory {
        const createWorker = WebWorkerFactories.createAlphaSynthWebWorker;
        const addWorkletModule = WebWorkerFactories.createAlphaSynthAudioWorklet;
        if (!createWorker || !addWorkletModule || !('AudioContext' in Environment.globalThis)) {
            throw new AlphaTabError(
                AlphaTabErrorType.General,
                'The player requires web workers and the Web Audio API, which are not available here'
            );
        }
        return new WebSynthOutputFactory(
            settings,
            s => createWorker(s, e => Logger.error('Player', e.message)),
            addWorkletModule
        );
    }

    /**
     * The backing-track player of the platform: an audio element plays the backing track.
     * @target web
     * @partial
     */
    private static _createPlatformBackingTrackPlayer(
        outputs: ISynthPlayerOutputFactory,
        settings: Settings
    ): IAlphaSynth | null {
        return AudioElementBackingTrackSynthOutput.createPlayer(outputs, settings, e =>
            Logger.error('BackingTrack', e.message, e)
        );
    }

    /**
     * The output given to the constructor; it receives the synthesized samples.
     */
    public get output(): ISynthOutput {
        return this._output;
    }

    /**
     * Always `true`: the synthesized samples drive the output and the playback position. Setting it has no
     * effect.
     * @since 1.10.0
     */
    public get isSynthesizerEnabled(): boolean {
        return true;
    }

    public set isSynthesizerEnabled(_value: boolean) {}

    /** @inheritdoc */
    public get synthesizerVolume(): number {
        return this._player.synthesizerVolume;
    }

    public set synthesizerVolume(value: number) {
        this._player.synthesizerVolume = value;
    }

    /**
     * Has no effect: the player has no media.
     * @since 1.10.0
     */
    public get isMediaEnabled(): boolean {
        return this._player.isMediaEnabled;
    }

    public set isMediaEnabled(value: boolean) {
        this._player.isMediaEnabled = value;
    }

    /**
     * Has no effect: the player has no media.
     * @since 1.10.0
     */
    public get mediaVolume(): number {
        return this._player.mediaVolume;
    }

    public set mediaVolume(value: number) {
        this._player.mediaVolume = value;
    }

    /**
     * The devices of the output given to the constructor.
     * @since 1.10.0
     */
    public async enumerateOutputDevices(): Promise<ISynthOutputDevice[]> {
        return await this._output.enumerateOutputDevices();
    }

    /**
     * Selects the device of the output given to the constructor.
     * @since 1.10.0
     */
    public async setOutputDevice(device: ISynthOutputDevice | null): Promise<void> {
        await this._output.setOutputDevice(device);
    }

    /**
     * The device of the output given to the constructor.
     * @since 1.10.0
     */
    public async getOutputDevice(): Promise<ISynthOutputDevice | null> {
        return await this._output.getOutputDevice();
    }

    /**
     * Creates an exporter rendering synchronously in the thread calling `render`, like {@link exportAudio}.
     * Without sound fonts in the options of `initialize`, the sound fonts loaded into this player are used.
     * @since 1.10.0
     */
    public createAudioExporter(): IAudioExporterWorker {
        return new AlphaSynthAudioExporterWorker(this);
    }

    /** @inheritdoc */
    public releaseOneTimeSynthesizer(): void {
        this._player.releaseOneTimeSynthesizer();
    }

    /** @inheritdoc */
    public get isReady(): boolean {
        return this._player.isReady;
    }

    /** @inheritdoc */
    public get isReadyForPlayback(): boolean {
        return this._player.isReadyForPlayback;
    }

    /** @inheritdoc */
    public get state(): PlayerState {
        return this._player.state;
    }

    /** @inheritdoc */
    public get logLevel(): LogLevel {
        return this._player.logLevel;
    }

    public set logLevel(value: LogLevel) {
        this._player.logLevel = value;
    }

    /** @inheritdoc */
    public get masterVolume(): number {
        return this._player.masterVolume;
    }

    public set masterVolume(value: number) {
        this._player.masterVolume = value;
    }

    /** @inheritdoc */
    public get metronomeVolume(): number {
        return this._player.metronomeVolume;
    }

    public set metronomeVolume(value: number) {
        this._player.metronomeVolume = value;
    }

    /** @inheritdoc */
    public get countInVolume(): number {
        return this._player.countInVolume;
    }

    public set countInVolume(value: number) {
        this._player.countInVolume = value;
    }

    /** @inheritdoc */
    public get midiEventsPlayedFilter(): MidiEventType[] {
        return this._player.midiEventsPlayedFilter;
    }

    public set midiEventsPlayedFilter(value: MidiEventType[]) {
        this._player.midiEventsPlayedFilter = value;
    }

    /** @inheritdoc */
    public get playbackSpeed(): number {
        return this._player.playbackSpeed;
    }

    public set playbackSpeed(value: number) {
        this._player.playbackSpeed = value;
    }

    /** @inheritdoc */
    public get loadedMidiInfo(): PositionChangedEventArgs | undefined {
        return this._player.loadedMidiInfo;
    }

    /** @inheritdoc */
    public get currentPosition(): PositionChangedEventArgs {
        return this._player.currentPosition;
    }

    /** @inheritdoc */
    public get tickPosition(): number {
        return this._player.tickPosition;
    }

    public set tickPosition(value: number) {
        this._player.tickPosition = value;
    }

    /** @inheritdoc */
    public get timePosition(): number {
        return this._player.timePosition;
    }

    public set timePosition(value: number) {
        this._player.timePosition = value;
    }

    /** @inheritdoc */
    public get playbackRange(): PlaybackRange | null {
        return this._player.playbackRange;
    }

    public set playbackRange(value: PlaybackRange | null) {
        this._player.playbackRange = value;
    }

    /** @inheritdoc */
    public get isLooping(): boolean {
        return this._player.isLooping;
    }

    public set isLooping(value: boolean) {
        this._player.isLooping = value;
    }

    /** @inheritdoc */
    public destroy(): void {
        if (this._destroyed) {
            return;
        }
        this._player.stop();
        this._destroyed = true;
        this._sink.detach();
        this._player.destroy();
        this._output.destroy();
    }

    /** @inheritdoc */
    public play(): boolean {
        const accepted = this._player.play();
        if (accepted) {
            this._output.activate();
            this._output.play();
        }
        return accepted;
    }

    /** @inheritdoc */
    public pause(): void {
        this._player.pause();
    }

    /** @inheritdoc */
    public playPause(): void {
        if (this.state !== PlayerState.Paused) {
            this.pause();
        } else {
            this.play();
        }
    }

    /** @inheritdoc */
    public stop(): void {
        this._player.stop();
    }

    /** @inheritdoc */
    public playOneTimeMidiFile(midi: MidiFile): void {
        this._player.playOneTimeMidiFile(midi);
        this._output.activate();
        this._output.play();
    }

    /** @inheritdoc */
    public resetSoundFonts(): void {
        this._soundFonts.splice(0, this._soundFonts.length);
        this._player.resetSoundFonts();
    }

    /** @inheritdoc */
    public loadSoundFont(data: Uint8Array, append: boolean): void {
        const failures = this._soundFontLoadFailures;
        this._player.loadSoundFont(data, append);
        if (this._soundFontLoadFailures === failures) {
            if (!append) {
                this._soundFonts.splice(0, this._soundFonts.length);
            }
            this._soundFonts.push(data.slice());
        }
    }

    /** @inheritdoc */
    public loadMidiFile(midi: MidiFile): void {
        this._player.loadMidiFile(midi);
    }

    /** @inheritdoc */
    public loadBackingTrack(_score: Score): void {
        // synthesized playback has no backing track
    }

    /** @inheritdoc */
    public updateSyncPoints(_syncPoints: BackingTrackSyncPoint[]): void {
        // synthesized playback follows the sheet timing
    }

    /** @inheritdoc */
    public applyTranspositionPitches(transpositionPitches: Map<number, number>): void {
        this._player.applyTranspositionPitches(transpositionPitches);
    }

    /** @inheritdoc */
    public setChannelTranspositionPitch(channel: number, semitones: number): void {
        this._player.setChannelTranspositionPitch(channel, semitones);
    }

    /** @inheritdoc */
    public setChannelMute(channel: number, mute: boolean): void {
        this._player.setChannelMute(channel, mute);
    }

    /** @inheritdoc */
    public resetChannelStates(): void {
        this._player.resetChannelStates();
    }

    /** @inheritdoc */
    public setChannelSolo(channel: number, solo: boolean): void {
        this._player.setChannelSolo(channel, solo);
    }

    /** @inheritdoc */
    public setChannelVolume(channel: number, volume: number): void {
        this._player.setChannelVolume(channel, volume);
    }

    /** @inheritdoc */
    public setChannelProgram(channel: number, program: number | null): void {
        this._player.setChannelProgram(channel, program);
    }

    /** @inheritdoc */
    public setChannelBalance(channel: number, balance: number | null): void {
        this._player.setChannelBalance(channel, balance);
    }

    /**
     * Creates a new audio exporter, initialized with the given data, rendering synchronously in the calling
     * thread without worker or audio device.
     * @param options The export options to use.
     * The track volumes, programs, balances and transposition pitches must be keyed by MIDI channel.
     * Without sound fonts in the options, the sound fonts loaded into this synthesizer are used.
     * @param midi The midi file to use.
     * @param syncPoints The sync points to use
     * @param mainTranspositionPitches The initial transposition pitches to apply.
     */
    public exportAudio(
        options: AudioExportOptions,
        midi: MidiFile,
        syncPoints: BackingTrackSyncPoint[],
        mainTranspositionPitches: Map<number, number>
    ): IAlphaSynthAudioExporter {
        const exporter = new AlphaSynthAudioExporter(options);

        exporter.loadMidiFile(midi);
        if (options.useSyncPoints) {
            exporter.updateSyncPoints(syncPoints);
        }
        exporter.applyTranspositionPitches(mainTranspositionPitches);

        if (!options.soundFonts) {
            for (const f of this._soundFonts) {
                exporter.loadSoundFont(f);
            }
        }

        exporter.setup();

        return exporter;
    }
}

/**
 * An audio exporter allowing streaming synthesis of audio samples with a fixed configuration.
 * This is the synchronous, headless counterpart of {@link IAudioExporter}: it renders in the calling thread,
 * without worker or audio device (for example in Node.js).
 * @public
 */
export interface IAlphaSynthAudioExporter {
    /**
     * Renders the next chunk of audio and provides it as result.
     *
     * @param milliseconds The rough number of milliseconds that should be synthesized and exported as chunk.
     * @returns The requested chunk holding the samples and time information.
     * If the song completed playback `undefined` is returned indicating the end.
     * The provided audio might not be exactly the requested number of milliseconds as the synthesizer internally
     * uses a fixed block size of 64 samples for synthesizing audio. Depending on the sample rate
     * slightly longer audio is contained in the result.
     *
     * When the song ends, the chunk might contain less than the requested duration.
     */
    render(milliseconds: number): AudioExportChunk | undefined;
}

/**
 * An audio exporter allowing streaming synthesis of audio samples with a fixed configuration.
 *
 * @remarks
 * The synchronous, headless exporter: it renders in the calling thread, without worker or audio device (for
 * example in Node.js). The settings take effect in {@link setup}, which {@link render} calls when it was not
 * called before. {@link IAlphaSynth.createAudioExporter} renders on the worker or thread of a player instead.
 * @public
 */
export class AlphaSynthAudioExporter implements IAlphaSynthAudioExporter {
    private readonly _options: AudioExportOptions;
    private readonly _soundFonts: Uint8Array[] = [];
    private readonly _channelVolumes: Map<number, number> = new Map<number, number>();
    private readonly _channelTranspositions: Map<number, number> = new Map<number, number>();
    private _mainTranspositions: Map<number, number> = new Map<number, number>();
    private _syncPoints: BackingTrackSyncPoint[] | null = null;
    private _range: PlaybackRange | null = null;
    private _midi: SynthMidiConverter | null = null;
    private _core: AudioExporterCore | null = null;

    /**
     * Initializes a new instance of the {@link AlphaSynthAudioExporter} class.
     * @param options The export options to use. The values per track must be keyed by MIDI channel.
     */
    constructor(options: AudioExportOptions) {
        this._options = options;
        for (const [channel, semitones] of options.trackTranspositionPitches) {
            this.setChannelTranspositionPitch(channel, semitones);
        }
        for (const [channel, volume] of options.trackVolume) {
            this.channelSetMixVolume(channel, volume);
        }
        if (options.soundFonts) {
            for (const f of options.soundFonts!) {
                this.loadSoundFont(f);
            }
        }
        if (options.playbackRange) {
            this.limitExport(options.playbackRange);
        }
    }

    /**
     * Loads the specified sound font.
     * @param data The soundfont data.
     */
    public loadSoundFont(data: Uint8Array) {
        this._soundFonts.push(data);
    }

    /**
     * Limits the time range for which the export is done.
     * @param range The time range
     */
    public limitExport(range: PlaybackRange) {
        this._range = range;
    }

    /**
     * Sets the transposition pitch of a given channel. This pitch is additionally applied beside the
     * ones applied already via {@link applyTranspositionPitches}.
     * @param channel The channel number
     * @param semitones The number of semitones to apply as pitch offset.
     */
    public setChannelTranspositionPitch(channel: number, semitones: number): void {
        this._channelTranspositions.set(channel, semitones);
    }

    /**
     * Applies the given transposition pitches used for general pitch changes that should be applied to the song.
     * Used for general transpositions applied to the file.
     * @param mainTranspositionPitches A map defining for a given list of midi channels the number of semitones that should be adjusted.
     */
    public applyTranspositionPitches(mainTranspositionPitches: Map<number, number>) {
        this._mainTranspositions = mainTranspositionPitches;
    }

    /**
     * Loads the given midi file for synthesis.
     * @param midi The midi file.
     */
    public loadMidiFile(midi: MidiFile) {
        this._midi = SynthMidiConverter.fromMidiFile(midi);
    }

    /**
     * Updates the sync points used for time synchronization with a backing track.
     * @param syncPoints  The sync points.
     */
    public updateSyncPoints(syncPoints: BackingTrackSyncPoint[]) {
        this._syncPoints = syncPoints;
    }

    /**
     * Sets the current and initial volume of the given channel.
     * @param channel The channel number.
     * @param volume The volume of of the channel (0.0-1.0)
     */
    public channelSetMixVolume(channel: number, volume: number): void {
        this._channelVolumes.set(channel, volume);
    }

    /**
     * Prepares the synthesis with the loaded song, sound fonts and settings.
     */
    public setup() {
        this._core?.destroy();
        const midi = this._midi ?? SynthMidiConverter.fromMidiFile(new MidiFile());

        const options = new AudioExportOptions();
        options.sampleRate = this._options.sampleRate;
        options.masterVolume = this._options.masterVolume;
        options.metronomeVolume = this._options.metronomeVolume;
        options.soundFonts = this._soundFonts;
        options.trackVolume = this._channelVolumes;
        options.trackProgram = this._options.trackProgram;
        options.trackBalance = this._options.trackBalance;
        options.trackTranspositionPitches = this._channelTranspositions;
        options.useSyncPoints = this._syncPoints !== null;
        if (this._range) {
            options.playbackRange = this._range;
        }
        const synthOptions = SynthPlayerAudioExporter.buildOptions(
            options,
            midi,
            this._syncPoints ?? [],
            this._mainTranspositions
        );

        const core = new AudioExporterCore(synthOptions, new VorbisDecoder());
        core.loadSoundBanks(synthOptions.soundFontBuffers);
        core.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks);
        core.applyOptions();
        this._core = core;
    }

    public render(milliseconds: number): AudioExportChunk | undefined {
        if (!this._core) {
            this.setup();
        }
        const core = this._core!;
        const chunk = core.render(Math.ceil((milliseconds * this._options.sampleRate) / 1000));
        if (!chunk) {
            core.destroy();
            return undefined;
        }
        return SynthPlayerAudioExporter.toChunk(chunk);
    }
}

/**
 * The exporter of {@link AlphaSynth.createAudioExporter}: {@link AlphaSynth.exportAudio} as
 * {@link IAudioExporterWorker}, each chunk rendered synchronously when requested.
 * @internal
 */
export class AlphaSynthAudioExporterWorker implements IAudioExporterWorker {
    private readonly _synth: AlphaSynth;
    private _exporter: IAlphaSynthAudioExporter | null = null;
    private _destroyed: boolean = false;

    public constructor(synth: AlphaSynth) {
        this._synth = synth;
    }

    public async initialize(
        options: AudioExportOptions,
        midi: MidiFile,
        syncPoints: BackingTrackSyncPoint[],
        transpositionPitches: Map<number, number>
    ): Promise<void> {
        if (!this._destroyed) {
            this._exporter = this._synth.exportAudio(options, midi, syncPoints, transpositionPitches);
        }
    }

    public async render(milliseconds: number): Promise<AudioExportChunk | undefined> {
        if (this._destroyed) {
            return undefined;
        }
        const exporter = this._exporter;
        if (!exporter) {
            throw new AlphaTabError(AlphaTabErrorType.General, 'Exporter is not initialized');
        }
        return exporter.render(milliseconds);
    }

    public destroy(): void {
        this._destroyed = true;
        this._exporter = null;
    }

    public [Symbol.dispose](): void {
        this.destroy();
    }
}
