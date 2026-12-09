import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { Sf2Builder } from 'test/test-helpers/Sf2Builder';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class SampleBoundsHelpers {
    static readonly Rate: number = 44100;

    /** Renders key 60 with full reverb/chorus sends; returns [NaN count, NaN count in the last 0.25 s, zero crossings of the left channel]. */
    static render(buffer: ArrayBuffer, frames: number): Array<number> {
        const synth = new Synthesizer();
        synth.loadSoundBank(buffer);
        synth.controlChange(0, 91, 127);
        synth.controlChange(0, 93, 127);
        synth.noteOn(0, 60, 100);
        const out = new Float32Array(frames * 2);
        synth.synthesize(out);
        let nan = 0;
        let lateNan = 0;
        let zc = 0;
        for (let i = 0; i < out.length; i++) {
            if (Number.isNaN(out[i])) {
                nan++;
                if (i >= out.length - 22050) {
                    lateNan++;
                }
            }
        }
        for (let i = 2; i < out.length; i += 2) {
            if (out[i] >= 0 !== out[i - 2] >= 0) {
                zc++;
            }
        }
        return [nan, lateNan, zc];
    }

    /** Renders key `key` (velocity 127, CC91/93 = 0, CC7 = 127) for `frames` frames; returns the left channel. */
    static renderLeft(buffer: ArrayBuffer, frames: number): Float32Array {
        const synth = new Synthesizer(SampleBoundsHelpers.Rate);
        synth.loadSoundBank(buffer);
        synth.controlChange(0, 91, 0);
        synth.controlChange(0, 93, 0);
        synth.controlChange(0, 7, 127);
        synth.noteOn(0, 60, 127);
        const out = new Float32Array(frames * 2);
        synth.synthesize(out);
        const l = new Float32Array(frames);
        for (let i = 0; i < frames; i++) {
            l[i] = out[2 * i];
        }
        return l;
    }

    static noise(length: number, amplitude: number, seed: number): Int16Array {
        const data = new Int16Array(length);
        let x = seed;
        for (let i = 0; i < length; i++) {
            x = (x * 16807) % 2147483647;
            data[i] = (x % (2 * amplitude + 1)) - amplitude;
        }
        return data;
    }

    static peak(a: Float32Array, from: number, to: number): number {
        let m = 0;
        for (let n = from; n < to; n++) {
            m = Math.max(m, Math.abs(a[n]));
        }
        return m;
    }

    static periodError(a: Float32Array, from: number, to: number, lag: number): number {
        let m = 0;
        for (let n = from; n < to; n++) {
            m = Math.max(m, Math.abs(a[n] - a[n + lag]));
        }
        return m;
    }

    /** A synthesizer with `FluidR3Mono_GM.sf3` loaded and the given presets decoded. */
    static loadFluidR3(banks: Int32Array, programs: Int32Array): Synthesizer {
        const synth = new Synthesizer();
        synth.loadSoundBank(TestData.loadArrayBuffer('test-data/core/FluidR3Mono_GM.sf3'));
        const decoder = new VorbisDecoder();
        for (let i = 0; i < banks.length; i++) {
            const req = new SampleDecodeRequest();
            req.midiBank = banks[i];
            req.midiProgram = programs[i];
            synth.decodeSamples(req, decoder);
        }
        return synth;
    }
}

