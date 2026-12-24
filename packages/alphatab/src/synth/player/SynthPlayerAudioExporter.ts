import type { AudioExportChunk as SynthAudioExportChunk } from '@coderline/alphasynth/player/AudioExportChunk';
import type { AudioExporter } from '@coderline/alphasynth/player/AudioExporter';
import type { AudioExportOptions as SynthAudioExportOptions } from '@coderline/alphasynth/player/AudioExportOptions';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import { Logger } from '@coderline/alphatab/Logger';
import type { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import type { BackingTrackSyncPoint } from '@coderline/alphatab/synth/IAlphaSynth';
import {
    AudioExportChunk,
    AudioExportOptions,
    type IAudioExporterWorker
} from '@coderline/alphatab/synth/IAudioExporter';
import { SynthMidiConverter } from '@coderline/alphatab/synth/player/SynthMidiConverter';
import { type ISynthPlayerOutput, SynthPlayerAdapter } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import type { ISynthPlayerOutputFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import { SynthConstants } from '@coderline/alphatab/synth/SynthConstants';

/**
 * alphaTab's audio exporter on alphasynth's worker-side `AudioExporter`.
 *
 * Without own sound fonts in the options the export uses the banks loaded into
 * the player's worker. Chunks follow alphaTab's contract: `currentTick` is the
 * tick after the chunk, the end of the song yields `undefined`.
 * @internal
 */
export class SynthPlayerAudioExporter implements IAudioExporterWorker {
    private readonly _player: SynthPlayer;
    private readonly _ownedOutput: ISynthPlayerOutput | null;
    private readonly _defaultSoundFonts: (() => Uint8Array[]) | null;
    private _exporter: AudioExporter | null = null;
    private _destroyed = false;

    /**
     * @param player The player whose worker renders the export.
     * @param ownedOutput An output created only for this export, released with the exporter.
     * @param defaultSoundFonts The sound fonts of an export whose options have none, read when it is
     * initialized; `null` uses the banks loaded into the player's worker.
     */
    public constructor(
        player: SynthPlayer,
        ownedOutput: ISynthPlayerOutput | null,
        defaultSoundFonts: (() => Uint8Array[]) | null = null
    ) {
        this._player = player;
        this._ownedOutput = ownedOutput;
        this._defaultSoundFonts = defaultSoundFonts;
    }

    /**
     * The sample rate of the silent outputs created for audio exports; the export
     * renders at the sample rate of its options.
     */
    public static readonly SilentOutputSampleRate: number = 44100;

    /**
     * An exporter rendering on a synthesis thread of `outputs` created for and released with it.
     * @param defaultSoundFonts See the constructor; without them an export whose options have no sound
     * fonts is silent.
     */
    public static createSilent(
        outputs: ISynthPlayerOutputFactory,
        defaultSoundFonts: (() => Uint8Array[]) | null = null
    ): SynthPlayerAudioExporter {
        const output = outputs.createSilentOutput(SynthPlayerAudioExporter.SilentOutputSampleRate);
        const player = new SynthPlayer();
        player.setBankSelectMode(SynthPlayerAdapter.BankSelect);
        player.connect(output);
        return new SynthPlayerAudioExporter(player, output, defaultSoundFonts);
    }

    /**
     * A copy of `options` exporting with `soundFonts`.
     */
    private static _withSoundFonts(options: AudioExportOptions, soundFonts: Uint8Array[]): AudioExportOptions {
        const copy = new AudioExportOptions();
        copy.soundFonts = soundFonts;
        copy.sampleRate = options.sampleRate;
        copy.useSyncPoints = options.useSyncPoints;
        copy.masterVolume = options.masterVolume;
        copy.metronomeVolume = options.metronomeVolume;
        copy.playbackRange = options.playbackRange;
        copy.trackVolume = options.trackVolume;
        copy.trackProgram = options.trackProgram;
        copy.trackBalance = options.trackBalance;
        copy.trackTranspositionPitches = options.trackTranspositionPitches;
        return copy;
    }

    public async initialize(
        options: AudioExportOptions,
        midi: MidiFile,
        syncPoints: BackingTrackSyncPoint[],
        transpositionPitches: Map<number, number>
    ): Promise<void> {
        let exportOptions = options;
        const defaultSoundFonts = this._defaultSoundFonts;
        if (!options.soundFonts && defaultSoundFonts !== null) {
            const soundFonts = defaultSoundFonts();
            if (soundFonts.length === 0) {
                Logger.warning('AudioExport', 'The audio export is silent: no sound font is loaded');
            }
            exportOptions = SynthPlayerAudioExporter._withSoundFonts(options, soundFonts);
        }
        const converted = SynthMidiConverter.fromMidiFile(midi);
        const synthOptions = SynthPlayerAudioExporter.buildOptions(
            exportOptions,
            converted,
            syncPoints,
            transpositionPitches
        );
        const exporter = await this._player.createAudioExporter(
            synthOptions,
            converted.events,
            converted.tempoMap,
            converted.timeSigMap,
            converted.ticksPerBeat,
            converted.durationTicks
        );
        if (this._destroyed) {
            exporter.destroy();
            return;
        }
        this._exporter = exporter;
    }

    /**
     * Maps alphaTab's export options to alphasynth's: track transpositions are
     * added to the song transposition, sync points are passed only with
     * `useSyncPoints`, the effects and the 14-bit banks are those of the live player
     * ({@link SynthPlayerAdapter.ReverbType}, {@link SynthPlayerAdapter.BankSelect}).
     */
    public static buildOptions(
        options: AudioExportOptions,
        midi: SynthMidiConverter,
        syncPoints: BackingTrackSyncPoint[],
        transpositionPitches: Map<number, number>
    ): SynthAudioExportOptions {
        const transposition = new Map<number, number>();
        for (const [channel, semitones] of transpositionPitches) {
            transposition.set(channel, semitones);
        }
        for (const [channel, semitones] of options.trackTranspositionPitches) {
            transposition.set(channel, (transposition.get(channel) ?? 0) + semitones);
        }
        const channelVolume = new Map<number, number>();
        for (const [channel, volume] of options.trackVolume) {
            channelVolume.set(channel, Math.max(volume, SynthConstants.MinVolume));
        }
        const channelProgram = new Map<number, number>();
        for (const [channel, program] of options.trackProgram) {
            channelProgram.set(channel, SynthPlayerAdapter.toProgram(program));
        }
        const channelPan = new Map<number, number>();
        for (const [channel, balance] of options.trackBalance) {
            channelPan.set(channel, SynthPlayerAdapter.toPan(balance));
        }
        const soundFontBuffers: ArrayBuffer[] = [];
        if (options.soundFonts) {
            for (const f of options.soundFonts) {
                // transferred to the worker, never hand out the caller's memory
                soundFontBuffers.push(f.slice().buffer as ArrayBuffer);
            }
        }
        const range = options.playbackRange;
        return {
            sampleRate: options.sampleRate,
            masterVolume:
                Math.max(options.masterVolume, SynthConstants.MinVolume) * SynthPlayerAdapter.MasterVolumeUnity,
            metronomeVolume: Math.max(options.metronomeVolume, SynthConstants.MinVolume),
            channelVolume,
            channelProgram,
            channelPan,
            channelTransposition: transposition,
            playbackRange: range ? { startTick: range.startTick, endTick: range.endTick } : null,
            portCount: midi.portCount,
            soundFontBuffers,
            playbackSpeed: 1,
            reverbType: SynthPlayerAdapter.ReverbType,
            chorusType: SynthPlayerAdapter.ChorusType,
            masterTuning: 0,
            bankSelectMode: SynthPlayerAdapter.BankSelect,
            syncPoints: options.useSyncPoints ? SynthMidiConverter.convertSyncPoints(syncPoints) : []
        };
    }

    public async render(milliseconds: number): Promise<AudioExportChunk | undefined> {
        const exporter = this._exporter;
        if (!exporter) {
            throw new AlphaTabError(AlphaTabErrorType.General, 'Exporter is not initialized');
        }
        const chunk = await exporter.render(milliseconds);
        return chunk ? SynthPlayerAudioExporter.toChunk(chunk) : undefined;
    }

    /**
     * An alphasynth export chunk as alphaTab chunk: `currentTick` is the tick after the chunk.
     */
    public static toChunk(chunk: SynthAudioExportChunk): AudioExportChunk {
        const result = new AudioExportChunk();
        result.samples = chunk.samples;
        result.currentTime = chunk.currentTimeMs;
        result.endTime = chunk.endTimeMs;
        result.currentTick = chunk.nextTick;
        result.endTick = chunk.endTick;
        return result;
    }

    public destroy(): void {
        if (this._destroyed) {
            return;
        }
        this._destroyed = true;
        this._exporter?.destroy();
        this._exporter = null;
        if (this._ownedOutput) {
            this._player.destroy();
            this._ownedOutput.destroy();
        }
    }

    public [Symbol.dispose](): void {
        this.destroy();
    }
}
