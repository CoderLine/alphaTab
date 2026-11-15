import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { AudioExporterCore } from '@coderline/alphasynth/player/AudioExporterCore';
import { TimelineClockSource } from '@coderline/alphasynth/player/TimelineClockSource';
import { TimelinePlayerOutput } from '@coderline/alphasynth/player/TimelinePlayerOutput';
import type { IEventEmitter, IEventEmitterOfT } from '@coderline/alphatab/EventEmitter';
import type { LogLevel } from '@coderline/alphatab/LogLevel';
import type { MidiEventType } from '@coderline/alphatab/midi/MidiEvent';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import type { Score } from '@coderline/alphatab/model/Score';
import type { BackingTrackSyncPoint, IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import { type AudioExportChunk, AudioExportOptions } from '@coderline/alphatab/synth/IAudioExporter';
import type { ISynthOutput } from '@coderline/alphatab/synth/ISynthOutput';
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

/**
 * This is the main synthesizer component which can be used to
 * play a {@link MidiFile} via a {@link ISynthOutput}.
 *
 * @remarks
 * The synthesizer runs in the thread that uses it. The output is opened in the constructor
 * and the synthesizer is ready once the output fires `ready`; from then on loading and
 * seeking take effect before the call returns (calls made earlier take effect when the
 * output becomes ready). The audio is rendered in the thread in which the output fires
 * `sampleRequest`. Each `sampleRequest` is answered with one call
 * of `addSamples` (an empty array when nothing plays); the frames the output reports
 * through `samplesPlayed` move the playback position. Seeks, stops and pauses call
 * `resetSamples`. The class is not thread-safe.
 * @deprecated Use the player of the alphaTab API (`AlphaTabApi.player`) for playback and
 * `AlphaTabApi.exportAudio` for audio exports.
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
     * Initializes a new instance of the {@link AlphaSynth} class.
     * @param output The output to use for playing the generated samples.
     * @param bufferTimeInMilliseconds The amount of audio, in milliseconds, the output is opened to buffer.
     */
    public constructor(output: ISynthOutput, bufferTimeInMilliseconds: number) {
        this._output = output;
        const sink = new SynthOutputAudioSink(output);
        const renderer = new InProcessSynthPlayerOutput(output.sampleRate, sink, false);
        sink.attach(renderer);
        this._sink = sink;
        const host = new TimelinePlayerOutput(
            TimelineClockSource.Renderer,
            output.sampleRate,
            null,
            () => renderer,
            true
        );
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

    /** @inheritdoc */
    public get output(): ISynthOutput {
        return this._output;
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

    /**
     * Creates a new audio exporter, initialized with the given data.
     * @param options The export options to use.
     * The track volumes and transposition pitches must be keyed by MIDI channel.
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

        for (const [channel, semitones] of options.trackTranspositionPitches) {
            exporter.setChannelTranspositionPitch(channel, semitones);
        }

        for (const [channel, volume] of options.trackVolume) {
            exporter.channelSetMixVolume(channel, volume);
        }

        if (options.soundFonts) {
            for (const f of options.soundFonts!) {
                exporter.loadSoundFont(f);
            }
        } else {
            for (const f of this._soundFonts) {
                exporter.loadSoundFont(f);
            }
        }

        if (options.playbackRange) {
            exporter.limitExport(options.playbackRange);
        }

        exporter.setup();

        return exporter;
    }
}

/**
 * An audio exporter allowing streaming synthesis of audio samples with a fixed configuration.
 * This is the internal synchronous version of the public {@link IAudioExporter}.
 * @deprecated Use {@link IAudioExporter} (`AlphaTabApi.exportAudio`).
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
 * The exporter renders in the calling thread. The settings take effect in {@link setup},
 * which {@link render} calls when it was not called before.
 * @deprecated Use {@link IAudioExporter} (`AlphaTabApi.exportAudio`).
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
     * @param options The export options to use.
     */
    constructor(options: AudioExportOptions) {
        this._options = options;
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
