import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { AudioExporterCore } from '@coderline/alphasynth/player/AudioExporterCore';
import type { AudioExportOptions } from '@coderline/alphasynth/player/AudioExportOptions';
import type { MidiEvent, MidiFile, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import { WavExporter } from '@coderline/alphasynth/player/WavExporter';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

describe('AudioExporterCore — event dispatch granularity', () => {
    /**
     * AudioExporterCore (which WavExporter wraps) renders in blocks of
     * `_blockSize` samples. Each block calls `sequencer.advance(blockSize)`
     * once, which fires ALL MIDI events whose `samplePosition < blockEnd` at
     * the START of that block. The synthesizer then renders `blockSize`
     * samples including every newly-allocated voice for the ENTIRE block — so
     * a noteOn whose true samplePosition is in the middle (or even at the
     * end) of a block produces audio starting at the block start.
     *
     * For block=1024 at 44.1 kHz, the max dispatch error is 1023 samples ≈
     * 23 ms, which IS audible: a note can start ~23 ms early, producing a
     * visible "pre-note" artifact. Block ≤ 128 keeps the error under 3 ms
     * which is near the edge of perceptual detection; block = 64 (matching
     * the synthesizer's internal ControlBlockSize) makes it inaudible.
     *
     * Measured on a MIDI file whose note at samplePosition 115702 rendered
     * its first full-amplitude oscillation at sample 114688 with block=1024
     * (1014 samples / 23 ms early) and at sample 115720 with block=64
     * (18 samples / 0.4 ms early).
     */
    it('block size is small enough for sample-accurate event dispatch', () => {
        const blockSize = AudioExporterCore._blockSize;
        // At 44.1 kHz, block 128 = ~2.9 ms max dispatch error (edge of
        // perceptual detection). Block 64 = 1.5 ms (inaudible).
        expect(blockSize).toBeLessThanOrEqual(128);
        // Pin the expected value: current implementation uses 64 (matches
        // ControlBlockSize). If this changes intentionally, update the value
        // here and document why.
        expect(blockSize).toBe(64);
    });
});

describe('WavExporter — default reverb regression', () => {
    let sf2: ArrayBuffer;
    let loaded = false;

    function ensureLoaded(): void {
        if (loaded) {
            return;
        }
        loaded = true;
        sf2 = TestData.loadArrayBuffer('test-data/core/sonivox.sf2');
    }

    /**
     * Default-reverb regression guard. `reverbType` is a required field on
     * `AudioExportOptions` and `applyOptions()` forwards it unconditionally —
     * so WavExporter's default options literal dictates the reverb preset,
     * overriding the Synthesizer constructor's armed state.
     *
     * The synth's `_resetCommonState` arms `reverbType=4` (Hall 2). A
     * `reverbType=0` default would silently disable Hall 2 for every caller
     * that doesn't supply a configurator. This test pins the default literal
     * to `reverbType=4`.
     *
     * Note on the enum: `EffectsChain.setReverbType(N)` only DISABLES reverb
     * when N < 0 (sentinel); N in [0..7] selects GS reverb preset 0..7 —
     * with 0 = "Reverb 1" (Room 1), 4 = "Reverb 5" (Hall 2). So a regression
     * where the default flips to `reverbType: 0` does NOT silence reverb,
     * it SWAPS the room character (smaller, shorter room vs large hall).
     * A plain "is reverb louder than no-reverb" test still catches that,
     * because the Room 1 preset and the Hall 2 preset produce different
     * tail energies in the same window.
     *
     * Method: render the same 1.5-second one-note MIDI three ways and
     * measure Int16-scale RMS over a 200 ms window 200 ms past note-off
     * (song time 0.7–0.9 s):
     *   (a) `new WavExporter().render(...)` — relies on WavExporter's
     *       default options (expected: Hall 2, reverbType=4).
     *   (b) `AudioExporterCore` with explicit `reverbType: -1` — reverb
     *       fully disabled (sentinel).
     *   (c) `AudioExporterCore` with explicit `reverbType: 0` — Room 1
     *       (the buggy pre-fix default).
     * Assertions:
     *   (a) RMS is strictly larger than (b) — proves the default enables
     *       reverb at all.
     *   (a) RMS differs from (c) RMS by > 10 % — proves the default is NOT
     *       Room 1 (a drifting default to `reverbType: 0` would collapse
     *       this ratio toward 1.0).
     *
     * Verified by reversion — setting `reverbType: 0` on the WavExporter
     * default options makes (a) ≈ (c) and fails the second assertion.
     */
    it('default options render Hall 2 reverb (not off, not Room 1)', () => {
        ensureLoaded();
        // 3 beats at 120 BPM = 1.5 s. Note-off at tick 480 (beat 1 = 0.5 s).
        const events: Array<MidiEvent> = [
            { ticks: 0, type: 'noteOn', channel: 0, key: 48, velocity: 100 },
            { ticks: 480, type: 'noteOff', channel: 0, key: 48 }
        ];
        const tempoMap: Array<MidiTempoEvent> = [{ ticks: 0, microsecondsPerBeat: 500_000 }];
        const timeSigMap: Array<MidiTimeSigEvent> = [{ ticks: 0, numerator: 4, denominatorPow: 2 }];
        const midi: MidiFile = {
            format: 0,
            ticksPerBeat: 480,
            tempoMap: tempoMap,
            timeSigMap: timeSigMap,
            events: events,
            durationTicks: 480 * 3,
            portCount: 1
        };

        // --- (a) WavExporter default path → parse the WAV back to int16 PCM.
        const wav = new WavExporter().render(sf2.slice(0), midi, 1, 44100);
        expect(wav.length).toBeGreaterThan(44);
        const pcmBytes = wav.length - 44;
        const defaultFrames = pcmBytes / 4;
        expect(defaultFrames).toBeGreaterThanOrEqual(44100 * 1.5);
        const wavView = new DataView(wav.buffer, wav.byteOffset + 44, pcmBytes);
        const defaultRms = WavExporterTestHelpers.rmsInt16Window(wavView, defaultFrames);

        // --- (b) AudioExporterCore with reverbType=-1 (reverb fully off).
        const noReverbRms = WavExporterTestHelpers.renderThenInt16Rms(
            WavExporterTestHelpers.baselineOptions(-1),
            midi,
            sf2
        );

        // --- (c) AudioExporterCore with reverbType=0 (Room 1, the buggy
        // pre-fix default).
        const room1Rms = WavExporterTestHelpers.renderThenInt16Rms(
            WavExporterTestHelpers.baselineOptions(0),
            midi,
            sf2
        );

        // (a) vs (b): reverb ON vs reverb OFF. Hall 2 adds tail energy so
        // the default WAV must be louder than the no-reverb baseline.
        expect(defaultRms).toBeGreaterThan(noReverbRms);

        // (a) vs (c): the default must NOT be Room 1. A drifting default
        // to `reverbType: 0` would make the two values essentially
        // identical (same code path, same parameters). Require > 10 %
        // spread in either direction.
        const ratio = defaultRms / room1Rms;
        expect(Math.abs(ratio - 1)).toBeGreaterThan(0.1);
    });
});

/**
 * Static helpers for the WavExporter tests. Top-level functions/consts are
 * not transpilable to C#/Kotlin; statics on a class lower cleanly.
 *
 * @internal
 */
class WavExporterTestHelpers {
    static baselineOptions(reverbType: number): AudioExportOptions {
        return {
            sampleRate: 44100,
            masterVolume: 16383,
            metronomeVolume: 0,
            channelVolume: new Map<number, number>(),
            channelProgram: new Map<number, number>(),
            channelPan: new Map<number, number>(),
            channelTransposition: new Map<number, number>(),
            playbackRange: null,
            portCount: 1,
            soundFontBuffers: [],
            playbackSpeed: 1.0,
            reverbType: reverbType,
            chorusType: 0,
            masterTuning: 0,
            bankSelectMode: BankSelectMode.Gs,
            syncPoints: []
        };
    }

    /**
     * 200 ms RMS window starting at song time 0.7 s (44.1 kHz).
     * Shared between the default-WAV int16 view and the reverb-off baseline.
     */
    static rmsInt16Window(view: DataView, frames: number): number {
        const windowStart = Math.floor(44100 * 0.7);
        const windowFrames = Math.min(Math.floor(44100 * 0.2), frames - windowStart);
        let sumSq = 0;
        let count = 0;
        for (let i = 0; i < windowFrames; i++) {
            const frameOff = (windowStart + i) * 4;
            const l = view.getInt16(frameOff, true);
            const r = view.getInt16(frameOff + 2, true);
            sumSq += l * l + r * r;
            count += 2;
        }
        return Math.sqrt(sumSq / count);
    }

    /**
     * Render the MIDI via AudioExporterCore with the given options, quantise
     * the interleaved float samples to int16, and return the RMS of the same
     * 0.7–0.9 s window used for the WAV path.
     */
    static renderThenInt16Rms(options: AudioExportOptions, midi: MidiFile, sf2: ArrayBuffer): number {
        const core = new AudioExporterCore(options, null);
        core.loadSoundBanks([sf2.slice(0)]);
        core.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks);
        core.applyOptions();
        const parts: Array<Float32Array> = [];
        let total = 0;
        while (true) {
            const c = core.render(44100);
            if (c === null) {
                break;
            }
            parts.push(c.samples);
            total += c.samples.length;
        }
        core.destroy();
        const frames = total / 2;
        const windowStart = Math.floor(44100 * 0.7);
        const windowFrames = Math.min(Math.floor(44100 * 0.2), frames - windowStart);
        let sumSq = 0;
        let count = 0;
        let partIdx = 0;
        let partStart = 0;
        for (let i = 0; i < windowFrames; i++) {
            const frameIdx = windowStart + i;
            while (partIdx < parts.length && frameIdx - partStart >= parts[partIdx].length / 2) {
                partStart += parts[partIdx].length / 2;
                partIdx++;
            }
            const off = (frameIdx - partStart) * 2;
            const lf = parts[partIdx][off];
            const rf = parts[partIdx][off + 1];
            const l = lf < -1 ? -32768 : lf > 1 ? 32767 : lf < 0 ? (lf * 32768) | 0 : (lf * 32767) | 0;
            const r = rf < -1 ? -32768 : rf > 1 ? 32767 : rf < 0 ? (rf * 32768) | 0 : (rf * 32767) | 0;
            sumSq += l * l + r * r;
            count += 2;
        }
        return Math.sqrt(sumSq / count);
    }
}