describe('Sample header bounds sanitisation', () => {
    it('[SPEC-100] shdr dwEnd beyond the smpl pool produces no NaN output', () => {
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(1000, 50), headerEnd: 5000 });
        b.addSimplePreset('EndBeyondPool', 0, 0, s);
        expect(SampleBoundsHelpers.render(b.toArrayBuffer(), 44100)[0]).toBe(0);
    });

    it('[SPEC-100] looping with dwEndloop beyond the smpl pool produces no NaN output', () => {
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(1000, 50), headerLoopEnd: 5000 });
        b.addSimplePreset('LoopBeyondPool', 0, 0, s).gen(54, 1);
        expect(SampleBoundsHelpers.render(b.toArrayBuffer(), 44100)[0]).toBe(0);
    });

    it('[SPEC-100] last sample without the 46 guard points (end == pool size) produces no NaN output', () => {
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(1000, 50), padding: 0 });
        b.addSimplePreset('NoPadding', 0, 0, s);
        // A NaN reaching the reverb/chorus input latches there: the tail is still NaN long after the voice ended.
        const counts = SampleBoundsHelpers.render(b.toArrayBuffer(), 44100);
        const nan = counts[0];
        const lateNan = counts[1];
        expect(lateNan).toBe(0);
        expect(nan).toBe(0);
    });

    it('[SPEC-100] samples referencing an absent smpl chunk produce no NaN output', () => {
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(1000, 50) });
        b.addSimplePreset('NoSmpl', 0, 0, s);
        b.omitChunk('smpl');
        expect(SampleBoundsHelpers.render(b.toArrayBuffer(), 8192)[0]).toBe(0);
    });

    it('[SPEC-110] dwSampleRate 0 is replaced by a practical rate so the sample still advances', () => {
        // SF2 §7.10 p.29: "A value of zero is illegal. ... the nearest practical value should be used."
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(1000, 50), sampleRate: 0 });
        b.addSimplePreset('Rate0', 0, 0, s).gen(54, 1);
        expect(SampleBoundsHelpers.render(b.toArrayBuffer(), 4096)[2]).toBeGreaterThan(10);
    });

    it('[SPEC-1002] loop points outside [dwStart, dwEnd] are clamped to the sample (no foreign data in the loop)', () => {
        // FluidSynth fluid_rvoice.c:182-200 clamps loopstart/loopend into [start, end + 1]; SpessaSynth clamps too.
        // Sample A: noise [0, 1000); sample B: constant 20000 at [1046, 2046). Clamped loops are 992 points long.
        const overEnd: Array<number> = [1100, 1300, 1500];
        for (const le of overEnd) {
            const b = new Sf2Builder();
            const a = b.addSample({
                data: SampleBoundsHelpers.noise(1000, 8000, 3),
                headerLoopStart: 8,
                headerLoopEnd: le
            });
            b.addSample({ data: Sf2Builder.constant(1000, 20000) });
            b.addSimplePreset('OverEnd', 0, 0, a).gen(54, 1);
            const l = SampleBoundsHelpers.renderLeft(b.toArrayBuffer(), 20000);
            const level = SampleBoundsHelpers.peak(l, 3000, 5000);
            expect(SampleBoundsHelpers.periodError(l, 3000, 15000, 992) / level).toBeLessThan(1e-5);
        }
        const beforeStart: Array<number> = [1000, 900, 746];
        for (const ls of beforeStart) {
            const b = new Sf2Builder();
            b.addSample({ data: Sf2Builder.constant(1000, 20000) });
            const s = b.addSample({
                data: SampleBoundsHelpers.noise(1000, 8000, 4),
                headerLoopStart: ls,
                headerLoopEnd: 2038
            });
            b.addSimplePreset('BeforeStart', 0, 0, s).gen(54, 1);
            const l = SampleBoundsHelpers.renderLeft(b.toArrayBuffer(), 20000);
            const level = SampleBoundsHelpers.peak(l, 3000, 5000);
            expect(SampleBoundsHelpers.periodError(l, 3000, 15000, 992) / level).toBeLessThan(1e-5);
        }
    });

    it('shipped FluidR3Mono_GM drum key 97 (sample without guard points) renders finite and leaves other notes audible', () => {
        const synth = SampleBoundsHelpers.loadFluidR3(new Int32Array([128, 128, 0]), new Int32Array([95, 0, 0]));
        synth.controlChange(9, 91, 127);
        synth.controlChange(9, 93, 127);
        synth.programChange(9, 95);
        synth.noteOn(9, 97, 100);
        const first = new Float32Array(3 * SampleBoundsHelpers.Rate * 2);
        synth.synthesize(first);
        synth.noteOn(0, 60, 100);
        const second = new Float32Array(SampleBoundsHelpers.Rate * 2);
        synth.synthesize(second);
        let nonFinite = 0;
        for (let i = 0; i < first.length; i++) {
            if (!Number.isFinite(first[i])) {
                nonFinite++;
            }
        }
        let secondPeak = 0;
        for (let i = 0; i < second.length; i++) {
            if (!Number.isFinite(second[i])) {
                nonFinite++;
            } else {
                secondPeak = Math.max(secondPeak, Math.abs(second[i]));
            }
        }
        expect(nonFinite).toBe(0);
        expect(secondPeak).toBeGreaterThan(0.01);
    });
});
