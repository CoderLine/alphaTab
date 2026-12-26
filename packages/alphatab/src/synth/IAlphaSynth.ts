import type { IEventEmitter, IEventEmitterOfT } from '@coderline/alphatab/EventEmitter';
import type { LogLevel } from '@coderline/alphatab/LogLevel';
import type { MidiEventType } from '@coderline/alphatab/midi/MidiEvent';
import type { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import type { Score } from '@coderline/alphatab/model/Score';
import type { AudioExportOptions, IAudioExporterWorker } from '@coderline/alphatab/synth/IAudioExporter';
import type { ISynthOutput, ISynthOutputDevice } from '@coderline/alphatab/synth/ISynthOutput';
import type { MidiEventsPlayedEventArgs } from '@coderline/alphatab/synth/MidiEventsPlayedEventArgs';
import type { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import type { PlaybackRangeChangedEventArgs } from '@coderline/alphatab/synth/PlaybackRangeChangedEventArgs';
import type { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import type { PlayerStateChangedEventArgs } from '@coderline/alphatab/synth/PlayerStateChangedEventArgs';
import type { PositionChangedEventArgs } from '@coderline/alphatab/synth/PositionChangedEventArgs';

/**
 * Rerpresents a point to sync the alphaTab time axis with an external backing track.
 * @public
 */
export class BackingTrackSyncPoint {
    /**
     * The index of the masterbar to which this sync point belongs to.
     * @remarks
     * This property is purely informative for external use like in editors.
     * It has no impact to the synchronization itself.
     */
    public masterBarIndex: number = 0;

    /**
     * The occurence of the masterbar to which this sync point belongs to. The occurence
     * is 0-based and increases with every repeated play of a masterbar (e.g. on repeats or jumps).
     * @remarks
     * This property is purely informative for external use like in editors.
     * It has no impact to the synchronization itself.
     */
    public masterBarOccurence: number = 0;

    /**
     * The BPM the synthesizer has at the exact tick position of this sync point.
     */
    public synthBpm: number = 0;

    /**
     * The millisecond time position of the synthesizer when this sync point is reached.
     */
    public synthTime: number = 0;

    /**
     * The midi tick position of the synthesizer when this sync point is reached.
     */
    public synthTick: number = 0;

    /**
     * The millisecond time in the external media marking the synchronization point.
     */
    public syncTime: number = 0;
    /**
     * The BPM the song will have virtually after this sync point to align the external media time axis
     * with the one from the synthesizer.
     */
    public syncBpm: number = 0;

    /**
     * Updates the synchronization BPM that will apply after this sync point.
     * @param nextSyncPointSynthTime The synthesizer time of the next sync point after this one.
     * @param nextSyncPointSyncTime The synchronization time of the next sync point after this one.
     */
    public updateSyncBpm(nextSyncPointSynthTime: number, nextSyncPointSyncTime: number) {
        const synthDuration = nextSyncPointSynthTime - this.synthTime;
        const syncedDuration = nextSyncPointSyncTime - this.syncTime;
        const modifiedTempo = (synthDuration / syncedDuration) * this.synthBpm;
        this.syncBpm = modifiedTempo;
    }
}

/**
 * The public API interface for interacting with the synthesizer.
 * @public
 */
export interface IAlphaSynth {
    /**
     * Gets or sets whether the synthesizer is ready for interaction. (output and worker are initialized)
     */
    readonly isReady: boolean;

    /**
     * Gets or sets whether the synthesizer is ready for playback. (output, worker are initialized, soundfont and midi are loaded)
     * Playback can start before: without a soundfont it plays silently, and the sound joins when a soundfont is loaded.
     */
    readonly isReadyForPlayback: boolean;

    /**
     * Gets the current player state.
     */
    readonly state: PlayerState;

    /**
     * Gets or sets the loging level.
     */
    logLevel: LogLevel;

    /**
     * Gets or sets the current master volume as percentage (1 = 100 %, the reference level of the synthesizer; up to 3.0, default 1.0).
     */
    masterVolume: number;

    /**
     * Gets or sets the metronome volume as percentage (1 = 100 %, default 0.0).
     */
    metronomeVolume: number;

    /**
     * Gets or sets the current playback speed as percentage. (range: 0.1-8.0, default: 1.0)
     */
    playbackSpeed: number;

    /**
     * Gets or sets the position within the song in midi ticks. A quarter note has 960 ticks, at every tempo.
     */
    tickPosition: number;

    /**
     * Gets or sets the position within the song in milliseconds.
     */
    timePosition: number;

    /**
     * The information about the main song loaded (does not account for "one time midis" or "count in").
     */
    readonly loadedMidiInfo?: PositionChangedEventArgs;

    /**
     * The latest time information of the played song.
     */
    readonly currentPosition: PositionChangedEventArgs;

    /**
     * Gets or sets the range of the song that should be played. Set this to null
     * to play the whole song.
     */
    playbackRange: PlaybackRange | null;

    /**
     * Gets or sets whether the playback should automatically restart after it finished.
     */
    isLooping: boolean;

    /**
     * Gets or sets volume of the metronome during count-in as percentage (1 = 100 %, default 0.0 - no count in).
     * @since 1.1.0
     */
    countInVolume: number;

    /**
     * Gets or sets the midi events which will trigger the `midiEventsPlayed` event.
     */
    midiEventsPlayedFilter: MidiEventType[];

    /**
     * The output of the player.
     * @remarks
     * For a player following a backing track or an external media it is the media output: an
     * `IAudioElementBackingTrackSynthOutput` (web backing track) or an `IExternalMediaSynthOutput`
     * (external media, whose `handler` and `updatePosition` connect the media). For a synthesizer player in the
     * browser it is an `IWebAudioSynthOutput`, whose `context` and `destination` allow effects and own sounds.
     * The players of alphaTab synthesize on a worker or thread of their own: their output reports the samples
     * played, but never receives synthesized audio. Only an {@link AlphaSynth} constructed with an own
     * {@link ISynthOutput} pushes its samples into it.
     */
    readonly output: ISynthOutput;

    /**
     * Whether the synthesizer plays the song.
     * @remarks
     * When `false`, no synthesizer plays the song: playback needs no SoundFont or audio device, and the
     * backing track or external media (if any) alone is heard. {@link playOneTimeMidiFile} still plays once a
     * SoundFont is loaded. Changing it during playback keeps the position and the play state.
     *
     * A player of {@link AlphaSynth.createWithPlatformOutput} starts with the value of its
     * {@link PlayerSettings.playerMode}: `true` for `EnabledSynthesizer`, `EnabledAutomatic`,
     * `EnabledBackingTrackWithSynthesizer` and `EnabledExternalMediaWithSynthesizer`, `false` for
     * `EnabledBackingTrack` and `EnabledExternalMedia`.
     * @since 1.10.0
     * @example
     * JavaScript
     * ```js
     * const player = alphaTab.synth.AlphaSynth.createWithPlatformOutput(settings);
     * player.isSynthesizerEnabled = false; // only the media is heard
     * ```
     *
     * @example
     * C#
     * ```cs
     * var player = AlphaSynth.CreateWithPlatformOutput(settings);
     * player.IsSynthesizerEnabled = false;
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val player = AlphaSynth.createWithPlatformOutput(settings)
     * player.isSynthesizerEnabled = false
     * ```
     */
    isSynthesizerEnabled: boolean;

    /**
     * The volume of the synthesizer as percentage (1 = 100 %).
     * @remarks
     * The volume of everything the synthesizer plays (song, metronome, count-in and
     * {@link playOneTimeMidiFile}), multiplied with {@link masterVolume}. Together with {@link mediaVolume} it
     * sets the balance between the synthesizer and the backing track or external media.
     * @defaultValue `1`
     * @since 1.10.0
     * @example
     * JavaScript
     * ```js
     * const player = alphaTab.synth.AlphaSynth.createWithPlatformOutput(settings);
     * player.synthesizerVolume = 0.5;
     * ```
     *
     * @example
     * C#
     * ```cs
     * var player = AlphaSynth.CreateWithPlatformOutput(settings);
     * player.SynthesizerVolume = 0.5;
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val player = AlphaSynth.createWithPlatformOutput(settings)
     * player.synthesizerVolume = 0.5
     * ```
     */
    synthesizerVolume: number;

    /**
     * Whether the backing track or external media takes part in the playback.
     * @remarks
     * When `false`, the player pauses the media, sends it no seeks, rates or play commands and ignores its
     * time; an enabled synthesizer plays the song on its own along the same time axis (the sync points).
     * When set to `true` again, the media is sought to the media time of the current position and started
     * when playing; the position does not jump. Changing it during playback keeps the position and the play
     * state. Without a media it has no effect.
     * @defaultValue `true`
     * @since 1.10.0
     * @example
     * JavaScript
     * ```js
     * const player = alphaTab.synth.AlphaSynth.createWithPlatformOutput(settings);
     * player.isMediaEnabled = false; // the synthesizer plays instead of the media
     * ```
     *
     * @example
     * C#
     * ```cs
     * var player = AlphaSynth.CreateWithPlatformOutput(settings);
     * player.IsMediaEnabled = false;
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val player = AlphaSynth.createWithPlatformOutput(settings)
     * player.isMediaEnabled = false
     * ```
     */
    isMediaEnabled: boolean;

    /**
     * The volume of the backing track or external media as percentage (1 = 100 %).
     * @remarks
     * Applied as `masterVolume` of the backing track output or the `IExternalMediaHandler`, multiplied with
     * {@link masterVolume}. Without a media it has no effect.
     * @defaultValue `1`
     * @since 1.10.0
     * @example
     * JavaScript
     * ```js
     * const player = alphaTab.synth.AlphaSynth.createWithPlatformOutput(settings);
     * player.mediaVolume = 0.5;
     * ```
     *
     * @example
     * C#
     * ```cs
     * var player = AlphaSynth.CreateWithPlatformOutput(settings);
     * player.MediaVolume = 0.5;
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val player = AlphaSynth.createWithPlatformOutput(settings)
     * player.mediaVolume = 0.5
     * ```
     */
    mediaVolume: number;

    /**
     * Loads and lists the output devices the player can play on.
     * @returns The available devices, or an empty list where the platform offers no choice or no
     * permission was granted.
     * @remarks
     * Requests permissions where needed. The devices can be passed to {@link setOutputDevice}. In the web
     * version this relies on experimental APIs that not all browsers offer
     * (https://caniuse.com/mdn-api_audiocontext_sinkid).
     * @since 1.10.0
     * @async
     * @example
     * JavaScript
     * ```js
     * const player = alphaTab.synth.AlphaSynth.createWithPlatformOutput(settings);
     * const devices = await player.enumerateOutputDevices();
     * buildDeviceSelector(devices, async selectedDevice => {
     *   await player.setOutputDevice(selectedDevice);
     * });
     * ```
     *
     * @example
     * C#
     * ```cs
     * var player = AlphaSynth.CreateWithPlatformOutput(settings);
     * var devices = await player.EnumerateOutputDevices();
     * BuildDeviceSelector(devices, async selectedDevice => {
     *   await player.SetOutputDevice(selectedDevice);
     * });
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * fun init() = kotlinx.coroutines.runBlocking {
     *   val player = AlphaSynth.createWithPlatformOutput(settings)
     *   val devices = player.enumerateOutputDevices()
     *   buildDeviceSelector(devices) { selectedDevice ->
     *     launch { player.setOutputDevice(selectedDevice) }
     *   }
     * }
     * ```
     */
    enumerateOutputDevices(): Promise<ISynthOutputDevice[]>;

    /**
     * Changes the output device the player plays on.
     * @param device A device of {@link enumerateOutputDevices}, or `null` for the default device.
     * @remarks
     * The device applies to everything the player plays: the backing track or external media and the
     * synthesizer playing with it. In the web version this relies on experimental APIs that not all browsers
     * offer (https://caniuse.com/mdn-api_audiocontext_sinkid).
     * @since 1.10.0
     * @async
     * @example
     * JavaScript
     * ```js
     * const player = alphaTab.synth.AlphaSynth.createWithPlatformOutput(settings);
     * const devices = await player.enumerateOutputDevices();
     * await player.setOutputDevice(devices[0]);
     * ```
     *
     * @example
     * C#
     * ```cs
     * var player = AlphaSynth.CreateWithPlatformOutput(settings);
     * var devices = await player.EnumerateOutputDevices();
     * await player.SetOutputDevice(devices[0]);
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * fun init() = kotlinx.coroutines.runBlocking {
     *   val player = AlphaSynth.createWithPlatformOutput(settings)
     *   val devices = player.enumerateOutputDevices()
     *   player.setOutputDevice(devices[0])
     * }
     * ```
     */
    setOutputDevice(device: ISynthOutputDevice | null): Promise<void>;

    /**
     * The output device set with {@link setOutputDevice}.
     * @returns The device set with {@link setOutputDevice}, or `null` while the default device is used.
     * @remarks
     * The device the system plays on may change when devices are connected or disconnected (for example a
     * bluetooth headset). In the web version this relies on experimental APIs that not all browsers offer
     * (https://caniuse.com/mdn-api_audiocontext_sinkid).
     * @since 1.10.0
     * @async
     * @example
     * JavaScript
     * ```js
     * const player = alphaTab.synth.AlphaSynth.createWithPlatformOutput(settings);
     * updateOutputDeviceUI(await player.getOutputDevice());
     * ```
     *
     * @example
     * C#
     * ```cs
     * var player = AlphaSynth.CreateWithPlatformOutput(settings);
     * UpdateOutputDeviceUI(await player.GetOutputDevice());
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * fun init() = kotlinx.coroutines.runBlocking {
     *   val player = AlphaSynth.createWithPlatformOutput(settings)
     *   updateOutputDeviceUI(player.getOutputDevice())
     * }
     * ```
     */
    getOutputDevice(): Promise<ISynthOutputDevice | null>;

    /**
     * Creates an audio exporter bound to this player.
     * @returns A new, uninitialised exporter: pass the song to {@link IAudioExporterWorker.initialize}, then render
     * it chunk by chunk.
     * @remarks
     * The caller passes the song and the export options to {@link IAudioExporterWorker.initialize}; the track
     * volumes and transposition pitches of the options are keyed by MIDI channel there. Nothing of the player's
     * playback applies (loaded song, volumes, mute, solo, playback speed, position), and the export never contains
     * the backing track or external media.
     *
     * The player decides where the export renders. A player without media renders on its own synthesis worker or
     * thread and uses its loaded SoundFonts unless {@link AudioExportOptions.soundFonts} is set. A player following
     * a backing track or external media renders on a silent output created for the exporter; without
     * {@link AudioExportOptions.soundFonts} it uses the SoundFonts it keeps for its synthesizer and one-time
     * playback, and the export is silent (with a logged warning) when it keeps none.
     *
     * Each call returns a new exporter. Destroying it releases what it created and does not affect playback.
     * @since 1.10.0
     * @example
     * JavaScript
     * ```js
     * const player = alphaTab.synth.AlphaSynth.createWithPlatformOutput(settings);
     * player.loadSoundFont(soundFontData, false);
     *
     * const exporter = player.createAudioExporter();
     * try {
     *   await exporter.initialize(new alphaTab.synth.AudioExportOptions(), midiFile, [], new Map());
     *   while (true) {
     *     const chunk = await exporter.render(500);
     *     if (chunk === undefined) {
     *       break;
     *     }
     *     appendSamples(chunk.samples);
     *   }
     * } finally {
     *   exporter.destroy();
     * }
     * ```
     *
     * @example
     * C#
     * ```cs
     * var player = AlphaSynth.CreateWithPlatformOutput(settings);
     * player.LoadSoundFont(soundFontData, false);
     *
     * using var exporter = player.CreateAudioExporter();
     * await exporter.Initialize(new AudioExportOptions(), midiFile, new List<BackingTrackSyncPoint>(),
     *     new ValueTypeMap<double, double>());
     * while (await exporter.Render(500) is { } chunk)
     * {
     *     AppendSamples(chunk.Samples);
     * }
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * fun export() = kotlinx.coroutines.runBlocking {
     *   val player = AlphaSynth.createWithPlatformOutput(settings)
     *   player.loadSoundFont(soundFontData, false)
     *
     *   val exporter = player.createAudioExporter()
     *   try {
     *     exporter.initialize(AudioExportOptions(), midiFile, alphaTab.collections.List(), DoubleDoubleMap())
     *     while (true) {
     *       val chunk = exporter.render(500.0) ?: break
     *       appendSamples(chunk.samples)
     *     }
     *   } finally {
     *     exporter.destroy()
     *   }
     * }
     * ```
     */
    createAudioExporter(): IAudioExporterWorker;

    /**
     * Releases the resources {@link playOneTimeMidiFile} keeps between calls.
     * @remarks
     * For a player following a backing track or an external media without the synthesizer this includes the
     * audio output used for one-time playback; with the synthesizer only its one-time synthesizer is
     * released, and the audio output keeps playing the song. A one-time MIDI file that is still sounding may
     * stop. The next {@link playOneTimeMidiFile} creates them again.
     * @since 1.10.0
     * @example
     * JavaScript
     * ```js
     * const player = alphaTab.synth.AlphaSynth.createWithPlatformOutput(settings);
     * player.releaseOneTimeSynthesizer();
     * ```
     *
     * @example
     * C#
     * ```cs
     * var player = AlphaSynth.CreateWithPlatformOutput(settings);
     * player.ReleaseOneTimeSynthesizer();
     * ```
     *
     * @example
     * Kotlin
     * ```kotlin
     * val player = AlphaSynth.createWithPlatformOutput(settings)
     * player.releaseOneTimeSynthesizer()
     * ```
     */
    releaseOneTimeSynthesizer(): void;

    /**
     * Destroys the synthesizer and all related components
     * @since 0.9.6
     */
    destroy(): void;

    /**
     * Starts the playback if possible. A song must be loaded; without a loaded soundfont the playback is silent
     * until one is loaded, and position and played events move as with sound.
     * @returns true if the playback was started, otherwise false. Reasons for not starting can be that the player is not ready or already playing.
     */
    play(): boolean;

    /**
     * Pauses the playback if was running
     */
    pause(): void;

    /**
     * Starts the playback if possible, pauses the playback if was running
     */
    playPause(): void;

    /**
     * Stopps the playback
     */
    stop(): void;

    /**
     * Plays the given midi file once, on top of any ongoing playback. The ongoing playback
     * keeps playing: its state, position and events do not change.
     * @param midi The midi file to play
     */
    playOneTimeMidiFile(midi: MidiFile): void;

    /**
     * Loads a soundfont from the given data. A playing player pauses first when a soundfont is already loaded;
     * the first soundfont joins the playing song at its current position.
     * @param data a byte array to load the data from
     * @param append Whether to fully replace or append the data from the given soundfont.
     */
    loadSoundFont(data: Uint8Array, append: boolean): void;

    /**
     * Resets all loaded soundfonts as if they were not loaded.
     */
    resetSoundFonts(): void;

    /**
     * Loads the given midi file structure.
     * @remarks
     * Also called before the player is {@link ready}: the player keeps the MIDI and loads it once it is ready.
     * @param midi
     */
    loadMidiFile(midi: MidiFile): void;

    /**
     * Loads the synchronization information from the given score (used for backing tracks and external media).
     * @remarks
     * The position stays: a media is sent to the media time of the current position, so a position set in
     * {@link midiLoaded} survives.
     * @param score
     */
    loadBackingTrack(score: Score): void;

    /**
     * Updates the points used to synchronize the backing track with the synthesized audio for correct cursor placement.
     * @remarks
     * While an enabled media plays, it keeps its time and the position moves to the tick of that time on the new
     * sync points. Otherwise the position stays and the media is sent to its new media time.
     * @param syncPoints
     */
    updateSyncPoints(syncPoints: BackingTrackSyncPoint[]): void;

    /**
     * Applies the given transposition pitches to be used during playback.
     * @param transpositionPitches a map defining the transposition pitches for midi channel.
     */
    applyTranspositionPitches(transpositionPitches: Map<number, number>): void;

    /**
     * Sets the transposition pitch of a given channel. This pitch is additionally applied beside the
     * ones applied already via {@link applyTranspositionPitches}.
     * @param channel The channel number
     * @param semitones The number of semitones to apply as pitch offset.
     */
    setChannelTranspositionPitch(channel: number, semitones: number): void;

    /**
     * Sets the mute state of a channel.
     * @param channel The channel number
     * @param mute true if the channel should be muted, otherwise false.
     */
    setChannelMute(channel: number, mute: boolean): void;

    /**
     * Resets the program, balance, mute, solo and the transposition pitches of all channels. The channel volumes stay.
     * @remarks
     * The API object calls it for every new score, before {@link AlphaTabApiBase.scoreLoaded}.
     */
    resetChannelStates(): void;

    /**
     * Gets the solo state of a channel.
     * @param channel The channel number
     * @param solo true if the channel should be played solo, otherwise false.
     */
    setChannelSolo(channel: number, solo: boolean): void;

    /**
     * Gets or sets the current and initial volume of the given channel.
     * @param channel The channel number.
     * @param volume The volume of of the channel (0.0-1.0)
     */
    setChannelVolume(channel: number, volume: number): void;

    /**
     * Sets the MIDI program a channel plays instead of the bank and program of the song.
     * @param channel The channel number.
     * @param program The program (0-127), on a percussion channel the drum kit, or `null` to play as in the song.
     * @remarks
     * It applies from the next note on. {@link resetChannelStates} resets it.
     * @since 1.10.0
     */
    setChannelProgram(channel: number, program: number | null): void;

    /**
     * Sets the balance a channel plays with instead of the one of the song.
     * @param channel The channel number.
     * @param balance The balance (0 = left, 8 = center, 16 = right), or `null` to play as in the song.
     * @remarks
     * Sounding notes move at once. {@link resetChannelStates} resets it.
     * @since 1.10.0
     */
    setChannelBalance(channel: number, balance: number | null): void;

    /**
     * This event is fired when the player is ready to be interacted with.
     */
    readonly ready: IEventEmitter;

    /**
     * This event is fired when all required data for playback is loaded and ready: the song and a soundfont.
     * Playback can start before; it is then silent until the soundfont is loaded.
     */
    readonly readyForPlayback: IEventEmitter;

    /**
     * This event is fired when the playback of the whole song finished.
     * @eventProperty
     */
    readonly finished: IEventEmitter;

    /**
     * This event is fired when the SoundFont needed for playback was loaded.
     * @eventProperty
     */
    readonly soundFontLoaded: IEventEmitter;

    /**
     * This event is fired when the loading of the SoundFont failed.
     * @eventProperty
     */
    readonly soundFontLoadFailed: IEventEmitterOfT<Error>;

    /**
     * This event is fired when the Midi file needed for playback was loaded.
     * @eventProperty
     */
    readonly midiLoaded: IEventEmitterOfT<PositionChangedEventArgs>;

    /**
     * This event is fired when the loading of the Midi file failed.
     * @eventProperty
     */
    readonly midiLoadFailed: IEventEmitterOfT<Error>;

    /**
     * This event is fired when the playback state changed.
     * @eventProperty
     */
    readonly stateChanged: IEventEmitterOfT<PlayerStateChangedEventArgs>;

    /**
     * This event is fired when the current playback position of/ the song changed.
     * @eventProperty
     */
    readonly positionChanged: IEventEmitterOfT<PositionChangedEventArgs>;

    /**
     * The event is fired when certain midi events were sent to the audio output device for playback.
     * @eventProperty
     */
    readonly midiEventsPlayed: IEventEmitterOfT<MidiEventsPlayedEventArgs>;

    /**
     * The event is fired when the playback range within the player was updated.
     * @eventProperty
     */
    readonly playbackRangeChanged: IEventEmitterOfT<PlaybackRangeChangedEventArgs>;
}
