import type { AudioExportChunk as SynthAudioExportChunk } from '@coderline/alphasynth/player/AudioExportChunk';
import type { AudioExporter } from '@coderline/alphasynth/player/AudioExporter';
import type { AudioExportOptions as SynthAudioExportOptions } from '@coderline/alphasynth/player/AudioExportOptions';
import type { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import type { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { SynthPlayerAdapter, type ISynthPlayerOutput } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import { SynthMidiConverter } from '@coderline/alphatab/synth/player/SynthMidiConverter';
import type { BackingTrackSyncPoint } from '@coderline/alphatab/synth/IAlphaSynth';
import {
    AudioExportChunk,
    type AudioExportOptions,
    type IAudioExporterWorker
} from '@coderline/alphatab/synth/IAudioExporter';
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
    /** GS reverb and chorus types the live engine selects on reset. */
    private static readonly _defaultReverbType = 4;
    private static readonly _defaultChorusType = 0;

    private readonly _player: SynthPlayer;
    private readonly _ownedOutput: ISynthPlayerOutput | null;
    private _exporter: AudioExporter | null = null;
    private _destroyed = false;

    /**
     * @param player The player whose worker renders the export.
     * @param ownedOutput An output created only for this export, released with the exporter.
     */
    public constructor(player: SynthPlayer, ownedOutput: ISynthPlayerOutput | null) {
        this._player = player;
        this._ownedOutput = ownedOutput;
    }

    public async initialize(
        options: AudioExportOptions,
        midi: MidiFile,
        syncPoints: BackingTrackSyncPoint[],
        transpositionPitches: Map<number, number>
    ): Promise<void> {
        const converted = SynthMidiConverter.fromMidiFile(midi);
        const synthOptions = SynthPlayerAudioExporter.buildOptions(
            options,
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
     * `useSyncPoints`, effects match the live engine defaults, banks are 14-bit
     * as on the live player ({@link SynthPlayerAdapter.BankSelect}).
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
            channelTransposition: transposition,
            playbackRange: range ? { startTick: range.startTick, endTick: range.endTick } : null,
            portCount: midi.portCount,
            soundFontBuffers,
            playbackSpeed: 1,
            reverbType: SynthPlayerAudioExporter._defaultReverbType,
            chorusType: SynthPlayerAudioExporter._defaultChorusType,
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
