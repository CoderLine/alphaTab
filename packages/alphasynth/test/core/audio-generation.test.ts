import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

/**
 * End-to-end audio generation tests.
 *
 * These tests verify that the full pipeline — SF2 load → note event → synthesis → audio
 * output — produces correctly pitched, non-silent audio using a real GM soundfont
 * (sonivox.sf2). They complement the unit tests in synthesizer.test.ts by catching bugs
 * that only manifest with real multi-zone SF2 data and non-44100 Hz source samples.
 */
describe('audio generation (sonivox.sf2)', () => {
    const SampleRate = 44100;
    let synth: Synthesizer;

    let loaded = false;

    function ensureLoaded(): void {
        if (loaded) {
            return;
        }
        loaded = true;
        const ab = TestData.loadArrayBuffer('test-data/core/sonivox.sf2');
        synth = new Synthesizer(SampleRate);
        synth.loadSoundBank(ab);
    }

    // ---- helpers ----------------------------------------------------------------

    /**
     * Renders `totalSamples` frames from `synth`, triggering a single note at frame 0
     * and returning the interleaved stereo output as a Float32Array.
     *
     * @param channel  MIDI channel (0-indexed)
     * @param key      MIDI note number
     * @param velocity MIDI velocity
     * @param program  GM program number to switch to before the note
     */
    function renderNote(
        channel: number,
        key: number,
        velocity: number,
        program: number,
        totalSamples: number
    ): Float32Array {
        synth.resetForSeek();
        synth.programChange(channel, program);
        synth.noteOn(channel, key, velocity);

        const scratch = new Float32Array(totalSamples * 2);
        const blockSize = 128;
        for (let offset = 0; offset < totalSamples; offset += blockSize) {
            const count = Math.min(blockSize, totalSamples - offset);
            const block = new Float32Array(count * 2);
            synth.synthesize(block);
            scratch.set(block, offset * 2);
        }
        return scratch;
    }

    /**
     * Extracts a mono (left channel) window from an interleaved stereo buffer,
     * skipping the first `skipFrames` frames.
     */
    function monoWindow(stereo: Float32Array, skipFrames: number): Float32Array {
        const out = new Float32Array(stereo.length / 2 - skipFrames);
        for (let i = 0; i < out.length; i++) {
            out[i] = stereo[(skipFrames + i) * 2];
        }
        return out;
    }

    /**
     * Estimates the dominant pitch of a mono signal via autocorrelation peak detection.
     * Searches periods corresponding to 50–2000 Hz at the given sample rate.
     */
    function detectPitchHz(samples: Float32Array, sampleRate: number): number {
        const minPeriod = Math.floor(sampleRate / 2000);
        const maxPeriod = Math.floor(sampleRate / 50);
        let bestPeriod = minPeriod;
        let bestVal = -Infinity;
        const len = samples.length;
        for (let lag = minPeriod; lag <= maxPeriod; lag++) {
            let acc = 0;
            for (let i = 0; i < len - lag; i++) {
                acc += samples[i] * samples[i + lag];
            }
            if (acc > bestVal) {
                bestVal = acc;
                bestPeriod = lag;
            }
        }
        return sampleRate / bestPeriod;
    }

    /** Maximum absolute value in a buffer. */
    function maxAbs(buf: Float32Array): number {
        let m = 0;
        for (let i = 0; i < buf.length; i++) {
            const v = Math.abs(buf[i]);
            if (v > m) {
                m = v;
            }
        }
        return m;
    }

    /** DFT amplitude at a single frequency — O(N) per call. */
    function dftEnergyAt(samples: Float32Array, freqHz: number, sampleRate: number): number {
        const omega = (2 * Math.PI * freqHz) / sampleRate;
        let re = 0;
        let im = 0;
        for (let i = 0; i < samples.length; i++) {
            re += samples[i] * Math.cos(omega * i);
            im -= samples[i] * Math.sin(omega * i);
        }
        return Math.sqrt(re * re + im * im) / samples.length;
    }

    // ---- tests ------------------------------------------------------------------

    it('produces non-silent output for a basic note (smoke test)', () => {
        ensureLoaded();
        const output = renderNote(0, 60, 100, 0, 4096);
        expect(maxAbs(output)).toBeGreaterThan(0.001);
    });

    it('octave consistency: C5 is 2× the frequency of C4 (program 0, Piano 1)', () => {
        ensureLoaded();
        // Skip the first 4096 frames (attack transient) so the autocorrelation sees the
        // quasi-periodic steady-state portion of the note.
        const Skip = 4096;
        const Total = SampleRate + Skip;

        const c4Stereo = renderNote(0, 60, 100, 0, Total);
        const c5Stereo = renderNote(0, 72, 100, 0, Total);

        const c4Freq = detectPitchHz(monoWindow(c4Stereo, Skip), SampleRate);
        const c5Freq = detectPitchHz(monoWindow(c5Stereo, Skip), SampleRate);

        const ratio = c5Freq / c4Freq;
        expect(ratio).toBeGreaterThan(1.9);
        expect(ratio).toBeLessThan(2.1);
    });

    it('absolute pitch: A4 (note 69) ≈ 440 Hz (program 0, Piano 1)', () => {
        ensureLoaded();
        const Skip = 4096;
        const Total = SampleRate + Skip;

        const output = renderNote(0, 69, 100, 0, Total);
        const freq = detectPitchHz(monoWindow(output, Skip), SampleRate);

        // Allow ±15 Hz (≈ ±58 cents at 440 Hz) — generous enough to tolerate envelope
        // modulation, LFO vibrato build-up, and autocorrelation quantisation error.
        expect(freq).toBeGreaterThan(425);
        expect(freq).toBeLessThan(455);
    });

    it('non-44100 source sample: sampleRateRatio is applied correctly (program 25, note 52)', () => {
        ensureLoaded();
        // sonivox.sf2 Steel-str.Gt zone (keys 0–54) uses a 16000 Hz sample with rootKey=52 (E3).
        // pitchCorrection=+28 is a recording correction embedded in rootCents — it must NOT shift
        // the output pitch. Playing note 52 at the rootKey should produce exactly E3 = 164.81 Hz.
        // The buggy output (pitchCorrection applied twice) was 167.49 Hz.
        const Skip = 4096;
        const Total = SampleRate + Skip;

        const mono = monoWindow(renderNote(0, 52, 100, 25, Total), Skip);
        // With 44100-sample window, resolution = 1 Hz; correct/buggy separation = 2.68 Hz.
        // Threshold of 2.0 is conservative — real ratio for a correctly pitched note is ≫ 2.
        expect(dftEnergyAt(mono, 164.81, SampleRate) / dftEnergyAt(mono, 167.49, SampleRate)).toBeGreaterThan(2.0);
    });

    it('non-44100 source sample: transposition is pitch-accurate (program 25, note 48 = C3)', () => {
        ensureLoaded();
        // Transposing the same 16000 Hz sample (rootKey=52) down 4 semitones to note 48
        // should produce C3 = 130.81 Hz. pitchCorrection=+28 is a recording correction and
        // does not offset the output — the desired MIDI note frequency is played as-is.
        // The buggy output (pitchCorrection applied twice) was 132.93 Hz.
        const Skip = 4096;
        const Total = SampleRate + Skip;

        const mono = monoWindow(renderNote(0, 48, 100, 25, Total), Skip);
        expect(dftEnergyAt(mono, 130.81, SampleRate) / dftEnergyAt(mono, 132.93, SampleRate)).toBeGreaterThan(2.0);
    });

    it('sequential notes have comparable peak amplitudes (documents reverb asymmetry)', () => {
        ensureLoaded();
        // Two back-to-back notes rendered with programmatic NoteOff/NoteOn at the same
        // instant. Note 1 has no reverb tail behind it (delay lines cold); note 2 does.
        // We use a loose ±30% bound to document this known asymmetry, not eliminate it.
        const NoteFrames = SampleRate / 2; // 0.5 s per note
        const ReleaseFrames = 2000;
        const Total = NoteFrames * 2 + ReleaseFrames;

        synth.resetForSeek();
        synth.programChange(0, 25);
        synth.noteOn(0, 48, 100);

        const scratch = new Float32Array(Total * 2);
        const blockSize = 128;

        // Render note 1, then at NOTE_FRAMES trigger note 2
        for (let frame = 0; frame < Total; frame += blockSize) {
            if (frame >= NoteFrames && frame < NoteFrames + blockSize) {
                synth.noteOff(0, 48);
                synth.noteOn(0, 48, 100);
            }
            const count = Math.min(blockSize, Total - frame);
            const block = new Float32Array(count * 2);
            synth.synthesize(block);
            scratch.set(block, frame * 2);
        }

        // Measure peak amplitude in the steady-state window of each note (skip 2048 frames
        // at the start of each note for attack transient).
        const AttackSkip = 2048;
        const Window = NoteFrames - AttackSkip - 1000; // avoid release overlap

        let peak1 = 0;
        const start1 = AttackSkip;
        for (let i = start1; i < start1 + Window; i++) {
            const v = Math.abs(scratch[i * 2]);
            if (v > peak1) {
                peak1 = v;
            }
        }

        let peak2 = 0;
        const start2 = NoteFrames + AttackSkip;
        for (let i = start2; i < start2 + Window; i++) {
            const v = Math.abs(scratch[i * 2]);
            if (v > peak2) {
                peak2 = v;
            }
        }

        // Both notes should produce audible output.
        expect(peak1).toBeGreaterThan(0.001);
        expect(peak2).toBeGreaterThan(0.001);

        // Peaks should be within 30% of each other (documents the known reverb asymmetry).
        const ratio = peak1 > peak2 ? peak1 / peak2 : peak2 / peak1;
        expect(ratio).toBeLessThan(1.3);
    });
});
