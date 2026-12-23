import type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
import { WavWriter } from '@coderline/alphasynth/core/audio/WavWriter';
import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { ISynthesizer } from '@coderline/alphasynth/core/playback/ISynthesizer';
import { AudioExporterCore } from '@coderline/alphasynth/player/AudioExporterCore';
import type { AudioExportOptions } from '@coderline/alphasynth/player/AudioExportOptions';
import type { MidiFile } from '@coderline/alphasynth/player/MidiTypes';

/**
 * Optional callback to configure the synthesizer before rendering.
 * Called after the sound bank is loaded and port count is set, but before
 * sequencer playback begins. Use this to apply master volume, effects,
 * tuning, per-channel transpose, etc. so the offline render matches the
 * live playback configuration.
 *
 * @internal
 */
export interface WavExportConfigurator {
    configure(synth: ISynthesizer): void;
}

/**
 * Offline WAV renderer.
 *
 * Iterates {@link AudioExporterCore} chunks into two mono `Float32Array`s and
 * encodes them with {@link WavWriter}. The render loop lives inside the core
 * (shared with the worker-dispatched exporter); this class preserves its
 * external signature for backward compatibility and bridges the legacy
 * `WavExportConfigurator` hook via `AudioExporterCore.synth`.
 *
 * @internal
 */
export class WavExporter {
    /**
     * Per-call render window in samples. Large enough to amortise the per-
     * chunk allocation cost, small enough to keep peak heap usage bounded.
     * ~1 second at 44.1 kHz.
     */
    private static readonly _chunkSamples: number = 44100;

    /**
     * Renders the given MIDI file through the synthesizer and returns the
     * result as a 16-bit PCM WAV file.
     *
     * @param soundFontBuffer  Copy of the SF2/SF3 soundfont bytes (not transferred).
     * @param midiFile         Parsed MIDI file with tick-based events.
     * @param portCount        Number of MIDI ports (each × 16 channels).
     * @param sampleRate       Sample rate in Hz (e.g. 44100).
     * @param configurator     Optional callback to apply master settings before rendering.
     * @param vorbisDecoder    Optional OGG/Vorbis decoder for SF3 support. When provided,
     *                         all presets referenced by the MIDI file are decoded before
     *                         rendering. Without this, SF3 files render as silence.
     * @returns Complete WAV file as a `Uint8Array`.
     */
    render(
        soundFontBuffer: ArrayBuffer,
        midiFile: MidiFile,
        portCount: number,
        sampleRate: number,
        configurator: WavExportConfigurator | null = null,
        vorbisDecoder: IOggVorbisDecoder | null = null
    ): Uint8Array {
        // AudioExportOptions defaults that preserve prior WavExporter behaviour.
        // masterVolume is 14-bit full-scale (16383) so the core's applyOptions
        // does not attenuate; the configurator overrides afterwards.
        // reverbType / chorusType / masterTuning match the Synthesizer
        // constructor's armed state (Hall 2 reverb = 4, Chorus 1 = 0, no master
        // tuning) so programmatic callers get the same audio character as the
        // live synth without supplying a configurator.
        const options: AudioExportOptions = {
            sampleRate: sampleRate,
            masterVolume: 16383,
            metronomeVolume: 0,
            channelVolume: new Map<number, number>(),
            channelProgram: new Map<number, number>(),
            channelPan: new Map<number, number>(),
            channelTransposition: new Map<number, number>(),
            playbackRange: null,
            portCount: portCount,
            soundFontBuffers: [],
            playbackSpeed: 1.0,
            reverbType: 4,
            chorusType: 0,
            masterTuning: 0,
            bankSelectMode: BankSelectMode.Gs,
            syncPoints: []
        };

        const core = new AudioExporterCore(options, vorbisDecoder);
        core.loadSoundBanks([soundFontBuffer]);
        core.loadMidi(
            midiFile.events,
            midiFile.tempoMap,
            midiFile.timeSigMap,
            midiFile.ticksPerBeat,
            midiFile.durationTicks
        );

        // The configurator runs after the options so its master volume, effects
        // and tuning are not overwritten; the first render comes after both.
        core.applyOptions();
        if (configurator !== null) {
            configurator.configure(core.synth);
        }

        const chunks: Array<Float32Array> = [];
        let totalInterleaved = 0;
        for (;;) {
            const chunk = core.render(WavExporter._chunkSamples);
            if (chunk === null) {
                break;
            }
            chunks.push(chunk.samples);
            totalInterleaved += chunk.samples.length;
        }

        const frames = totalInterleaved / 2;
        const left = new Float32Array(frames);
        const right = new Float32Array(frames);
        let pos = 0;
        for (let c = 0; c < chunks.length; c++) {
            const src = chunks[c];
            const srcFrames = src.length / 2;
            for (let i = 0; i < srcFrames; i++) {
                left[pos + i] = src[i * 2];
                right[pos + i] = src[i * 2 + 1];
            }
            pos += srcFrames;
        }

        core.destroy();
        return new WavWriter().encode(left, right, sampleRate);
    }
}
