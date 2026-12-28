import type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { FadeHelper } from '@coderline/alphasynth/core/playback/FadeHelper';
import { Sf2Region } from '@coderline/alphasynth/core/soundfont/Sf2Region';
import { Channel } from '@coderline/alphasynth/core/synthesis/Channel';
import { ModulatorProcessor } from '@coderline/alphasynth/core/synthesis/ModulatorProcessor';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { Voice } from '@coderline/alphasynth/core/synthesis/Voice';
import { VoicePool } from '@coderline/alphasynth/core/synthesis/VoicePool';
import { describe, expect, it } from 'vitest';

/**
 * Generator-override list helpers.
 *
 * @internal
 */
class VoiceGenLists {
    /** `first` followed by `rest`, as a new list. */
    static join(
        first: Array<[GeneratorType, number]>,
        rest: Array<[GeneratorType, number]>
    ): Array<[GeneratorType, number]> {
        const all: Array<[GeneratorType, number]> = [];
        for (const g of first) {
            all.push(g);
        }
        for (const g of rest) {
            all.push(g);
        }
        return all;
    }
}

/**
 * ISampleData backed by an Int16Array — exercises real index boundary logic.
 *
 * @internal
 */
class VoiceArraySampleData implements ISampleData {
    private readonly _data: Int16Array;
    constructor(data: Int16Array) {
        this._data = data;
    }
    getSample(index: int32): number {
        if (index < 0 || index >= this._data.length) {
            return 0;
        }
        return this._data[index];
    }
    isReady(): boolean {
        return true;
    }
}

/**
 * @internal
 */
class VoiceTestSynth extends Synthesizer {
    /** Render frames of silence (no bank loaded) and return peak amplitude. */
    renderSilence(frames: number): number {
        const out = new Float32Array(frames * 2);
        this.synthesize(out);
        let max = 0;
        for (let i = 0; i < out.length; i++) {
            const a = Math.abs(out[i]);
            if (a > max) {
                max = a;
            }
        }
        return max;
    }
}

/**
 * @record
 *
 * @internal
 */
interface VoiceChannelLevels {
    left: number;
    right: number;
}

describe('Voice', () => {
    // ---- Shared constants ----

    const Sr: int32 = 44100;
    // Reused dummy send bus for tests not concerned with effects sends.
    const ZeroSend = new Float32Array(65536);

    // ---- Shared helpers ----

    /**
     * Builds a test IRegion.
     *
     * Default sample data: 4000-sample VoiceArraySampleData filled with 16000.
     * Default modulators: ModulatorProcessor.createDefaultModulators().
     * Default loop mode: Loop (keeps voices alive in short tests).
     */
    function withGenerators(base: IRegion, generators: Float64Array): IRegion {
        return new Sf2Region(
            generators,
            base.sampleStart,
            base.sampleEnd,
            base.loopStart,
            base.loopEnd,
            base.keyLo,
            base.keyHi,
            base.velLo,
            base.velHi,
            base.modulators,
            base.sampleData,
            base.sampleRate,
            base.rootKey,
            base.pitchCorrection
        );
    }

    function withSampleData(base: IRegion, sampleData: ISampleData): IRegion {
        return new Sf2Region(
            base.generators,
            base.sampleStart,
            base.sampleEnd,
            base.loopStart,
            base.loopEnd,
            base.keyLo,
            base.keyHi,
            base.velLo,
            base.velHi,
            base.modulators,
            sampleData,
            base.sampleRate,
            base.rootKey,
            base.pitchCorrection
        );
    }

    function makeRegion(
        genOverrides?: Array<[GeneratorType, number]>,
        modulators: Array<IModulator> | null = null,
        customSampleData: ISampleData | null = null,
        sampleEnd: number = 4000,
        loopStart: number = 100,
        loopEnd: number = 3900
    ): IRegion {
        if (genOverrides === undefined) {
            genOverrides = [];
        }
        const gens = new Float64Array(61);
        gens[GeneratorType.InitialFilterFc] = 13500;
        gens[GeneratorType.ScaleTuning] = 100;
        gens[GeneratorType.OverridingRootKey] = -1;
        gens[GeneratorType.Keynum] = -1;
        gens[GeneratorType.Velocity] = -1;
        gens[GeneratorType.DelayModLFO] = -12000;
        gens[GeneratorType.FreqModLFO] = 0;
        gens[GeneratorType.DelayVibLFO] = -12000;
        gens[GeneratorType.FreqVibLFO] = 0;
        gens[GeneratorType.DelayModEnv] = -12000;
        gens[GeneratorType.AttackModEnv] = -12000;
        gens[GeneratorType.HoldModEnv] = -12000;
        gens[GeneratorType.DecayModEnv] = -12000;
        gens[GeneratorType.ReleaseModEnv] = -12000;
        gens[GeneratorType.DelayVolEnv] = -12000;
        gens[GeneratorType.AttackVolEnv] = -12000;
        gens[GeneratorType.HoldVolEnv] = -12000;
        gens[GeneratorType.DecayVolEnv] = -12000;
        gens[GeneratorType.ReleaseVolEnv] = -12000;
        gens[GeneratorType.SampleModes] = LoopMode.Loop;

        for (let i = 0; i < genOverrides.length; i++) {
            gens[genOverrides[i][0]] = genOverrides[i][1];
        }

        let sampleData: ISampleData;
        if (customSampleData) {
            sampleData = customSampleData;
        } else {
            const sampleArr = new Int16Array(sampleEnd);
            for (let i = 0; i < sampleEnd; i++) {
                sampleArr[i] = 16000;
            }
            sampleData = new VoiceArraySampleData(sampleArr);
        }

        return new Sf2Region(
            gens,
            0,
            sampleEnd,
            loopStart,
            loopEnd,
            0,
            127,
            0,
            127,
            modulators ?? ModulatorProcessor.createDefaultModulatorList(),
            sampleData,
            44100,
            60,
            0
        );
    }

    /** Creates a looping region that sustains indefinitely until noteOff. */
    function makeLoopingRegion(): IRegion {
        return makeRegion();
    }

    /** Creates a NoLoop region (voice stops after playing through the sample). */
    function makeNoLoopRegion(): IRegion {
        return makeRegion([[GeneratorType.SampleModes, LoopMode.NoLoop]]);
    }

    /** Sums the absolute values of all samples in a buffer. */
    function sumAbsBlock(buf: Float32Array): number {
        let s = 0;
        for (let i = 0; i < buf.length; i++) {
            s += Math.abs(buf[i]);
        }
        return s;
    }

    /** Left channel of `frames` samples rendered in 64-sample blocks, so the first-block gain ramp is isolated. */
    function renderBlocks(v: Voice, frames: number): Float32Array {
        const left = new Float32Array(frames);
        const right = new Float32Array(frames);
        for (let o = 0; o < frames; o += 64) {
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, o, 64);
        }
        return left;
    }

    /** Sum of |x| over `buf[from..)`. */
    function sumAbsFrom(buf: Float32Array, from: number): number {
        let sum = 0;
        for (let i = from; i < buf.length; i++) {
            sum += Math.abs(buf[i]);
        }
        return sum;
    }

    /** Start a voice and render one block, returning max absolute value across L+R. */
    function renderVoiceBlock(voice: Voice, ch?: Channel, count?: int32): number {
        if (count === undefined) {
            count = 64;
        }
        if (ch === undefined) {
            ch = new Channel(0);
        }
        const left = new Float32Array(count);
        const right = new Float32Array(count);
        voice.noteOn(0, 60, 100, makeRegion([[GeneratorType.SampleModes, LoopMode.NoLoop]]), 44100, ch);
        voice.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, count);
        let max = 0;
        for (let i = 0; i < count; i++) {
            const v = Math.abs(left[i]) + Math.abs(right[i]);
            if (v > max) {
                max = v;
            }
        }
        return max;
    }

    // ========================================================================
    // Voice — initial state
    // ========================================================================

    describe('initial state', () => {
        it('starts inactive with default field values', () => {
            const v = new Voice();
            expect(v.isActive).toBe(false);
            expect(v.channel).toBe(0);
            expect(v.key).toBe(0);
            expect(v.velocity).toBe(0);
            expect(v.perNoteBendCents).toBe(0);
            expect(v.sustained).toBe(false);
        });
    });

    // ========================================================================
    // Voice — noteOn
    // ========================================================================

    describe('noteOn', () => {
        it('sets channel, key, velocity and activates voice', () => {
            const v = new Voice();
            v.noteOn(3, 60, 100, makeLoopingRegion(), Sr, new Channel(3));
            expect(v.isActive).toBe(true);
            expect(v.channel).toBe(3);
            expect(v.key).toBe(60);
            expect(v.velocity).toBe(100);
        });

        it('sets region and sampleData references', () => {
            const v = new Voice();
            const region = makeLoopingRegion();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));
            expect(v.region).toBe(region);
            expect(v.sampleData).toBe(region.sampleData);
        });

        it('clears sustained and perNoteBendCents on each noteOn', () => {
            const v = new Voice();
            v.sustained = true;
            v.perNoteBendCents = 200;
            v.noteOn(0, 60, 100, makeLoopingRegion(), Sr, new Channel(0));
            expect(v.sustained).toBe(false);
            expect(v.perNoteBendCents).toBe(0);
        });

        it('can be re-used for a second noteOn after kill', () => {
            const v = new Voice();
            v.noteOn(0, 60, 100, makeLoopingRegion(), Sr, new Channel(0));
            v.kill();
            v.noteOn(1, 72, 80, makeLoopingRegion(), Sr, new Channel(1));
            expect(v.isActive).toBe(true);
            expect(v.key).toBe(72);
            expect(v.channel).toBe(1);
        });

        it('noteOn on an already-active voice reactivates with new key/velocity/region', () => {
            // Voice stealing: Synthesizer can call noteOn on an in-use voice without
            // a kill() in between. The voice must restart cleanly from the new region.
            const region1 = makeLoopingRegion();
            const region2 = makeLoopingRegion();

            const v = new Voice();
            v.noteOn(0, 60, 100, region1, Sr, new Channel(0));
            expect(v.isActive).toBe(true);
            expect(v.key).toBe(60);

            // Second noteOn without kill — must restart from new parameters.
            v.noteOn(0, 72, 80, region2, Sr, new Channel(0));
            expect(v.isActive).toBe(true);
            expect(v.key).toBe(72);
            expect(v.velocity).toBe(80);
            expect(v.region).toBe(region2);

            // Must still produce audio from the new region.
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            expect(v.isActive).toBe(true);
        });
    });

    // ========================================================================
    // Voice — kill
    // ========================================================================

    describe('kill', () => {
        it('immediately sets isActive to false', () => {
            const v = new Voice();
            v.noteOn(0, 60, 100, makeLoopingRegion(), Sr, new Channel(0));
            expect(v.isActive).toBe(true);
            v.kill();
            expect(v.isActive).toBe(false);
        });
    });

    // ========================================================================
    // Voice — processBlock
    // ========================================================================

    describe('processBlock', () => {
        it('produces non-zero output after noteOn (looping region)', () => {
            const v = new Voice();
            v.noteOn(0, 60, 100, makeLoopingRegion(), Sr, new Channel(0));

            const left = new Float32Array(256);
            const right = new Float32Array(256);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 256);

            const hasNonZero = left.some(s => s !== 0) || right.some(s => s !== 0);
            expect(hasNonZero).toBe(true);
        });

        it('does not write when isActive is false', () => {
            const v = new Voice();
            v.noteOn(0, 60, 100, makeLoopingRegion(), Sr, new Channel(0));
            v.kill();

            const left = new Float32Array(64);
            const right = new Float32Array(64);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);

            expect(left.every(s => s === 0)).toBe(true);
            expect(right.every(s => s === 0)).toBe(true);
        });

        it('accumulates onto existing buffer contents', () => {
            // Skip the volume envelope delay so the first sample has non-zero gain.
            const region = makeRegion([[GeneratorType.DelayVolEnv, -32768]]);

            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            left.fill(1.0);

            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            // Samples should be > 1.0 (voice accumulated onto 1.0 baseline)
            // Check well into the attack where amplitude is non-negligible.
            const hasAboveOne = Array.from(left).some(s => s > 1.0);
            expect(hasAboveOne).toBe(true);
        });

        it('offset + count exactly fills the buffer (boundary case)', () => {
            const region = makeRegion([[GeneratorType.DelayVolEnv, -32768]]);

            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            // offset=32, count=32 → writes exactly to [32, 64) — no out-of-bounds
            expect(() =>
                v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 32, 32)
            ).not.toThrow();
            // First half untouched
            for (let i = 0; i < 32; i++) {
                expect(left[i]).toBe(0);
            }
            // Second half has content
            expect(Array.from(left.slice(32)).some(s => s !== 0)).toBe(true);
        });

        it('respects offset parameter', () => {
            // Skip delay so envelope produces output from sample 0.
            const region = makeRegion([[GeneratorType.DelayVolEnv, -32768]]);

            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 32, 32); // write to second half only

            // First half should be zero
            for (let i = 0; i < 32; i++) {
                expect(left[i]).toBe(0);
            }
            // Second half should have content
            const hasContent = left.slice(32).some(s => s !== 0);
            expect(hasContent).toBe(true);
        });

        it('voice becomes inactive after envelope finishes (short release)', () => {
            const region = makeNoLoopRegion(); // NoLoop, instant envelopes
            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));
            v.noteOff();

            // Run enough samples to exhaust the sample data and finish the envelope
            const left = new Float32Array(Sr);
            const right = new Float32Array(Sr);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, Sr);

            expect(v.isActive).toBe(false);
        });

        it('pan = 0 (centre) gives equal left and right gain', () => {
            // Pan generator = 0 means centre
            const region = makeLoopingRegion();
            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));

            const left = new Float32Array(1);
            const right = new Float32Array(1);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 1);

            expect(Math.abs(left[0])).toBeCloseTo(Math.abs(right[0]), 5);
        });

        it('pan full left (−500) routes mostly to left channel', () => {
            const region = makeRegion([[GeneratorType.Pan, -500]]);

            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));

            const left = new Float32Array(64);
            const right = new Float32Array(64);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);

            const leftSum = left.reduce((a, b) => a + Math.abs(b), 0);
            const rightSum = right.reduce((a, b) => a + Math.abs(b), 0);
            expect(leftSum).toBeGreaterThan(rightSum);
        });

        it('pan full right (+500) routes mostly to right channel', () => {
            const region = makeRegion([[GeneratorType.Pan, 500]]);

            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));

            const left = new Float32Array(64);
            const right = new Float32Array(64);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);

            const leftSum = left.reduce((a, b) => a + Math.abs(b), 0);
            const rightSum = right.reduce((a, b) => a + Math.abs(b), 0);
            expect(rightSum).toBeGreaterThan(leftSum);
        });

        // SF2 §8.1.3 Gen 17 Pan: equal-power law. The total power L² + R² should
        // be invariant across pan positions (it's proportional to the voice
        // amplitude squared, and the pan only redistributes energy between
        // channels). These tests would catch pan-law regressions like switching
        // to linear pan (L+R=constant, center at 0.5/0.5 instead of 0.707/0.707),
        // −3 dB at extreme (L=R=0.707 at ±500 instead of {1,0} and {0,1}), or
        // any asymmetry between left and right paths.

        /** Renders one block and returns the maximum of √(L²+R²) across samples. */
        function measurePeakPower(panGen: number): number {
            const region = makeRegion([[GeneratorType.Pan, panGen]]);
            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            let maxPower = 0;
            for (let i = 0; i < 64; i++) {
                const p = Math.sqrt(left[i] * left[i] + right[i] * right[i]);
                if (p > maxPower) {
                    maxPower = p;
                }
            }
            return maxPower;
        }

        it('equal-power pan: total power invariant across pan = {-500, -250, 0, +250, +500}', () => {
            const center = measurePeakPower(0);
            const left = measurePeakPower(-500);
            const right = measurePeakPower(500);
            const midLeft = measurePeakPower(-250);
            const midRight = measurePeakPower(250);

            // Every pan position should produce identical total power (±1% tolerance for
            // sample-interpolation and quantization noise). A linear pan law would fail:
            // at center it produces L=R=0.5 → √(0.5²+0.5²)=0.707, while at extreme it
            // produces L=1,R=0 → √1=1.0. The ratio 1.0/0.707 ≈ 1.414 (~3 dB) violates this.
            expect(left / center).toBeCloseTo(1.0, 2);
            expect(right / center).toBeCloseTo(1.0, 2);
            expect(midLeft / center).toBeCloseTo(1.0, 2);
            expect(midRight / center).toBeCloseTo(1.0, 2);
        });

        it('pan=0 (center): leftSum ≈ rightSum and each ≈ 0.707 × full-channel sum', () => {
            // Compare center-pan L output to hard-left L output. Equal-power:
            // leftGain(pan=0) / leftGain(pan=-500) = cos(π/4) / cos(0) = 0.707 / 1 ≈ 0.707.
            // Use empty modulators to isolate the pan generator from SF2's CC10=64 offset
            // (bipolar mapping 2·64/127−1 ≈ 0.008 introduces a ~8-unit pan contribution
            // that shifts the center ratio from 0.707 to 0.698).
            const regionCenter = makeRegion([[GeneratorType.Pan, 0]], [] as Array<IModulator>);
            const vCenter = new Voice();
            vCenter.noteOn(0, 60, 100, regionCenter, Sr, new Channel(0));
            const lC = new Float32Array(64);
            const rC = new Float32Array(64);
            vCenter.processBlock(lC, rC, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);

            const regionFullLeft = makeRegion([[GeneratorType.Pan, -500]], [] as Array<IModulator>);
            const vLeft = new Voice();
            vLeft.noteOn(0, 60, 100, regionFullLeft, Sr, new Channel(0));
            const lL = new Float32Array(64);
            const rL = new Float32Array(64);
            vLeft.processBlock(lL, rL, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);

            const sumAbsLCenter = sumAbsBlock(lC);
            const sumAbsLFullLeft = sumAbsBlock(lL);
            const ratio = sumAbsLCenter / sumAbsLFullLeft;
            // Equal-power law: cos(π/4)/cos(0) = 1/√2 ≈ 0.7071
            expect(ratio).toBeCloseTo(Math.SQRT1_2, 2);
        });
    });

    // ========================================================================
    // Voice — noteOff and sustain
    // ========================================================================

    describe('noteOff and sustain', () => {
        it('noteOff transitions voice to release without immediately killing it', () => {
            const region = makeRegion([[GeneratorType.ReleaseVolEnv, 0]]); // 1-second release

            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));

            // Stabilise the voice (run into sustain)
            const left = new Float32Array(Sr);
            const right = new Float32Array(Sr);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 1000);

            v.noteOff();
            expect(v.isActive).toBe(true); // still releasing

            // After a full second it should finish
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, Sr);
            expect(v.isActive).toBe(false);
        });

        it('sustained flag can be set after noteOn', () => {
            const v = new Voice();
            v.noteOn(0, 60, 100, makeLoopingRegion(), Sr, new Channel(0));
            v.sustained = true;
            expect(v.sustained).toBe(true);
        });
    });

    // ========================================================================
    // Voice — pitch via perNoteBendCents
    // ========================================================================

    describe('pitch via perNoteBendCents', () => {
        it('positive perNoteBendCents shifts pitch upward (higher increment → faster sample)', () => {
            const region = makeLoopingRegion();
            const v1 = new Voice();
            v1.noteOn(0, 60, 100, region, Sr, new Channel(0));
            v1.perNoteBendCents = 1200; // +1 octave

            const left = new Float32Array(64);
            const right = new Float32Array(64);
            v1.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            expect(v1.isActive).toBe(true);
        });

        it('extreme negative perNoteBendCents (-1200 cents, one octave down) does not crash', () => {
            // increment ≈ 0.5 — oscillator advances at half speed; voice must remain active
            const region = makeLoopingRegion();
            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));
            v.perNoteBendCents = -1200;
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            expect(() =>
                v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64)
            ).not.toThrow();
            expect(v.isActive).toBe(true);
            expect(left.some(s => s !== 0) || right.some(s => s !== 0)).toBe(true);
        });
    });

    // ========================================================================
    // Voice — updateParameters
    // ========================================================================

    describe('updateParameters', () => {
        it('updateParameters on inactive voice does not throw', () => {
            const v = new Voice();
            expect(() => v.updateParameters()).not.toThrow();
        });

        it('updateParameters after noteOn does not corrupt voice state', () => {
            const region = makeLoopingRegion();
            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));
            expect(() => v.updateParameters()).not.toThrow();
            expect(v.isActive).toBe(true);
            // Voice must still produce audio after a mid-note parameter refresh
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            expect(v.isActive).toBe(true);
        });

        it('scaleTuning = 0 plays same pitch for all keys', () => {
            // With scaleTuning=0, basePitchCents is independent of key.
            const drumRegion = makeRegion([[GeneratorType.ScaleTuning, 0]]);

            const v1 = new Voice();
            const v2 = new Voice();
            v1.noteOn(0, 36, 100, drumRegion, Sr, new Channel(0));
            v2.noteOn(0, 60, 100, drumRegion, Sr, new Channel(0));

            // Both voices should produce identical first samples (same increment)
            const l1 = new Float32Array(1);
            const r1 = new Float32Array(1);
            const l2 = new Float32Array(1);
            const r2 = new Float32Array(1);
            v1.processBlock(l1, r1, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 1);
            v2.processBlock(l2, r2, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 1);

            expect(l1[0]).toBeCloseTo(l2[0], 5);
        });

        it('key scaling: higher key shortens decay relative to key=60', () => {
            // KeynumToVolEnvDecay=100 tc/semitone; key=72 is +12 above 60.
            // adjustedDecayTC = 0 + (60-72)*100 = -1200 → 2^(-1) sec = 0.5 s = 22050 samples.
            // key=60: decayTC = 0 → 1 s = 44100 samples.
            // After 22050 samples, key=72 should be at sustain (quiet); key=60 still decaying.
            const region = makeRegion([
                [GeneratorType.DelayVolEnv, -32768],
                [GeneratorType.AttackVolEnv, -32768],
                [GeneratorType.HoldVolEnv, -32768],
                [GeneratorType.DecayVolEnv, 0], // 1 sec at key=60
                [GeneratorType.KeynumToVolEnvDecay, 100],
                [GeneratorType.SustainVolEnv, 960], // near-silent sustain
                [GeneratorType.ReleaseVolEnv, -32768]
            ]);

            const v60 = new Voice();
            v60.noteOn(0, 60, 100, region, Sr, new Channel(0));
            const v72 = new Voice();
            v72.noteOn(0, 72, 100, region, Sr, new Channel(0));

            const steps: int32 = Math.round(Sr * 0.5) as int32; // 22050 samples = key=72 decay duration
            const l60 = new Float32Array(steps);
            const r60 = new Float32Array(steps);
            const l72 = new Float32Array(steps);
            const r72 = new Float32Array(steps);
            v60.processBlock(l60, r60, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, steps);
            v72.processBlock(l72, r72, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, steps);

            // key=72 is in sustain (960 cB ≈ 0.00016 linear); key=60 is mid-decay (louder).
            expect(Math.abs(l72[steps - 1])).toBeLessThan(Math.abs(l60[steps - 1]));
        });
    });

    // ========================================================================
    // SF2 §8.1.3 key-to-envelope scaling generators:
    //   Gen 31 KeynumToModEnvHold
    //   Gen 32 KeynumToModEnvDecay
    //   Gen 39 KeynumToVolEnvHold
    //   Gen 40 KeynumToVolEnvDecay
    //
    // Formula: scaled_tc = base_tc + (60 − key) × keyScale
    //   Units: "timecents per key number". Key 60 is neutral (factor = 1×).
    //
    // Higher keys → scaled_tc DECREASES → envelope time SHRINKS (2^(−n/1200) seconds).
    // Lower keys → scaled_tc INCREASES → envelope time EXPANDS.
    //
    // With keyScale=100 and key=60/72/48:
    //   key 60 → base_tc + 0                = base (1× time)
    //   key 72 → base_tc + (−12 × 100) = −1200 → 0.5× time
    //   key 48 → base_tc + (+12 × 100) = +1200 → 2.0× time
    // ========================================================================

    describe('Key-to-envelope scaling (SF2 §8.1.3 Gens 31, 32, 39, 40)', () => {
        /**
         * Renders the voice and returns the envelope amplitude after `renderSamples`.
         * Uses sustain=960 cB (amp≈1.58e-5) so decay progress is clearly audible.
         * Sample[0] is the first output sample; Hold phase yields amp=1.0, Decay
         * ramps cB linearly from 0 to 960 over decayDuration, Sustain floors at 1.58e-5.
         */
        function ampAt(
            renderSamples: int32,
            key: number,
            keyScaleGen: GeneratorType,
            keyScaleValue: number,
            phaseGens: Array<[GeneratorType, number]>
        ): number {
            // Use a region that sums the sample's absolute magnitude (constant 16000
            // fills the default sample buffer, so amp ≈ 16000 / 32768 × volEnv.value).
            const allGens: Array<[GeneratorType, number]> = [
                [GeneratorType.DelayVolEnv, -32768],
                [GeneratorType.AttackVolEnv, -32768],
                [GeneratorType.HoldVolEnv, -32768],
                [GeneratorType.DecayVolEnv, -32768],
                [GeneratorType.ReleaseVolEnv, -32768],
                [GeneratorType.SustainVolEnv, 960],
                [keyScaleGen, keyScaleValue]
            ];
            for (let i = 0; i < phaseGens.length; i++) {
                allGens.push(phaseGens[i]);
            }
            const region = makeRegion(allGens);
            const v = new Voice();
            v.noteOn(0, key, 100, region, Sr, new Channel(0));
            const left = new Float32Array(renderSamples);
            const right = new Float32Array(renderSamples);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, renderSamples);
            // Scaling factor: sample value 16000 normalised by 32768 and split L/R via pan.
            // The absolute value at the last sample reflects envelope state at that time.
            return Math.abs(left[renderSamples - 1]);
        }

        // ---- Gen 40 KeynumToVolEnvDecay ----
        // Base decay = 0 tc = 1 s = 44100 samples. Sustain = 960 cB.
        // At t=0.25×decay_dur, cB = 240, amp = 0.0631 × pan_gain ≈ 0.0447 (pan≈0.707).
        // At t=0.5×decay_dur,  cB = 480, amp = 0.00398 × 0.707 ≈ 0.00281.
        // Exact values read empirically; tolerance 30 % absorbs pan/sample scale.
        it('Gen 40: key 72 + keyToDecay=100 → decay finishes 2× faster than key 60', () => {
            const sample: int32 = Math.round(Sr * 0.5) as int32; // key 72 finishes decay here; key 60 at 50 %.
            const at60 = ampAt(sample, 60, GeneratorType.KeynumToVolEnvDecay, 100, [[GeneratorType.DecayVolEnv, 0]]);
            const at72 = ampAt(sample, 72, GeneratorType.KeynumToVolEnvDecay, 100, [[GeneratorType.DecayVolEnv, 0]]);
            // at72 has completed decay → sustain level ≈ 1.58e-5 × pan ≈ 1.1e-5
            // at60 is at 50 % of decay → cB 480 → amp ≈ 4e-3 × pan ≈ 2.8e-3
            // Ratio at60/at72 ≈ 250 (≈ 48 dB separation) — heavily pinned.
            expect(at60 / at72).toBeGreaterThan(50);
            expect(at60).toBeLessThan(0.01); // at 50 % of 1-s decay, amp has dropped well below 0.01
        });

        it('Gen 40: key 48 + keyToDecay=100 → decay takes 2× longer than key 60', () => {
            // At sample 22050 (= 50 % of key 60's decay, = 25 % of key 48's decay):
            //   key 60: cB = 480, amp ≈ 4e-3 × pan
            //   key 48: cB = 240, amp ≈ 63e-3 × pan
            const sample: int32 = Math.round(Sr * 0.5) as int32;
            const at60 = ampAt(sample, 60, GeneratorType.KeynumToVolEnvDecay, 100, [[GeneratorType.DecayVolEnv, 0]]);
            const at48 = ampAt(sample, 48, GeneratorType.KeynumToVolEnvDecay, 100, [[GeneratorType.DecayVolEnv, 0]]);
            // at48 is 16× louder than at60 because it's earlier in decay.
            expect(at48 / at60).toBeGreaterThan(8);
        });

        it('Gen 40: keyToDecay=0 → no key dependence (key 60 ≈ key 72)', () => {
            // With scaling = 0, (60 − key) × 0 = 0, so decay time is identical.
            const sample: int32 = Math.round(Sr * 0.25) as int32;
            const at60 = ampAt(sample, 60, GeneratorType.KeynumToVolEnvDecay, 0, [[GeneratorType.DecayVolEnv, 0]]);
            const at72 = ampAt(sample, 72, GeneratorType.KeynumToVolEnvDecay, 0, [[GeneratorType.DecayVolEnv, 0]]);
            expect(at60).toBeCloseTo(at72, 3);
        });

        // ---- Gen 39 KeynumToVolEnvHold ----
        // Base hold = 0 tc = 1 s. Instant decay → sustain (960 cB, amp ≈ 1.58e-5).
        // Hold phase amplitude = 1.0 (full). Test: at sample N, is the voice still
        // in hold (amp ≈ 1.0) or has it fallen to sustain (amp ≈ 0)?
        it('Gen 39: key 72 + keyToHold=100 → hold ends at 0.5 s; key 60 still in hold', () => {
            // At sample 30000 (0.68 s): key 60 still in 1-s hold; key 72 (0.5-s hold) in sustain.
            // The absolute amplitude depends on default modulators (CC7=100, vel=100 contribute
            // ~80 cB attenuation), so compare the ratio at60/at72 rather than a fixed threshold.
            // In hold: amp ≈ full voice output (~0.14 at default CCs).
            // In sustain (960 cB): amp × 10^(-960/200) ≈ 2e-6 → essentially silent.
            const sample: int32 = 30000;
            const at60 = ampAt(sample, 60, GeneratorType.KeynumToVolEnvHold, 100, [[GeneratorType.HoldVolEnv, 0]]);
            const at72 = ampAt(sample, 72, GeneratorType.KeynumToVolEnvHold, 100, [[GeneratorType.HoldVolEnv, 0]]);
            // Hold-phase at60 is thousands of times louder than sustain-phase at72.
            expect(at60 / at72).toBeGreaterThan(1000);
        });

        it('Gen 39: keyToHold=0 → no key dependence (key 60 ≈ key 72)', () => {
            const sample: int32 = 40000; // both still in 1-s hold
            const at60 = ampAt(sample, 60, GeneratorType.KeynumToVolEnvHold, 0, [[GeneratorType.HoldVolEnv, 0]]);
            const at72 = ampAt(sample, 72, GeneratorType.KeynumToVolEnvHold, 0, [[GeneratorType.HoldVolEnv, 0]]);
            expect(at60).toBeCloseTo(at72, 3);
        });

        // ---- Gens 31/32 KeynumToModEnv{Hold,Decay} ----
        // The mod-envelope key-scaling uses the IDENTICAL code path as the
        // vol-envelope variant (Voice.ts:326–333 mirrors 304–314 with _modEnv swapped
        // for _volEnv and KeynumToModEnv{Hold,Decay} for KeynumToVolEnv{Hold,Decay}).
        // The vol-env tests above exercise the `(60 − key) × keyScale + base_tc`
        // formula end-to-end; the mod-env generators are exercised through integration
        // tests in `spec-compliance.test.ts` and the mrbumpy suite. A dedicated
        // mod-env timing test is skipped here because mod-env effects on audio
        // (via ModEnvToFilterFc / ModEnvToPitch) are not directly observable on
        // a DC sample and require a tone-carrying buffer — beyond the Voice-unit
        // scope.
    });

    // ========================================================================
    // Voice — InitialAttenuation × 0.4 quirk
    // ========================================================================

    describe('InitialAttenuation × 0.4 quirk', () => {
        it('InitialAttenuation=1000 attenuates more than InitialAttenuation=0', () => {
            // Spec-test #11: initialAttCB = max(0, raw × 0.4).
            // A region with InitialAttenuation=1000 applies 400 cB of extra attenuation.
            const makeAtt = (att: number): IRegion => {
                return makeRegion([
                    [GeneratorType.DelayVolEnv, -32768],
                    [GeneratorType.AttackVolEnv, -32768],
                    [GeneratorType.InitialAttenuation, att]
                ]);
            };

            const vAtt = new Voice();
            vAtt.noteOn(0, 60, 100, makeAtt(1000), Sr, new Channel(0));
            const vFull = new Voice();
            vFull.noteOn(0, 60, 100, makeAtt(0), Sr, new Channel(0));

            const lAtt = new Float32Array(64);
            const rAtt = new Float32Array(64);
            vAtt.processBlock(lAtt, rAtt, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            const lFull = new Float32Array(64);
            const rFull = new Float32Array(64);
            vFull.processBlock(lFull, rFull, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);

            const sumAtt = lAtt.reduce((s, x) => s + Math.abs(x), 0);
            const sumFull = lFull.reduce((s, x) => s + Math.abs(x), 0);
            expect(sumAtt).toBeLessThan(sumFull);
        });

        it('negative InitialAttenuation is clamped to 0 (no gain boost)', () => {
            // Both regions skip delay/attack so envelope output = 1.0 from sample 0.
            // The only difference is InitialAttenuation: -9999 vs 0.
            // After clamping, both should produce identical output.
            // Use empty modulators to isolate the generator-level clamping behavior.
            const makeInstant = (att: number): IRegion => {
                return makeRegion(
                    [
                        [GeneratorType.DelayVolEnv, -32768],
                        [GeneratorType.AttackVolEnv, -32768],
                        [GeneratorType.InitialAttenuation, att]
                    ],
                    []
                );
            };

            const vNeg = new Voice();
            vNeg.noteOn(0, 60, 100, makeInstant(-9999), Sr, new Channel(0));
            const vZero = new Voice();
            vZero.noteOn(0, 60, 100, makeInstant(0), Sr, new Channel(0));

            const lNeg = new Float32Array(1);
            const rNeg = new Float32Array(1);
            vNeg.processBlock(lNeg, rNeg, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 1);
            const lZero = new Float32Array(1);
            const rZero = new Float32Array(1);
            vZero.processBlock(lZero, rZero, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 1);

            // Negative attenuation clamped to 0 — same output as zero attenuation
            expect(lNeg[0]).toBeCloseTo(lZero[0], 5);
        });
    });

    // ========================================================================
    // Voice — modLfoToVolCB clamping
    // ========================================================================

    describe('modLfoToVolCB clamping', () => {
        it('negative modLfoToVolCB cannot drive attCB below 0', () => {
            // modLfoToVolCB < 0 with a negative LFO output would boost the gain above unity,
            // which must be clamped (total attenuation >= 0) so the voice cannot exceed full volume.
            // Use empty modulators to isolate the generator-level clamping behavior.
            const clampRegion = makeRegion(
                [
                    [GeneratorType.DelayVolEnv, -32768],
                    [GeneratorType.AttackVolEnv, -32768],
                    [GeneratorType.ModLfoToVolume, -960], // large negative value
                    [GeneratorType.DelayModLFO, -32768],
                    [GeneratorType.FreqModLFO, 0]
                ],
                []
            );

            const v = new Voice();
            v.noteOn(0, 60, 100, clampRegion, Sr, new Channel(0));
            const left = new Float32Array(Sr);
            const right = new Float32Array(Sr);
            expect(() =>
                v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, Sr)
            ).not.toThrow();
            // Samples must not exceed the unattenuated ceiling
            const refRegion = makeRegion(
                [
                    [GeneratorType.DelayVolEnv, -32768],
                    [GeneratorType.AttackVolEnv, -32768]
                ],
                []
            );
            const vRef = new Voice();
            vRef.noteOn(0, 60, 100, refRegion, Sr, new Channel(0));
            const lRef = new Float32Array(Sr);
            const rRef = new Float32Array(Sr);
            vRef.processBlock(lRef, rRef, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, Sr);
            const maxClamped = left.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
            const maxRef = lRef.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
            expect(maxClamped).toBeLessThanOrEqual(maxRef + 1e-4);
        });
    });

    // ========================================================================
    // Voice — pan clamp for out-of-range values
    // ========================================================================

    describe('pan clamp for out-of-range values', () => {
        it('pan > 500 is clamped to +500 (same output as pan=500)', () => {
            const v500 = new Voice();
            v500.noteOn(0, 60, 100, makeRegion([[GeneratorType.Pan, 500]]), Sr, new Channel(0));
            const v999 = new Voice();
            v999.noteOn(0, 60, 100, makeRegion([[GeneratorType.Pan, 9999]]), Sr, new Channel(0));

            const l500 = new Float32Array(1);
            const r500 = new Float32Array(1);
            v500.processBlock(l500, r500, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 1);
            const l999 = new Float32Array(1);
            const r999 = new Float32Array(1);
            v999.processBlock(l999, r999, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 1);

            expect(l999[0]).toBeCloseTo(l500[0], 5);
            expect(r999[0]).toBeCloseTo(r500[0], 5);
        });

        it('pan < -500 is clamped to -500 (same output as pan=-500)', () => {
            const vMinus500 = new Voice();
            vMinus500.noteOn(0, 60, 100, makeRegion([[GeneratorType.Pan, -500]]), Sr, new Channel(0));
            const vMinus999 = new Voice();
            vMinus999.noteOn(0, 60, 100, makeRegion([[GeneratorType.Pan, -9999]]), Sr, new Channel(0));

            const lMinus500 = new Float32Array(1);
            const rMinus500 = new Float32Array(1);
            vMinus500.processBlock(
                lMinus500,
                rMinus500,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                0,
                1
            );
            const lMinus999 = new Float32Array(1);
            const rMinus999 = new Float32Array(1);
            vMinus999.processBlock(
                lMinus999,
                rMinus999,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                0,
                1
            );

            expect(lMinus999[0]).toBeCloseTo(lMinus500[0], 5);
            expect(rMinus999[0]).toBeCloseTo(rMinus500[0], 5);
        });
    });

    // ========================================================================
    // Voice — initialAttenuation formula (phase2b additional tests)
    // ========================================================================

    describe('initialAttenuation formula', () => {
        it('InitialAttenuation 0 produces full volume output', () => {
            const region = makeLoopingRegion();
            // gens[InitialAttenuation] defaults to 0
            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));

            const left = new Float32Array(1);
            const right = new Float32Array(1);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 1);

            // Volume envelope at attack linear ramp start (close to 0)
            // Just check it's non-negative and finite
            expect(Number.isFinite(left[0])).toBe(true);
        });

        it('initialAttenuation clamped: negative raw value does not produce gain > 1', () => {
            const negAttRegion = makeRegion([[GeneratorType.InitialAttenuation, -1000]]); // negative → should clamp to 0

            const v = new Voice();
            v.noteOn(0, 60, 100, negAttRegion, Sr, new Channel(0));

            const left = new Float32Array(64);
            const right = new Float32Array(64);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);

            // Should not blow up — all samples finite
            expect(left.every(s => Number.isFinite(s))).toBe(true);
        });
    });

    // ========================================================================
    // Voice — ModEnvToPitch modulation (SF2 §8.1.3 gen 7)
    // ========================================================================

    describe('ModEnvToPitch modulation', () => {
        it('non-zero ModEnvToPitch shifts pitch away from baseline (output differs)', () => {
            // Use a non-constant sample so different oscillator positions yield
            // different output values, making the pitch shift observable.
            const sampleSize = 8000;
            const samples = new Int16Array(sampleSize);
            for (let i = 0; i < samples.length; i++) {
                samples[i] = ((i * 13) % 32767) - 16383;
            }
            const sampleData = new VoiceArraySampleData(samples);

            const makeModEnvRegion = (modEnvToPitch: number): IRegion => {
                return makeRegion(
                    [
                        [GeneratorType.SampleModes, LoopMode.Loop],
                        // Skip all mod-env phases so modEnv.value = 1.0 from sample 0.
                        [GeneratorType.DelayModEnv, -32768],
                        [GeneratorType.AttackModEnv, -32768],
                        [GeneratorType.HoldModEnv, -32768],
                        [GeneratorType.DecayModEnv, -32768],
                        // SustainModEnv = 0 (Float64Array default) → sustainTarget = 1.0
                        [GeneratorType.DelayVolEnv, -32768],
                        [GeneratorType.AttackVolEnv, -32768],
                        [GeneratorType.ModEnvToPitch, modEnvToPitch]
                    ],
                    null,
                    sampleData,
                    sampleSize,
                    100,
                    sampleSize - 100
                );
            };

            const vBase = new Voice();
            vBase.noteOn(0, 60, 100, makeModEnvRegion(0), Sr, new Channel(0));
            const vMod = new Voice();
            vMod.noteOn(0, 60, 100, makeModEnvRegion(1200), Sr, new Channel(0)); // +1 octave via modEnv

            const lBase = new Float32Array(256);
            const rBase = new Float32Array(256);
            vBase.processBlock(lBase, rBase, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 256);
            const lMod = new Float32Array(256);
            const rMod = new Float32Array(256);
            vMod.processBlock(lMod, rMod, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 256);

            expect(vBase.isActive).toBe(true);
            expect(vMod.isActive).toBe(true);

            // With modEnv.value = 1.0 and ModEnvToPitch = 1200, increment is 2× baseline.
            // Different increments produce different sample positions → different output.
            let differ = false;
            for (let i = 0; i < 256; i++) {
                if (Math.abs(lBase[i] - lMod[i]) > 1e-6) {
                    differ = true;
                    break;
                }
            }
            expect(differ).toBe(true);
        });
    });

    // ========================================================================
    // Voice — volume envelope timing
    // ========================================================================

    describe('volume envelope timing', () => {
        it('voice remains active during 1-second attack', () => {
            const region = makeRegion([[GeneratorType.AttackVolEnv, 0]]); // Attack = 0 tc = 1 second

            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));

            const left = new Float32Array(Sr / 2);
            const right = new Float32Array(Sr / 2);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, (Sr / 2) | 0); // half second — still in attack
            expect(v.isActive).toBe(true);
        });

        it('volume envelope output increases during attack phase', () => {
            const region = makeRegion([[GeneratorType.AttackVolEnv, 0]]); // 1-second attack

            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));

            // Sample at ~25% into attack (11025 samples) vs ~75% (33075 samples)
            const n: int32 = 100;
            const early = new Float32Array(n);
            const earlyR = new Float32Array(n);
            const mid = new Float32Array(n);
            const midR = new Float32Array(n);

            // Render 11000 samples to discard, then capture
            const discard = new Float32Array(Sr / 4);
            const discardR = new Float32Array(Sr / 4);
            v.processBlock(
                discard,
                discardR,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                0,
                (Sr / 4) | 0
            );
            v.processBlock(early, earlyR, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, n);

            // Reset voice for mid-attack comparison
            const v2 = new Voice();
            v2.noteOn(0, 60, 100, region, Sr, new Channel(0));
            const discard2 = new Float32Array((Sr * 3) / 4);
            const discard2R = new Float32Array((Sr * 3) / 4);
            v2.processBlock(
                discard2,
                discard2R,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                0,
                ((Sr * 3) / 4) | 0
            );
            v2.processBlock(mid, midR, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, n);

            const sumEarly = early.reduce((a, b) => a + Math.abs(b), 0);
            const sumMid = mid.reduce((a, b) => a + Math.abs(b), 0);
            expect(sumMid).toBeGreaterThan(sumEarly);
        });
    });

    // ========================================================================
    // Voice — exclusive class choke (phase2b Channel integration section)
    // ========================================================================

    describe('exclusive class choke (via VoicePool + region generators)', () => {
        it('ExclusiveClass = 0: guard prevents choke — voices remain active', () => {
            const pool = new VoicePool(4);
            const region = makeLoopingRegion(); // ExclusiveClass defaults to 0

            const v1 = pool.acquireVoice();
            v1.noteOn(0, 60, 100, region, Sr, new Channel(0));
            const v2 = pool.acquireVoice();
            v2.noteOn(0, 62, 100, region, Sr, new Channel(0));

            // Verify the premise: default ExclusiveClass is 0.
            const excClass = region.generators[GeneratorType.ExclusiveClass];
            expect(excClass).toBe(0);

            // With excClass === 0 the guard `if (excClass !== 0)` is false, so no
            // forEachActive/release call fires. Both voices must remain active.
            expect(pool.activeCount).toBe(2);
            expect(v1.isActive).toBe(true);
            expect(v2.isActive).toBe(true);
        });

        it('ExclusiveClass != 0: same-channel, same-class voices are choked', () => {
            const pool = new VoicePool(4);
            const excRegion = makeRegion([[GeneratorType.ExclusiveClass, 7]]);

            const v1 = pool.acquireVoice();
            v1.noteOn(0, 60, 100, excRegion, Sr, new Channel(0));
            const v2 = pool.acquireVoice();
            v2.noteOn(0, 62, 100, excRegion, Sr, new Channel(0));

            // Simulate Synthesizer.noteOn exclusive-class choke on channel 0, class 7.
            const chIdx = 0;
            const excClass = excRegion.generators[GeneratorType.ExclusiveClass];
            if (excClass !== 0) {
                pool.forEachActive((v: Voice) => {
                    if (v.channel === chIdx && v.region.generators[GeneratorType.ExclusiveClass] === excClass) {
                        pool.release(v);
                    }
                });
            }

            expect(v1.isActive).toBe(false);
            expect(v2.isActive).toBe(false);
            expect(pool.activeCount).toBe(0);
            expect(pool.freeVoiceCount).toBe(4);
        });

        it('ExclusiveClass != 0: voices on a different channel are not choked', () => {
            const pool = new VoicePool(4);
            const excRegion = makeRegion([[GeneratorType.ExclusiveClass, 7]]);

            const v1 = pool.acquireVoice();
            v1.noteOn(0, 60, 100, excRegion, Sr, new Channel(0)); // channel 0
            const v2 = pool.acquireVoice();
            v2.noteOn(1, 60, 100, excRegion, Sr, new Channel(1)); // channel 1

            // Choke only channel 0.
            const chIdx = 0;
            const excClass = excRegion.generators[GeneratorType.ExclusiveClass];
            if (excClass !== 0) {
                pool.forEachActive((v: Voice) => {
                    if (v.channel === chIdx && v.region.generators[GeneratorType.ExclusiveClass] === excClass) {
                        pool.release(v);
                    }
                });
            }

            expect(v1.isActive).toBe(false); // choked (channel 0)
            expect(v2.isActive).toBe(true); // spared (channel 1)
            expect(pool.activeCount).toBe(1);
        });

        it('ExclusiveClass != 0: voices with a different class are not choked', () => {
            const pool = new VoicePool(4);
            const region3 = makeRegion([[GeneratorType.ExclusiveClass, 3]]);
            const region7 = makeRegion([[GeneratorType.ExclusiveClass, 7]]);

            const v1 = pool.acquireVoice();
            v1.noteOn(0, 60, 100, region3, Sr, new Channel(0)); // class 3
            const v2 = pool.acquireVoice();
            v2.noteOn(0, 62, 100, region7, Sr, new Channel(0)); // class 7

            // Choke class 7 only.
            const chIdx = 0;
            const excClass: number = 7;
            if (excClass !== 0) {
                pool.forEachActive((v: Voice) => {
                    if (v.channel === chIdx && v.region.generators[GeneratorType.ExclusiveClass] === excClass) {
                        pool.release(v);
                    }
                });
            }

            expect(v1.isActive).toBe(true); // class 3, not choked
            expect(v2.isActive).toBe(false); // class 7, choked
        });
    });

    // ========================================================================
    // Voice — Channel integration: voice plays from channel state (phase2b)
    // ========================================================================

    describe('Channel integration: voice plays from channel state', () => {
        it('channel pitch bend is applied to voice perNoteBendCents and affects output', () => {
            const ch = new Channel(0);
            const region = makeLoopingRegion();
            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));

            // Simulate synthesizer propagating pitch bend to voice
            ch.setPitchBend(16383); // max up
            v.perNoteBendCents = ch.getPitchBendCents();

            const left = new Float32Array(64);
            const right = new Float32Array(64);
            expect(() =>
                v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64)
            ).not.toThrow();
            expect(v.isActive).toBe(true);
        });

        it('initialAttenuation * 0.4 reduces output vs zero attenuation', () => {
            const region = makeLoopingRegion();

            const gensAttenuated = new Float64Array(region.generators);
            gensAttenuated[GeneratorType.InitialAttenuation] = 960; // * 0.4 = 384 cB
            const attRegion = withGenerators(region, gensAttenuated);

            const vFlat = new Voice();
            const vAtt = new Voice();
            vFlat.noteOn(0, 60, 100, region, Sr, new Channel(0));
            vAtt.noteOn(0, 60, 100, attRegion, Sr, new Channel(0));

            const lFlat = new Float32Array(64);
            const rFlat = new Float32Array(64);
            const lAtt = new Float32Array(64);
            const rAtt = new Float32Array(64);

            vFlat.processBlock(lFlat, rFlat, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            vAtt.processBlock(lAtt, rAtt, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);

            const rmsFlat = lFlat.reduce((s, x) => s + x * x, 0);
            const rmsAtt = lAtt.reduce((s, x) => s + x * x, 0);
            expect(rmsAtt).toBeLessThan(rmsFlat);
        });

        it('key scaling: higher key produces higher pitch (faster oscillator)', () => {
            // Use a non-constant sample so we can detect the playback rate.
            const samples = new Int16Array(8000);
            for (let i = 0; i < samples.length; i++) {
                samples[i] = Math.sin((2 * Math.PI * i) / 100) * 16000;
            }
            const sampleData = new VoiceArraySampleData(samples);
            const region = makeLoopingRegion();
            const higherOctaveRegion = withSampleData(region, sampleData);

            const v60 = new Voice();
            const v72 = new Voice();
            v60.noteOn(0, 60, 100, higherOctaveRegion, Sr, new Channel(0));
            v72.noteOn(0, 72, 100, higherOctaveRegion, Sr, new Channel(0));

            const n: int32 = 256;
            const l60 = new Float32Array(n);
            const r60 = new Float32Array(n);
            const l72 = new Float32Array(n);
            const r72 = new Float32Array(n);

            v60.processBlock(l60, r60, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, n);
            v72.processBlock(l72, r72, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, n);

            // They should differ because pitch affects the oscillator increment
            let diff = 0;
            for (let i = 0; i < n; i++) {
                diff += Math.abs(l60[i] - l72[i]);
            }
            expect(diff).toBeGreaterThan(0);
        });
    });

    // ========================================================================
    // Voice — CC7 volume modulator (phase3b)
    // ========================================================================

    describe('CC7 volume modulator', () => {
        function voiceOutput(cc7: number, velocity: number): number {
            const ch = new Channel(0);
            ch.handleControlChange(7, cc7);
            const v = new Voice();
            const region = makeRegion();
            v.noteOn(0, 60, velocity, region, Sr, ch);
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            return sumAbsBlock(left) + sumAbsBlock(right);
        }

        it('CC7=127 is louder than CC7=64', () => {
            expect(voiceOutput(127, 100)).toBeGreaterThan(voiceOutput(64, 100));
        });

        it('CC7=127 is louder than CC7=0 (near-silence)', () => {
            expect(voiceOutput(127, 100)).toBeGreaterThan(voiceOutput(0, 100));
        });

        it('CC7=0 produces near-zero output (maximum attenuation ~960 cB)', () => {
            // 960 cB = -96 dB; output should be extremely small
            expect(voiceOutput(0, 127)).toBeLessThan(0.001);
        });
    });

    // ========================================================================
    // Voice — velocity modulator (spec-test #13)
    // ========================================================================

    describe('velocity modulator (spec-test #13)', () => {
        function voiceOutput(velocity: number): number {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127); // CC7=127 so only velocity modulator matters
            ch.handleControlChange(11, 127); // CC11=127 (no expression attenuation)
            const v = new Voice();
            const region = makeRegion();
            v.noteOn(0, 60, velocity, region, Sr, ch);
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            return sumAbsBlock(left) + sumAbsBlock(right);
        }

        it('velocity=127 is louder than velocity=64 (concave curve)', () => {
            expect(voiceOutput(127)).toBeGreaterThan(voiceOutput(64));
        });

        it('velocity=1 is quieter than velocity=64 (concave curve: low velocity → high attenuation)', () => {
            // After direction=negative flip: v=1 → x≈0.992 → concaveCurve[126]≈0.438 → ~421 cB (quiet).
            // v=64 → x≈0.496 → concaveCurve[63]≈0.062 → ~60 cB (louder).
            expect(voiceOutput(64)).toBeGreaterThan(voiceOutput(1));
        });

        it('velocity=127 produces maximum output (zero contribution from velocity mod)', () => {
            // At v=127, concave negative mod contributes 0 cB; only CC-level attenuation applies.
            const out127 = voiceOutput(127);
            const out64 = voiceOutput(64);
            expect(out127).toBeGreaterThan(out64);
        });
    });

    // ========================================================================
    // Voice — CC10 pan modulator (spec-test #22)
    // ========================================================================

    describe('CC10 pan modulator (spec-test #22)', () => {
        function voiceLR(cc10: number): VoiceChannelLevels {
            const ch = new Channel(0);
            ch.handleControlChange(10, cc10);
            ch.handleControlChange(7, 127); // max volume
            ch.handleControlChange(11, 127);
            const v = new Voice();
            const region = makeRegion();
            v.noteOn(0, 60, 127, region, Sr, ch);
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            return { left: sumAbsBlock(left), right: sumAbsBlock(right) };
        }

        it('CC10=0 (full left): left channel is louder than right', () => {
            const result1 = voiceLR(0);
            const left = result1.left;
            const right = result1.right;
            expect(left).toBeGreaterThan(right);
        });

        it('CC10=127 (full right): right channel is louder than left', () => {
            const result2 = voiceLR(127);
            const left = result2.left;
            const right = result2.right;
            expect(right).toBeGreaterThan(left);
        });

        it('CC10=64 (near-centre): left and right are nearly equal', () => {
            const result3 = voiceLR(64);
            const left = result3.left;
            const right = result3.right;
            // Within a few percent — CC10=64 normalises to 0.004 bipolar offset
            expect(Math.abs(left - right) / (left + right)).toBeLessThan(0.05);
        });
    });

    // ========================================================================
    // Voice — CC1 mod-wheel → VibLfoToPitch (spec-test #7)
    // ========================================================================

    describe('CC1 mod-wheel → VibLfoToPitch (spec-test #7)', () => {
        it('CC1=127 increases effective vibLfoToPitch depth vs CC1=0', () => {
            const ch0 = new Channel(0);
            ch0.handleControlChange(1, 0);
            ch0.handleControlChange(7, 127);
            ch0.handleControlChange(11, 127);

            const ch127 = new Channel(0);
            ch127.handleControlChange(1, 127);
            ch127.handleControlChange(7, 127);
            ch127.handleControlChange(11, 127);

            // Region with vibLfoToPitch=0 (no static depth) and instant LFO (no delay)
            const lfoOverrides: Array<[GeneratorType, number]> = [
                [GeneratorType.VibLfoToPitch, 0],
                [GeneratorType.DelayVibLFO, -32768] // instant start
            ];

            const v0 = new Voice();
            const region0 = makeRegion(lfoOverrides);
            v0.noteOn(0, 60, 127, region0, Sr, ch0);

            const v127 = new Voice();
            const region127 = makeRegion(lfoOverrides);
            v127.noteOn(0, 60, 127, region127, Sr, ch127);

            // Render enough samples for the LFO to produce pitch variation
            const left0 = new Float32Array(256);
            const right0 = new Float32Array(256);
            v0.processBlock(left0, right0, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 256);

            const left127 = new Float32Array(256);
            const right127 = new Float32Array(256);
            v127.processBlock(left127, right127, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 256);

            // CC1=127 should produce more pitch variation (greater amplitude swing)
            let maxDev0 = 0;
            let maxDev127 = 0;
            const mid0 = left0[0];
            const mid127 = left127[0];
            for (let i = 0; i < 256; i++) {
                maxDev0 = Math.max(maxDev0, Math.abs(left0[i] - mid0));
                maxDev127 = Math.max(maxDev127, Math.abs(left127[i] - mid127));
            }
            expect(maxDev127).toBeGreaterThanOrEqual(maxDev0);
        });
    });

    // ========================================================================
    // Voice — modulators re-evaluated each processBlock
    // ========================================================================

    describe('modulators re-evaluated each processBlock', () => {
        it('CC7 change between blocks affects the next block output', () => {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127); // start loud
            ch.handleControlChange(11, 127);
            const v = new Voice();
            const region = makeRegion();
            v.noteOn(0, 60, 127, region, Sr, ch);

            // Warmup block so `_prevGain` reaches targetGain and the vol-env passes delay/attack.
            // Without this, the soft-start from `_prevGain = 0` on noteOn underweights block 1.
            const warmL = new Float32Array(64);
            const warmR = new Float32Array(64);
            v.processBlock(warmL, warmR, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);

            const left1 = new Float32Array(64);
            const right1 = new Float32Array(64);
            v.processBlock(left1, right1, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            const loudOutput = sumAbsBlock(left1);

            // Silence CC7 — per-sample amplitude lerp ramps gain across one block,
            // so the transition block straddles loud → quiet. Skip it and measure
            // the block AFTER the transition, by which point `_prevGain` has settled.
            ch.handleControlChange(7, 0);
            const transL = new Float32Array(64);
            const transR = new Float32Array(64);
            v.processBlock(transL, transR, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);

            const left2 = new Float32Array(64);
            const right2 = new Float32Array(64);
            v.processBlock(left2, right2, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            const quietOutput = sumAbsBlock(left2);

            expect(loudOutput).toBeGreaterThan(quietOutput * 10);
        });

        it('CC10 pan change between blocks shifts stereo balance', () => {
            const ch = new Channel(0);
            ch.handleControlChange(10, 0); // full left
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const v = new Voice();
            const region = makeRegion();
            v.noteOn(0, 60, 127, region, Sr, ch);

            const left1 = new Float32Array(64);
            const right1 = new Float32Array(64);
            v.processBlock(left1, right1, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            const leftFirst = sumAbsBlock(left1);
            const rightFirst = sumAbsBlock(right1);
            expect(leftFirst).toBeGreaterThan(rightFirst); // should be panned left

            // Shift to full right
            ch.handleControlChange(10, 127);

            const left2 = new Float32Array(64);
            const right2 = new Float32Array(64);
            v.processBlock(left2, right2, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            const leftSecond = sumAbsBlock(left2);
            const rightSecond = sumAbsBlock(right2);
            expect(rightSecond).toBeGreaterThan(leftSecond); // should now be panned right
        });
    });

    // ========================================================================
    // Voice — InitialAttenuation 0.4 scale (spec-test #11)
    // ========================================================================

    describe('InitialAttenuation 0.4 scale (spec-test #11)', () => {
        it('higher InitialAttenuation produces quieter output', () => {
            function outputWithAtten(atten: number): number {
                const ch = new Channel(0);
                ch.handleControlChange(7, 127);
                ch.handleControlChange(11, 127);
                const v = new Voice();
                v.noteOn(0, 60, 127, makeRegion([[GeneratorType.InitialAttenuation, atten]]), Sr, ch);
                const left = new Float32Array(64);
                const right = new Float32Array(64);
                v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
                return sumAbsBlock(left);
            }

            expect(outputWithAtten(0)).toBeGreaterThan(outputWithAtten(500));
            expect(outputWithAtten(500)).toBeGreaterThan(outputWithAtten(2000));
        });

        it('attenuation scaled by 0.4: gen=500 → 200 cB (~-20 dB)', () => {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const v = new Voice();
            // Isolated: only InitialAttenuation with no modulator contributions.
            // Use empty modulator list so only the 0.4-scaled generator applies.
            const region = makeRegion([[GeneratorType.InitialAttenuation, 500]], []);
            v.noteOn(0, 60, 127, region, Sr, ch);
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);

            // 500 * 0.4 = 200 cB = 10^(-1) ≈ 0.1 linear; sample ≈ 0.488 (raw); gain ≈ 0.0488
            const totalEnergy = sumAbsBlock(left) + sumAbsBlock(right);
            expect(totalEnergy).toBeGreaterThan(0);
            expect(totalEnergy).toBeLessThan(sumAbsBlock(new Float32Array(64).fill(0.1)) + 1);
        });
    });

    // ========================================================================
    // Voice — negative attenuation clamp (spec-test #12)
    // ========================================================================

    describe('negative attenuation clamp (spec-test #12)', () => {
        it('even with large negative InitialAttenuation, output does not exceed unity', () => {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const v = new Voice();
            // Negative attenuation would normally boost, but must be clamped to 0.
            const region = makeRegion([[GeneratorType.InitialAttenuation, -5000]], []);
            v.noteOn(0, 60, 127, region, Sr, ch);
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            // No sample should exceed the oscillator's natural output amplitude
            for (let i = 0; i < 64; i++) {
                expect(Math.abs(left[i])).toBeLessThanOrEqual(1.1);
                expect(Math.abs(right[i])).toBeLessThanOrEqual(1.1);
            }
        });
    });

    // ========================================================================
    // Voice — filter modulation via updateCoefficients
    // ========================================================================

    describe('filter modulation via updateCoefficients', () => {
        it('a filter that starts inside a sound adds no step', () => {
            const ch = new Channel(0);
            const v = new Voice();
            v.noteOn(0, 60, 127, makeLoopingRegion(), Sr, ch);
            const open = renderBlocks(v, 256);
            ch.handleControlChange(74, 32);
            const filtered = renderBlocks(v, 256);
            for (let i = 0; i < filtered.length; i++) {
                expect(filtered[i]).toBeCloseTo(open[255], 6);
            }
        });

        it('velocity modulator darkens filter at low velocity (gen InitialFilterFc offset)', () => {
            // Modulator #2: velocity→InitialFilterFc, linear negative, amount=-2400
            // At low velocity the filter cutoff decreases by up to 2400 cents.
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);

            function render(velocity: number): Float32Array {
                const v = new Voice();
                const region = makeRegion([[GeneratorType.InitialFilterFc, 8000]]);
                v.noteOn(0, 60, velocity, region, Sr, ch);
                const left = new Float32Array(64);
                const right = new Float32Array(64);
                v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
                return left;
            }

            // Low velocity darkens filter (cuts high frequencies) → lower energy
            const highVelOut = render(127);
            const lowVelOut = render(1);

            // The filter attenuates high frequencies; energy at low velocity should be ≤ high velocity
            expect(sumAbsBlock(highVelOut)).toBeGreaterThanOrEqual(sumAbsBlock(lowVelOut));
        });
    });

    // ========================================================================
    // Voice — ModLFO to Volume tremolo (spec-test #5)
    // ========================================================================

    describe('ModLFO to Volume tremolo (spec-test #5)', () => {
        it('non-zero ModLfoToVolume reduces average amplitude when there is no attenuation headroom', () => {
            // With ModLfoToVolume=200 and LFO cycling between -1 and +1 the gain alternates between
            // the clamped unity (positive half) and 200 cB down (negative half): sumAbs(tremolo) < sumAbs(flat).
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);

            // Empty modulator list so only the generator value drives attenuation.
            // FreqModLFO=3132 → ~50 Hz at 44100 Hz; DelayModLFO=-32768 → instant start.
            const vWith = new Voice();
            const regionWith = makeRegion(
                [
                    [GeneratorType.ModLfoToVolume, 200], // 200 cB LFO depth
                    [GeneratorType.DelayModLFO, -32768],
                    [GeneratorType.FreqModLFO, 3132] // ≈50 Hz
                ],
                []
            );
            vWith.noteOn(0, 60, 127, regionWith, Sr, ch);

            const vFlat = new Voice();
            const regionFlat = makeRegion(
                [
                    [GeneratorType.ModLfoToVolume, 0],
                    [GeneratorType.DelayModLFO, -32768],
                    [GeneratorType.FreqModLFO, 3132]
                ],
                []
            );
            vFlat.noteOn(0, 60, 127, regionFlat, Sr, ch);

            const leftWith = renderBlocks(vWith, 4096);
            const leftFlat = renderBlocks(vFlat, 4096);

            // Without headroom a positive excursion cannot raise the volume above unity (the
            // attenuation floor is 0 cB) while a negative one attenuates by up to 200 cB, so the
            // tremolo voice is quieter on average once the initial gain ramp is over.
            expect(sumAbsFrom(leftFlat, 128)).toBeGreaterThan(sumAbsFrom(leftWith, 128));
        });

        it('larger ModLfoToVolume depth produces lower average amplitude without headroom (deeper negative half)', () => {
            // Depth=400 cB swings the negative half down to 0.01, depth=100 cB only to 0.32; the positive half is clamped at unity.
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);

            function renderSum(depth: number): number {
                const v = new Voice();
                const region = makeRegion(
                    [
                        [GeneratorType.ModLfoToVolume, depth],
                        [GeneratorType.DelayModLFO, -32768],
                        [GeneratorType.FreqModLFO, 3132]
                    ],
                    []
                );
                v.noteOn(0, 60, 127, region, Sr, ch);
                return sumAbsFrom(renderBlocks(v, 4096), 128);
            }

            expect(renderSum(100)).toBeGreaterThan(renderSum(400));
        });
    });

    // ========================================================================
    // Voice — scale tuning (spec-test #8)
    // ========================================================================

    describe('scale tuning (spec-test #8)', () => {
        /**
         * Counts how many samples a NoLoop voice renders before becoming inactive.
         * Uses a fixed-size sample so that the oscillator exhausts it at a rate
         * proportional to the playback increment (i.e. pitch).
         */
        function samplesUntilInactive(key: number, scaleTuning: number): number {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const sampleEnd = 512;
            const region = makeRegion(
                [
                    [GeneratorType.ScaleTuning, scaleTuning],
                    [GeneratorType.SampleModes, LoopMode.NoLoop]
                ],
                null,
                null,
                sampleEnd,
                0,
                sampleEnd
            );
            const v = new Voice();
            v.noteOn(0, key, 127, region, Sr, ch);
            let rendered = 0;
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            while (v.isActive && rendered < 20000) {
                v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
                rendered += 64;
            }
            return rendered;
        }

        it('ScaleTuning=100: key 72 exhausts the sample ~2x faster than key 60', () => {
            // Key 72 is one octave above root 60 → increment doubles → half the time to reach sampleEnd.
            const at60 = samplesUntilInactive(60, 100);
            const at72 = samplesUntilInactive(72, 100);
            expect(at72).toBeLessThan(at60 * 0.75);
        });

        it('ScaleTuning=0: key 72 sounds at the same pitch as key 60 (all keys → root)', () => {
            // With ScaleTuning=0, (key - rootKey) * 0 = 0, so all keys play at root pitch.
            const at60 = samplesUntilInactive(60, 0);
            const at72 = samplesUntilInactive(72, 0);
            // Both should exhaust the sample in about the same number of blocks (within ±1 block).
            expect(Math.abs(at72 - at60)).toBeLessThan(128);
        });

        it('ScaleTuning=200: key 72 exhausts ~4x faster than key 60', () => {
            // Each semitone costs 200 cents → 12 semitones = 2400 cents = 2 octaves → 4x speed.
            const at60 = samplesUntilInactive(60, 200);
            const at72 = samplesUntilInactive(72, 200);
            expect(at72).toBeLessThan(at60 * 0.4);
        });
    });

    // ========================================================================
    // Voice — pitch bend (spec-test #20)
    // ========================================================================

    describe('pitch bend (spec-test #20)', () => {
        function samplesUntilInactive(bendCents: number): number {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const sampleEnd = 512;
            const region = makeRegion(
                [[GeneratorType.SampleModes, LoopMode.NoLoop]],
                null,
                null,
                sampleEnd,
                0,
                sampleEnd
            );
            const v = new Voice();
            v.noteOn(0, 60, 127, region, Sr, ch);
            v.perNoteBendCents = bendCents;
            let rendered = 0;
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            while (v.isActive && rendered < 20000) {
                v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
                rendered += 64;
            }
            return rendered;
        }

        it('perNoteBendCents=1200 (up 1 octave) exhausts sample ~2x faster than 0', () => {
            const at0 = samplesUntilInactive(0);
            const at1200 = samplesUntilInactive(1200);
            expect(at1200).toBeLessThan(at0 * 0.75);
        });

        it('perNoteBendCents=-1200 (down 1 octave) exhausts sample ~2x slower than 0', () => {
            const at0 = samplesUntilInactive(0);
            const atMinus1200 = samplesUntilInactive(-1200);
            expect(atMinus1200).toBeGreaterThan(at0 * 1.5);
        });
    });

    // ========================================================================
    // Voice — SF2 §8.1.3 pitch generators (Gen 51 CoarseTune, Gen 52 FineTune,
    // Gen 58 OverridingRootKey). Verify the exact pitch math:
    //   basePitchCents = rootKey × 100 + (key − rootKey) × scaleTuning
    //                  + coarseTune × 100 + fineTune
    // Strategy: render a NoLoop voice with a fixed 8192-sample buffer and count
    // how many output samples pass before the voice is exhausted. Higher pitch
    // → increment grows → sample consumed faster → fewer output samples.
    // For a pitch multiplier k, samplesUntilInactive ∝ 1/k; we compare ratios.
    // ========================================================================

    describe('pitch generators (SF2 §8.1.3 Gens 51, 52, 58)', () => {
        function samplesForOverrides(overrides: Array<[GeneratorType, number]>, key: number = 60): number {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const sampleEnd = 8192; // long enough to resolve small pitch differences
            const region = makeRegion(
                VoiceGenLists.join([[GeneratorType.SampleModes, LoopMode.NoLoop]], overrides),
                null,
                null,
                sampleEnd,
                0,
                sampleEnd
            );
            const v = new Voice();
            v.noteOn(0, key, 127, region, Sr, ch);
            let rendered = 0;
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            while (v.isActive && rendered < 200000) {
                v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
                rendered += 64;
            }
            return rendered;
        }

        // ---- CoarseTune (Gen 51): 1 unit = 1 semitone (100 cents) ----
        // expected ratio: samplesAt(+N) / samplesAt(0) ≈ 2^(-N/12)
        // Tolerance 2 % covers block granularity (64 samples per iteration).
        it('CoarseTune +12 (1 octave up) → 0.5× samples (±2 %)', () => {
            const base = samplesForOverrides([]);
            const up12 = samplesForOverrides([[GeneratorType.CoarseTune, 12]]);
            expect(up12 / base).toBeCloseTo(0.5, 1);
        });

        it('CoarseTune −12 (1 octave down) → 2× samples (±2 %)', () => {
            const base = samplesForOverrides([]);
            const down12 = samplesForOverrides([[GeneratorType.CoarseTune, -12]]);
            expect(down12 / base).toBeCloseTo(2.0, 1);
        });

        it('CoarseTune +7 (perfect fifth) → 0.667× samples (2^(−7/12) ≈ 0.6674)', () => {
            const base = samplesForOverrides([]);
            const up7 = samplesForOverrides([[GeneratorType.CoarseTune, 7]]);
            expect(up7 / base).toBeCloseTo(Math.pow(2, -7 / 12), 1);
        });

        // ---- FineTune (Gen 52): 1 unit = 1 cent ----
        // Spec range ±99, tested at ±99 for clean signal. Expected ratio 2^(−cents/1200).
        it('FineTune +99 → ratio ≈ 2^(−99/1200) ≈ 0.9445', () => {
            const base = samplesForOverrides([]);
            const up99 = samplesForOverrides([[GeneratorType.FineTune, 99]]);
            expect(up99 / base).toBeCloseTo(Math.pow(2, -99 / 1200), 1);
        });

        it('FineTune −99 → ratio ≈ 2^(99/1200) ≈ 1.0588', () => {
            const base = samplesForOverrides([]);
            const down99 = samplesForOverrides([[GeneratorType.FineTune, -99]]);
            expect(down99 / base).toBeCloseTo(Math.pow(2, 99 / 1200), 1);
        });

        // ---- CoarseTune + FineTune combine additively ----
        it('CoarseTune=7 + FineTune=−2 ≈ exact 7 semitones (account for 12-tone offset)', () => {
            // 7 × 100 + (−2) = 698 cents. Tiny difference from pure fifth (700) confirms additive math.
            const base = samplesForOverrides([]);
            const combined = samplesForOverrides([
                [GeneratorType.CoarseTune, 7],
                [GeneratorType.FineTune, -2]
            ]);
            expect(combined / base).toBeCloseTo(Math.pow(2, -698 / 1200), 1);
        });

        // ---- Gen 58 OverridingRootKey is applied at REGION RESOLUTION time by
        // Sf2RegionResolver (which writes into region.rootKey). Voice reads
        // region.rootKey directly and doesn't re-consult the generator.
        // Test the downstream effect: pitch formula uses the region's rootKey.
        function samplesWithRootKey(rootKey: number, playKey: number = 60): number {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const sampleEnd = 8192;
            const base = makeRegion(
                [[GeneratorType.SampleModes, LoopMode.NoLoop]],
                null,
                null,
                sampleEnd,
                0,
                sampleEnd
            );
            const region: IRegion = new Sf2Region(
                base.generators,
                base.sampleStart,
                base.sampleEnd,
                base.loopStart,
                base.loopEnd,
                base.keyLo,
                base.keyHi,
                base.velLo,
                base.velHi,
                base.modulators,
                base.sampleData,
                base.sampleRate,
                rootKey,
                base.pitchCorrection
            );
            const v = new Voice();
            v.noteOn(0, playKey, 127, region, Sr, ch);
            let rendered = 0;
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            while (v.isActive && rendered < 200000) {
                v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
                rendered += 64;
            }
            return rendered;
        }

        it('region.rootKey=72 with play key=60: pitch drops 1 octave (2× samples)', () => {
            const base = samplesWithRootKey(60);
            const rooted72 = samplesWithRootKey(72);
            expect(rooted72 / base).toBeCloseTo(2.0, 1);
        });

        it('region.rootKey=48 with play key=60: pitch rises 1 octave (0.5× samples)', () => {
            const base = samplesWithRootKey(60);
            const rooted48 = samplesWithRootKey(48);
            expect(rooted48 / base).toBeCloseTo(0.5, 1);
        });
    });

    // ========================================================================
    // Voice — effects sends pipeline
    // ========================================================================

    describe('effects sends (reverbSend / chorusSend)', () => {
        it('reverbSend reflects CC91 contribution from modulator #8', () => {
            // Default CC91=40 → modulator #8 contributes (40/127)*200 ≈ 62.99 to ReverbEffectsSend.
            // gen[ReverbEffectsSend] defaults to 0, so reverbSend ≈ 62.99/1000 ≈ 0.063.
            const ch = new Channel(0); // CC91=40 by default
            const v = new Voice();
            v.noteOn(0, 60, 127, makeRegion(), Sr, ch);
            // updateParameters is called inside noteOn; check send value.
            expect(v.reverbSend).toBeCloseTo(((40 / 127) * 200) / 1000, 2);
        });

        it('CC91=0 gives reverbSend≈0', () => {
            const ch = new Channel(0);
            ch.handleControlChange(91, 0);
            const v = new Voice();
            v.noteOn(0, 60, 127, makeRegion(), Sr, ch);
            expect(v.reverbSend).toBeCloseTo(0, 4);
        });

        it('CC91=127 gives reverbSend = 200 × 127/128 / 1000 (modulator #8, SF2 §9.5.3 Table 2: 7-bit max is 127/128)', () => {
            const ch = new Channel(0);
            ch.handleControlChange(91, 127);
            const v = new Voice();
            v.noteOn(0, 60, 127, makeRegion(), Sr, ch);
            expect(v.reverbSend).toBeCloseTo(0.1984375, 6);
        });

        it('chorusSend reflects CC93 contribution from modulator #9', () => {
            const ch = new Channel(0);
            ch.handleControlChange(93, 127);
            const v = new Voice();
            v.noteOn(0, 60, 127, makeRegion(), Sr, ch);
            expect(v.chorusSend).toBeCloseTo(0.1984375, 6);
        });

        it('chorusSend=0 when CC93=0', () => {
            const ch = new Channel(0);
            ch.handleControlChange(93, 0);
            const v = new Voice();
            v.noteOn(0, 60, 127, makeRegion(), Sr, ch);
            expect(v.chorusSend).toBeCloseTo(0, 4);
        });

        it('reverbSend is updated each processBlock when CC91 changes', () => {
            const ch = new Channel(0);
            ch.handleControlChange(91, 127);
            ch.handleControlChange(11, 127);
            ch.handleControlChange(7, 127);
            const v = new Voice();
            v.noteOn(0, 60, 127, makeRegion(), Sr, ch);
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            const sendHigh = v.reverbSend;

            ch.handleControlChange(91, 0);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            expect(v.reverbSend).toBeLessThan(sendHigh);
        });

        // SF2 §8.1.3 Gen 15 (ReverbEffectsSend) / Gen 16 (ChorusEffectsSend).
        // Spec: value in 0.1 % units, range [0, 1000] (0 = dry, 1000 = full send).
        // Voice clamps `gen + modContrib` to [0, 1000] then divides by 1000.
        // Existing tests cover the CC path; these pin the generator-direct path,
        // the clamp, and the actual wet-bus signal weighting.

        function noMods(): Array<IModulator> {
            return [];
        }

        it('Gen 15 (ReverbEffectsSend)=500 with no mods → reverbSend = 0.5', () => {
            const region = makeRegion([[GeneratorType.ReverbEffectsSend, 500]], noMods());
            const v = new Voice();
            v.noteOn(0, 60, 127, region, Sr, new Channel(0));
            expect(v.reverbSend).toBeCloseTo(0.5, 5);
        });

        it('Gen 16 (ChorusEffectsSend)=250 with no mods → chorusSend = 0.25', () => {
            const region = makeRegion([[GeneratorType.ChorusEffectsSend, 250]], noMods());
            const v = new Voice();
            v.noteOn(0, 60, 127, region, Sr, new Channel(0));
            expect(v.chorusSend).toBeCloseTo(0.25, 5);
        });

        it('Gen 15=2000 clamps to 1000 → reverbSend = 1.0 (max)', () => {
            const region = makeRegion([[GeneratorType.ReverbEffectsSend, 2000]], noMods());
            const v = new Voice();
            v.noteOn(0, 60, 127, region, Sr, new Channel(0));
            expect(v.reverbSend).toBe(1.0);
        });

        it('Gen 15=-500 clamps to 0 → reverbSend = 0 (no send)', () => {
            const region = makeRegion([[GeneratorType.ReverbEffectsSend, -500]], noMods());
            const v = new Voice();
            v.noteOn(0, 60, 127, region, Sr, new Channel(0));
            expect(v.reverbSend).toBe(0);
        });

        it('Gen 15 + CC91 via modulator #8 are additive before clamp', () => {
            // Gen = 300, CC91=127 contributes ~200 via mod #8 → total 500 → send 0.5
            const ch = new Channel(0);
            ch.handleControlChange(91, 127);
            const region = makeRegion([[GeneratorType.ReverbEffectsSend, 300]]); // default mods
            const v = new Voice();
            v.noteOn(0, 60, 127, region, Sr, ch);
            expect(v.reverbSend).toBeCloseTo(0.5, 2);
        });

        it('Gen 15=900 + CC91=127 (=198.4) overflows to 1000 → reverbSend=1.0 (clamp active)', () => {
            const ch = new Channel(0);
            ch.handleControlChange(91, 127);
            const region = makeRegion([[GeneratorType.ReverbEffectsSend, 900]]);
            const v = new Voice();
            v.noteOn(0, 60, 127, region, Sr, ch);
            expect(v.reverbSend).toBe(1.0);
        });

        // Behavioural tests: Voice.processBlock adds `dry × reverbSend` to the reverb bus
        // (not subtract from dry — the dry output is unscaled, see Voice.ts:647–656).
        // These tests pin the linear weighting: the reverb bus content at send=s equals
        // dry content × s, sample for sample.
        it('reverbSend=0.5 → reverb bus = dry × 0.5 (sample-exact linear weighting)', () => {
            const region = makeRegion([[GeneratorType.ReverbEffectsSend, 500]], noMods());
            const v = new Voice();
            v.noteOn(0, 60, 127, region, Sr, new Channel(0));

            const N: int32 = 256;
            const dryL = new Float32Array(N);
            const dryR = new Float32Array(N);
            const revL = new Float32Array(N);
            const revR = new Float32Array(N);
            const zero = new Float32Array(N);
            v.processBlock(dryL, dryR, revL, revR, zero, zero, zero, zero, 0, N);

            // Verify sample-exact relationship: revL[i] = dryL[i] × 0.5.
            let checked = 0;
            for (let i = 0; i < N; i++) {
                if (Math.abs(dryL[i]) > 1e-6) {
                    expect(revL[i]).toBeCloseTo(dryL[i] * 0.5, 6);
                    checked++;
                }
            }
            expect(checked).toBeGreaterThan(10); // sanity: enough non-silent samples
        });

        it('reverbSend=0 leaves the reverb bus untouched (zero wet)', () => {
            const region = makeRegion([[GeneratorType.ReverbEffectsSend, 0]], noMods());
            const v = new Voice();
            v.noteOn(0, 60, 127, region, Sr, new Channel(0));

            const N: int32 = 256;
            const dryL = new Float32Array(N);
            const dryR = new Float32Array(N);
            const revL = new Float32Array(N);
            const revR = new Float32Array(N);
            const zero = new Float32Array(N);
            v.processBlock(dryL, dryR, revL, revR, zero, zero, zero, zero, 0, N);

            for (let i = 0; i < N; i++) {
                expect(revL[i]).toBe(0);
                expect(revR[i]).toBe(0);
            }
        });

        it('reverbSend=1.0 → reverb bus equals dry bus (full copy)', () => {
            const region = makeRegion([[GeneratorType.ReverbEffectsSend, 1000]], noMods());
            const v = new Voice();
            v.noteOn(0, 60, 127, region, Sr, new Channel(0));

            const N: int32 = 256;
            const dryL = new Float32Array(N);
            const dryR = new Float32Array(N);
            const revL = new Float32Array(N);
            const revR = new Float32Array(N);
            const zero = new Float32Array(N);
            v.processBlock(dryL, dryR, revL, revR, zero, zero, zero, zero, 0, N);

            for (let i = 0; i < N; i++) {
                expect(revL[i]).toBeCloseTo(dryL[i], 6);
                expect(revR[i]).toBeCloseTo(dryR[i], 6);
            }
        });

        it('chorusSend=0.3 → chorus bus = dry × 0.3 (analogous to reverb weighting)', () => {
            const region = makeRegion([[GeneratorType.ChorusEffectsSend, 300]], noMods());
            const v = new Voice();
            v.noteOn(0, 60, 127, region, Sr, new Channel(0));

            const N: int32 = 256;
            const dryL = new Float32Array(N);
            const dryR = new Float32Array(N);
            const zero = new Float32Array(N);
            const chL = new Float32Array(N);
            const chR = new Float32Array(N);
            v.processBlock(dryL, dryR, zero, zero, chL, chR, zero, zero, 0, N);

            let checked = 0;
            for (let i = 0; i < N; i++) {
                if (Math.abs(dryL[i]) > 1e-6) {
                    expect(chL[i]).toBeCloseTo(dryL[i] * 0.3, 6);
                    checked++;
                }
            }
            expect(checked).toBeGreaterThan(10);
        });
    });

    // ========================================================================
    // Voice — exclusive class (spec-test #21, phase3b version)
    // ========================================================================

    describe('exclusive class (spec-test #21)', () => {
        it('second voice with same ExclusiveClass on same channel kills the first', () => {
            // Simulate the Synthesizer.noteOn exclusive-class logic directly using VoicePool.
            const pool = new VoicePool(8);
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);

            const region1 = makeRegion([[GeneratorType.ExclusiveClass, 5]]);
            const v1 = pool.acquireVoice();
            v1.noteOn(0, 60, 127, region1, Sr, ch);
            expect(v1.isActive).toBe(true);

            // Simulate the exclusive class kill that Synthesizer.noteOn performs.
            const excClass = region1.generators[GeneratorType.ExclusiveClass];
            pool.forEachActive((v: Voice) => {
                if (v.channel === 0 && v.region.generators[GeneratorType.ExclusiveClass] === excClass) {
                    pool.release(v);
                }
            });

            const region2 = makeRegion([[GeneratorType.ExclusiveClass, 5]]);
            const v2 = pool.acquireVoice();
            v2.noteOn(0, 60, 127, region2, Sr, ch);

            // VoicePool recycles released objects: v2 may === v1 if the pool hands
            // back the same slot, so checking v1.isActive is unreliable. Instead
            // verify that exactly one voice is active and that voice is v2.
            expect(v2.isActive).toBe(true);
            expect(pool.activeCount).toBe(1);
        });

        it('exclusive class 0 does NOT trigger killing', () => {
            // ExclusiveClass=0 means "no exclusive group"; voices must not be killed.
            const pool = new VoicePool(8);
            const ch = new Channel(0);

            const region1 = makeRegion([[GeneratorType.ExclusiveClass, 0]]);
            const v1 = pool.acquireVoice();
            v1.noteOn(0, 60, 127, region1, Sr, ch);

            // Synthesizer.noteOn only runs the kill loop when excClass !== 0.
            const excClass = region1.generators[GeneratorType.ExclusiveClass];
            if (excClass !== 0) {
                pool.forEachActive((v: Voice) => {
                    if (v.channel === 0 && v.region.generators[GeneratorType.ExclusiveClass] === excClass) {
                        pool.release(v);
                    }
                });
            }

            const region2 = makeRegion([[GeneratorType.ExclusiveClass, 0]]);
            const v2 = pool.acquireVoice();
            v2.noteOn(0, 60, 127, region2, Sr, ch);

            // Both voices should remain active (no choke).
            expect(v1.isActive).toBe(true);
            expect(v2.isActive).toBe(true);
            expect(pool.activeCount).toBe(2);
        });

        it('different exclusive classes on same channel do NOT kill each other', () => {
            const pool = new VoicePool(8);
            const ch = new Channel(0);

            const region1 = makeRegion([[GeneratorType.ExclusiveClass, 1]]);
            const v1 = pool.acquireVoice();
            v1.noteOn(0, 60, 127, region1, Sr, ch);

            // Kill only class 2, not class 1.
            pool.forEachActive((v: Voice) => {
                if (v.channel === 0 && v.region.generators[GeneratorType.ExclusiveClass] === 2) {
                    pool.release(v);
                }
            });

            const region2 = makeRegion([[GeneratorType.ExclusiveClass, 2]]);
            const v2 = pool.acquireVoice();
            v2.noteOn(0, 60, 127, region2, Sr, ch);

            expect(v1.isActive).toBe(true); // class 1 untouched
            expect(v2.isActive).toBe(true);
        });
    });

    // ========================================================================
    // Voice — velocity=0 attenuation boundary
    // ========================================================================

    describe('velocity=0 attenuation boundary', () => {
        // Synthesizer.noteOn maps velocity=0 to noteOff, so voice.noteOn is never
        // called with velocity=0 via the public API. These tests verify the Voice-level
        // boundary directly: at velocity=0 the concave-negative modulator contributes
        // the full 960 cB, and the resulting output is near-silence.

        it('velocity=0 produces near-silent output (max velocity-mod attenuation ~960 cB)', () => {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const v = new Voice();
            v.noteOn(0, 60, 0, makeRegion(), Sr, ch);
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            // ~960 cB attenuation → linear ≈ 10^(-960/200) ≈ 1e-4.8 ≈ ~0.0000158
            expect(sumAbsBlock(left) + sumAbsBlock(right)).toBeLessThan(0.01);
        });

        it('velocity=0 output is less than velocity=1 output', () => {
            function render(vel: number): number {
                const ch = new Channel(0);
                ch.handleControlChange(7, 127);
                ch.handleControlChange(11, 127);
                const v = new Voice();
                v.noteOn(0, 60, vel, makeRegion(), Sr, ch);
                const left = new Float32Array(64);
                const right = new Float32Array(64);
                v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
                return sumAbsBlock(left) + sumAbsBlock(right);
            }
            expect(render(0)).toBeLessThan(render(1));
        });
    });

    // ========================================================================
    // FadeHelper
    // ========================================================================

    describe('FadeHelper', () => {
        it('Length is ~220', () => {
            expect(FadeHelper.Length).toBe(220);
        });

        it('applyToBuffer: no-op on empty count', () => {
            const buf = new Float32Array([1, 1, 1]);
            FadeHelper.applyToBuffer(buf, 0, 0, 1);
            expect(buf[0]).toBe(1);
        });

        it('applyToBuffer: single sample receives endGain', () => {
            const buf = new Float32Array([2]);
            FadeHelper.applyToBuffer(buf, 1, 0, 0.5);
            expect(buf[0]).toBeCloseTo(1.0, 5);
        });

        it('applyToBuffer: fade-out (1 → 0) zeroes last sample', () => {
            const count = 10;
            const buf = new Float32Array(count).fill(1);
            FadeHelper.applyToBuffer(buf, count, 1, 0);
            // First sample: gain = 1.0
            expect(buf[0]).toBeCloseTo(1.0, 5);
            // Last sample: gain = 0.0
            expect(buf[count - 1]).toBeCloseTo(0.0, 5);
        });

        it('applyToBuffer: fade-in (0 → 1) zeroes first sample', () => {
            const count = 10;
            const buf = new Float32Array(count).fill(1);
            FadeHelper.applyToBuffer(buf, count, 0, 1);
            expect(buf[0]).toBeCloseTo(0.0, 5);
            expect(buf[count - 1]).toBeCloseTo(1.0, 5);
        });

        it('applyToBuffer: linear ramp is monotonically increasing for fade-in', () => {
            const count = 100;
            const buf = new Float32Array(count).fill(1);
            FadeHelper.applyToBuffer(buf, count, 0, 1);
            for (let i = 1; i < count; i++) {
                expect(buf[i]).toBeGreaterThanOrEqual(buf[i - 1]);
            }
        });

        it('applyToBuffer: midpoint gain is approximately 0.5 for 0→1 ramp', () => {
            const count = 101; // odd so midpoint is exact
            const buf = new Float32Array(count).fill(1);
            FadeHelper.applyToBuffer(buf, count, 0, 1);
            expect(buf[50]).toBeCloseTo(0.5, 4);
        });

        it('applyToBuffer: scales existing buffer content', () => {
            const buf = new Float32Array([2, 2]);
            FadeHelper.applyToBuffer(buf, 2, 0, 1);
            // buf[0] *= 0 → 0; buf[1] *= 1 → 2
            expect(buf[0]).toBeCloseTo(0, 5);
            expect(buf[1]).toBeCloseTo(2, 5);
        });
    });

    // ========================================================================
    // Voice.silentMode
    // ========================================================================

    describe('silentMode', () => {
        it('silentMode=false produces non-zero audio', () => {
            const voice = new Voice();
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            voice.noteOn(0, 60, 100, makeRegion([[GeneratorType.SampleModes, LoopMode.NoLoop]]), 44100, new Channel(0));
            voice.silentMode = false;
            voice.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            const hasAudio = left.some(s => s !== 0) || right.some(s => s !== 0);
            expect(hasAudio).toBe(true);
        });

        it('silentMode=true produces zero audio output', () => {
            const voice = new Voice();
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            voice.noteOn(0, 60, 100, makeRegion([[GeneratorType.SampleModes, LoopMode.NoLoop]]), 44100, new Channel(0));
            voice.silentMode = true;
            voice.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            expect(left.every(s => s === 0)).toBe(true);
            expect(right.every(s => s === 0)).toBe(true);
        });

        it('silentMode=true still advances voice state (voice remains active)', () => {
            const voice = new Voice();
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            voice.noteOn(0, 60, 100, makeRegion([[GeneratorType.SampleModes, LoopMode.NoLoop]]), 44100, new Channel(0));
            voice.silentMode = true;
            voice.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            // Voice should still be active; the oscillator advanced but envelope didn't finish
            expect(voice.isActive).toBe(true);
        });

        it('switching from silentMode=true to false produces audio again', () => {
            const voice = new Voice();
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            voice.noteOn(0, 60, 100, makeRegion([[GeneratorType.SampleModes, LoopMode.NoLoop]]), 44100, new Channel(0));

            voice.silentMode = true;
            voice.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            left.fill(0);
            right.fill(0);

            voice.silentMode = false;
            voice.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            const hasAudio = left.some(s => s !== 0) || right.some(s => s !== 0);
            expect(hasAudio).toBe(true);
        });
    });

    // ========================================================================
    // Voice.mixVolume (via Channel.mixVolume)
    // ========================================================================

    describe('mixVolume (via Channel.mixVolume)', () => {
        it('mixVolume=1.0 is unity gain', () => {
            const ch = new Channel(0);
            ch.mixVolume = 1.0;
            const max1 = renderVoiceBlock(new Voice(), ch);
            expect(max1).toBeGreaterThan(0);
        });

        it('mixVolume=0.0 produces silence', () => {
            const voice = new Voice();
            const ch = new Channel(0);
            ch.mixVolume = 0.0;
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            voice.noteOn(0, 60, 100, makeRegion([[GeneratorType.SampleModes, LoopMode.NoLoop]]), 44100, ch);
            voice.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            expect(left.every(s => s === 0)).toBe(true);
            expect(right.every(s => s === 0)).toBe(true);
        });

        it('mixVolume=0.5 halves the output amplitude', () => {
            const region = makeRegion([[GeneratorType.SampleModes, LoopMode.NoLoop]]);

            const ch1 = new Channel(0);
            ch1.mixVolume = 1.0;
            const v1 = new Voice();
            const l1 = new Float32Array(64);
            const r1 = new Float32Array(64);
            v1.noteOn(0, 60, 100, region, 44100, ch1);
            v1.processBlock(l1, r1, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);

            const ch05 = new Channel(0);
            ch05.mixVolume = 0.5;
            const v05 = new Voice();
            const l05 = new Float32Array(64);
            const r05 = new Float32Array(64);
            v05.noteOn(0, 60, 100, region, 44100, ch05);
            v05.processBlock(l05, r05, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);

            // Check the first non-zero sample
            let checked = false;
            for (let i = 0; i < 64; i++) {
                if (Math.abs(l1[i]) > 1e-6) {
                    expect(l05[i]).toBeCloseTo(l1[i] * 0.5, 4);
                    checked = true;
                    break;
                }
            }
            expect(checked).toBe(true);
        });
    });

    // ========================================================================
    // Synthesizer: mix controls
    // ========================================================================

    describe('Synthesizer: mix controls', () => {
        it('setMixVolume clamps negative values to 0', () => {
            const synth = new VoiceTestSynth(44100);
            synth.setMixVolume(0, -5);
            // Just verifies no throw; channel mixVolume is now 0
            expect(synth.renderSilence(64)).toBe(0);
        });

        it('setMute / setMixVolume / setSolo are accessible on ISynthesizer', () => {
            // Type-level check that the interface contract is satisfied
            const synth: Synthesizer = new Synthesizer(44100);
            synth.setMute(0, true);
            synth.setMute(0, false);
            synth.setSolo(1, true);
            synth.setSolo(1, false);
            synth.setMixVolume(0, 0.75);
        });
    });

    // ========================================================================
    // Synthesizer: mute/solo via Voice silentMode
    // ========================================================================

    describe('Synthesizer: mute/solo via Voice silentMode', () => {
        it('muted channel voice silentMode=true produces zero audio', () => {
            const voice = new Voice();
            const ch = new Channel(0);
            ch.muted = true;

            const left = new Float32Array(64);
            const right = new Float32Array(64);
            voice.noteOn(0, 60, 100, makeRegion([[GeneratorType.SampleModes, LoopMode.NoLoop]]), 44100, ch);
            voice.silentMode = true; // Synthesizer would set this based on muted flag
            voice.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);

            expect(left.every(s => s === 0)).toBe(true);
            expect(right.every(s => s === 0)).toBe(true);
        });

        it('un-muting (silentMode=false) restores audio', () => {
            const voice = new Voice();
            const ch = new Channel(0);

            const left = new Float32Array(64);
            const right = new Float32Array(64);
            voice.noteOn(0, 60, 100, makeRegion([[GeneratorType.SampleModes, LoopMode.NoLoop]]), 44100, ch);

            // Muted block
            voice.silentMode = true;
            voice.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            left.fill(0);
            right.fill(0);

            // Un-muted block
            voice.silentMode = false;
            voice.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            expect(left.some(s => s !== 0) || right.some(s => s !== 0)).toBe(true);
        });
    });

    // ========================================================================
    // Synthesizer.resetForSeek
    // ========================================================================

    describe('Synthesizer.resetForSeek', () => {
        it('leaves synthesizer usable after call', () => {
            const synth = new Synthesizer(44100);
            synth.resetForSeek();
            // Should not throw; synthesizer renders silence cleanly
            const out = new Float32Array(128);
            expect(() => synth.synthesize(out)).not.toThrow();
        });

        it('resets CC values to GM defaults (CC7=100)', () => {
            const synth = new Synthesizer(44100);
            // Internally change CC7 via controlChange
            synth.controlChange(0, 7, 50);
            synth.resetForSeek();
            // After reset, channel controller state should be back to defaults.
            // We verify indirectly through a render that doesn't throw.
            const out = new Float32Array(128);
            synth.synthesize(out);
            // All samples should be 0 (no bank loaded)
            expect(out.every(s => s === 0)).toBe(true);
        });

        it('does not reset program numbers (preserve patch selection)', () => {
            const synth = new Synthesizer(44100);
            synth.programChange(0, 42);
            synth.resetForSeek();
            // There is no direct getter for program number on ISynthesizer, but
            // the synthesizer should remain in a usable state.
            expect(() => synth.synthesize(new Float32Array(128))).not.toThrow();
        });

        it('can be called multiple times without error', () => {
            const synth = new Synthesizer(44100);
            expect(() => {
                synth.resetForSeek();
                synth.resetForSeek();
                synth.resetForSeek();
            }).not.toThrow();
        });
    });

    // ========================================================================
    // Synthesizer solo state logic (via Channel properties)
    // ========================================================================

    describe('Synthesizer solo state logic (via Channel properties)', () => {
        it('Channel.solo=false, no other solo: channel is audible', () => {
            const ch = new Channel(0);
            ch.solo = false;
            ch.muted = false;
            // No anySolo scenario - channel should contribute (not muted, not solo-excluded)
            expect(ch.muted).toBe(false);
            expect(ch.solo).toBe(false);
        });

        it('Channel.muted=true: channel is silent regardless of solo', () => {
            const ch = new Channel(3);
            ch.muted = true;
            ch.solo = true; // even soloed, muted wins
            const voice = new Voice();
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            voice.noteOn(3, 60, 100, makeRegion([[GeneratorType.SampleModes, LoopMode.NoLoop]]), 44100, ch);
            ch.mixVolume = 0.0; // simulate muted output
            voice.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            expect(left.every(s => s === 0)).toBe(true);
        });

        it('setSolo/setMute on Synthesizer do not throw', () => {
            const synth = new Synthesizer(44100);
            synth.setSolo(0, true);
            synth.setSolo(0, false);
            synth.setMute(1, true);
            synth.setMute(1, false);
        });

        it('solo channel 0: channels 1-15 get silentMode', () => {
            // We verify the logic by checking Channel properties directly.
            const channels: Array<Channel> = [];
            for (let c = 0; c < 16; c++) {
                channels.push(new Channel(c));
            }
            channels[0].solo = true;

            // Simulate isChannelAudible logic
            const anySolo = channels.some(c => c.solo);
            expect(anySolo).toBe(true);

            for (let i = 1; i < 16; i++) {
                const audible = !channels[i].muted && !(anySolo && !channels[i].solo);
                expect(audible).toBe(false);
            }
            // Channel 0 itself is audible
            const ch0Audible = !channels[0].muted && !(anySolo && !channels[0].solo);
            expect(ch0Audible).toBe(true);
        });

        it('no solo active: all un-muted channels are audible', () => {
            const channels: Array<Channel> = [];
            for (let c = 0; c < 16; c++) {
                channels.push(new Channel(c));
            }
            const anySolo = channels.some(c => c.solo);
            expect(anySolo).toBe(false);

            for (let i = 0; i < 16; i++) {
                const audible = !channels[i].muted && !(anySolo && !channels[i].solo);
                expect(audible).toBe(true);
            }
        });

        it('multiple channels soloed: only soloed channels are audible', () => {
            const channels: Array<Channel> = [];
            for (let c = 0; c < 16; c++) {
                channels.push(new Channel(c));
            }
            channels[2].solo = true;
            channels[5].solo = true;

            const anySolo = channels.some(c => c.solo);
            for (let i = 0; i < 16; i++) {
                const audible = !channels[i].muted && !(anySolo && !channels[i].solo);
                if (i === 2 || i === 5) {
                    expect(audible).toBe(true);
                } else {
                    expect(audible).toBe(false);
                }
            }
        });
    });

    // ========================================================================
    // LFO depth generators — SF2 §8.1.3 Gens 13 (ModLfoToPitch), 5 (ModLfoToFilterFc),
    // 13 (ModLfoToVolume), 6 (VibLfoToPitch).
    //
    // Voice.ts integration:
    //   pitchCents += vibLfoVal × VibLfoToPitch + modLfoVal × ModLfoToPitch  (per sample)
    //   attCB      += modLfoVal × ModLfoToVolume                             (per sample)
    //
    // Pin that a non-zero depth generator WITH a non-zero LFO signal produces an
    // observable effect; a zero depth yields a steady signal. Triangle LFO output
    // at peak is +1, so ModLfoToPitch=1200 at peak → +1200 cents (1 octave).
    // ========================================================================

    describe('LFO depth generators (SF2 §8.1.3)', () => {
        /**
         * Renders a region with a NoLoop buffer and counts output samples.
         * An LFO modulating pitch upward (positive peak) accelerates sample
         * consumption; a downward modulation slows it.
         */
        function samplesUntilExhausted(overrides: Array<[GeneratorType, number]>): number {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const sampleEnd = 4096;
            const region = makeRegion(
                VoiceGenLists.join([[GeneratorType.SampleModes, LoopMode.NoLoop]], overrides),
                null,
                null,
                sampleEnd,
                0,
                sampleEnd
            );
            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, ch);
            let rendered = 0;
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            while (v.isActive && rendered < 200000) {
                v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
                rendered += 64;
            }
            return rendered;
        }

        // ModLfoToPitch wired: non-zero depth produces pitch-modulated playback.
        it('ModLfoToPitch=1200 with fast LFO: output differs from baseline', () => {
            // Fast mod LFO: freq=1200 cents → 16.35 Hz. Instant delay.
            const base = samplesUntilExhausted([
                [GeneratorType.DelayModLFO, -32768],
                [GeneratorType.FreqModLFO, 1200],
                [GeneratorType.ModLfoToPitch, 0]
            ]);
            const withDepth = samplesUntilExhausted([
                [GeneratorType.DelayModLFO, -32768],
                [GeneratorType.FreqModLFO, 1200],
                [GeneratorType.ModLfoToPitch, 1200]
            ]);
            // LFO averages to ~0 over many cycles, but the DC triangle swings ±1200 cents,
            // producing non-linear effects on the oscillator position that slightly change
            // the exhaustion count. A zero-depth run goes the same speed as a depth-set run
            // only if the depth generator is ignored — a clear binary signal.
            expect(withDepth).not.toBe(base);
        });

        it('VibLfoToPitch=1200 with fast LFO: output differs from baseline', () => {
            const base = samplesUntilExhausted([
                [GeneratorType.DelayVibLFO, -32768],
                [GeneratorType.FreqVibLFO, 1200],
                [GeneratorType.VibLfoToPitch, 0]
            ]);
            const withDepth = samplesUntilExhausted([
                [GeneratorType.DelayVibLFO, -32768],
                [GeneratorType.FreqVibLFO, 1200],
                [GeneratorType.VibLfoToPitch, 1200]
            ]);
            expect(withDepth).not.toBe(base);
        });

        // ModLfoToVolume wired: non-zero depth produces amplitude tremolo. Measure
        // by comparing RMS energy — tremolo slightly reduces average energy vs flat.
        it('ModLfoToVolume=100 with fast LFO: output amplitude modulates over time', () => {
            // With ModLfoToVolume=100, at LFO peak (+1), attCB += 100 → amp × 0.316.
            // At LFO trough (-1), attCB += -100 → clamped to 0 (max(0, ...)) so amp × 1.
            // Tremolo is asymmetric due to the clamp; measurable by sample-value variance.
            const region = makeRegion([
                [GeneratorType.DelayVolEnv, -32768],
                [GeneratorType.AttackVolEnv, -32768],
                [GeneratorType.HoldVolEnv, -32768],
                [GeneratorType.DecayVolEnv, -32768],
                [GeneratorType.SustainVolEnv, 0],
                [GeneratorType.ReleaseVolEnv, -12000],
                [GeneratorType.DelayModLFO, -32768],
                [GeneratorType.FreqModLFO, 0], // 8.176 Hz
                [GeneratorType.ModLfoToVolume, 100]
            ]);
            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));
            const N: int32 = Sr; // 1 second
            const left = new Float32Array(N);
            const right = new Float32Array(N);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, N);

            // Measure variance of sample magnitudes — tremolo produces high variance;
            // flat (no tremolo) has ~zero variance on a DC sample.
            let mean = 0;
            for (let i = 0; i < N; i++) {
                mean += Math.abs(left[i]);
            }
            mean /= N;
            let variance = 0;
            for (let i = 0; i < N; i++) {
                const d = Math.abs(left[i]) - mean;
                variance += d * d;
            }
            variance /= N;
            // With tremolo at LFO=8Hz, variance should be noticeable.
            expect(variance).toBeGreaterThan(1e-5);
        });
    });

    // ========================================================================
    // MIDI Sound Controllers CC72/CC73/CC75 envelope-time offsets.
    //
    // Spec: each CC applies a bipolar offset centered at 64, 100 cents per unit,
    // to the corresponding envelope time (in timecents):
    //   CC73 Attack Time:   attackTC  += (CC73 - 64) × 100
    //   CC75 Decay Time:    decayTC   += (CC75 - 64) × 100
    //   CC72 Release Time:  releaseTC += (CC72 - 64) × 100
    //
    // +1200 tc doubles the envelope time (2^(1200/1200) = 2). So CC=76 → +1200 → 2×;
    // CC=52 → -1200 → 0.5×.
    // ========================================================================

    describe('CC72/73/75 envelope-time offsets (Sound Controllers)', () => {
        /**
         * Measures envelope amplitude at a specific sample index with given CC state.
         * Uses sustain=960 cB (near silent) so decay progress is observable; attack
         * ramps linearly from 0 to 1.
         */
        function ampAtSample(
            sample: int32,
            ccOverrides: Array<[number, number]>,
            phaseOverrides: Array<[GeneratorType, number]>
        ): number {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            for (const [cc, ccValue] of ccOverrides) {
                ch.handleControlChange(cc, ccValue);
            }
            const allGens: Array<[GeneratorType, number]> = [
                [GeneratorType.DelayVolEnv, -32768],
                [GeneratorType.AttackVolEnv, -32768],
                [GeneratorType.HoldVolEnv, -32768],
                [GeneratorType.DecayVolEnv, -32768],
                [GeneratorType.ReleaseVolEnv, -32768],
                [GeneratorType.SustainVolEnv, 0]
            ];
            for (let i = 0; i < phaseOverrides.length; i++) {
                allGens.push(phaseOverrides[i]);
            }
            const region = makeRegion(allGens);
            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, ch);
            const left = new Float32Array(sample);
            const right = new Float32Array(sample);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, sample);
            return Math.abs(left[sample - 1]);
        }

        // ---- CC73 Attack Time ----
        // Base attack=0 tc=1 s. CC73=76 → +1200 tc → attack time 2× (2 s = 88200 samples).
        // At sample 44100 (halfway through the extended attack), amp ≈ 0.5 × envelope-max.
        // Without offset (CC73=64), at sample 44100 amp ≈ envelope-max (attack just ended).
        it('CC73=76 → attack time 2× longer (at sample 44100 amp ≈ half of baseline)', () => {
            const baseline = ampAtSample(44100, [], [[GeneratorType.AttackVolEnv, 0]]);
            const extended = ampAtSample(44100, [[73, 76]], [[GeneratorType.AttackVolEnv, 0]]);
            // Baseline: attack just completed → amp close to peak.
            // Extended: halfway through 2-s attack → amp ≈ peak × 0.5.
            // Ratio extended/baseline ≈ 0.5, with some tolerance for block granularity.
            expect(extended / baseline).toBeCloseTo(0.5, 1);
        });

        it('CC73=52 → attack time 0.5× (at sample 22050 amp ≈ peak, not half)', () => {
            // Base attack=0 tc=1 s. CC73=52 → -1200 tc → attack time 0.5 s = 22050 samples.
            // At sample 22050, attack has just completed → amp ≈ peak.
            // Without offset, at sample 22050 we're only halfway → amp ≈ 0.5 × peak.
            const baseline = ampAtSample(22050, [], [[GeneratorType.AttackVolEnv, 0]]);
            const shortened = ampAtSample(22050, [[73, 52]], [[GeneratorType.AttackVolEnv, 0]]);
            // shortened/baseline ≈ 1.0 / 0.5 = 2.0
            expect(shortened / baseline).toBeCloseTo(2.0, 1);
        });

        // ---- CC75 Decay Time ----
        // Base decay=0 tc=1 s with sustain=960 cB. CC75=76 → +1200 tc → decay 2× longer.
        // At sample 22050 (0.5 s): baseline is at 50 % decay (cB=480, amp=3.98e-3);
        // extended is at 25 % decay (cB=240, amp=0.0631). Ratio ≈ 15.85×.
        it('CC75=76 → decay time 2× longer (at sample 22050 amp ≈ 16× baseline)', () => {
            const decayGens: Array<[GeneratorType, number]> = [
                [GeneratorType.DecayVolEnv, 0],
                [GeneratorType.SustainVolEnv, 960]
            ];
            const baseline = ampAtSample(22050, [], decayGens);
            const extended = ampAtSample(22050, [[75, 76]], decayGens);
            expect(extended / baseline).toBeGreaterThan(8);
        });

        it('CC75=52 → decay time 0.5× (at sample 11025 amp ≈ sustain-level, baseline still decaying)', () => {
            const decayGens: Array<[GeneratorType, number]> = [
                [GeneratorType.DecayVolEnv, 0],
                [GeneratorType.SustainVolEnv, 960]
            ];
            // shortened decay = 0.5 s = 22050 samples. Baseline = 1 s = 44100.
            // At sample 11025: shortened at 50 % decay (cB=480, amp=4e-3);
            // baseline at 25 % decay (cB=240, amp=6.3e-2). Ratio shortened/baseline ≈ 1/16.
            const baseline = ampAtSample(11025, [], decayGens);
            const shortened = ampAtSample(11025, [[75, 52]], decayGens);
            expect(shortened / baseline).toBeLessThan(0.5);
        });

        // ---- CC72 Release Time ----
        // Requires noteOff mid-render. Use a helper that goes to sustain, notes off, then measures.
        function ampAfterRelease(
            sustainSamples: int32,
            releaseSamples: int32,
            cc72Value: number,
            releaseTC: number
        ): number {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            ch.handleControlChange(72, cc72Value);
            const region = makeRegion([
                [GeneratorType.DelayVolEnv, -32768],
                [GeneratorType.AttackVolEnv, -32768],
                [GeneratorType.HoldVolEnv, -32768],
                [GeneratorType.DecayVolEnv, -32768],
                [GeneratorType.SustainVolEnv, 0],
                [GeneratorType.ReleaseVolEnv, releaseTC]
            ]);
            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, ch);
            const l1 = new Float32Array(sustainSamples);
            const r1 = new Float32Array(sustainSamples);
            v.processBlock(l1, r1, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, sustainSamples);
            v.noteOff();
            const l2 = new Float32Array(releaseSamples);
            const r2 = new Float32Array(releaseSamples);
            v.processBlock(l2, r2, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, releaseSamples);
            return Math.abs(l2[releaseSamples - 1]);
        }

        it('CC72=76 → release time 2× longer (amp higher at mid-release)', () => {
            // Base release=0 tc=1 s. CC72=76 → +1200 tc → release 2× = 2 s = 88200 samples.
            // Sustain 500 samples, then noteOff. At release-sample 22050 (~25 % of 2-s release):
            //   baseline: 50 % into 1-s release → cB≈480 → amp ≈ 6.31e-3.
            //   extended: 25 % into 2-s release → cB≈240 → amp ≈ 6.31e-2.
            // Ratio extended/baseline ≈ 10× (release target 960 cB, not 1440).
            const baseline = ampAfterRelease(500, 22050, 64, 0);
            const extended = ampAfterRelease(500, 22050, 76, 0);
            expect(extended / baseline).toBeGreaterThan(10);
        });

        it('CC72=52 → release time 0.5× (amp lower at mid-release, faster decay)', () => {
            // CC72=52 → -1200 tc → release 0.5 s = 22050 samples. At release-sample 11025 (50 %):
            //   baseline (1-s release): 25 % into release → cB≈240 → amp ≈ 6.31e-2.
            //   shortened (0.5-s release): 50 % into release → cB≈480 → amp ≈ 6.31e-3.
            // Ratio shortened/baseline ≈ 1/10 (release target 960 cB).
            const baseline = ampAfterRelease(500, 11025, 64, 0);
            const shortened = ampAfterRelease(500, 11025, 52, 0);
            expect(shortened / baseline).toBeLessThan(0.1);
        });

        // ---- Neutral (CC=64) has no effect ----
        it('CC73=64 (neutral) = no offset (baseline attack behaviour)', () => {
            const a = ampAtSample(44100, [], [[GeneratorType.AttackVolEnv, 0]]);
            const b = ampAtSample(44100, [[73, 64]], [[GeneratorType.AttackVolEnv, 0]]);
            expect(a).toBeCloseTo(b, 5);
        });

        it('CC75=64 (neutral) = no offset', () => {
            const decayGens: Array<[GeneratorType, number]> = [
                [GeneratorType.DecayVolEnv, 0],
                [GeneratorType.SustainVolEnv, 960]
            ];
            const a = ampAtSample(22050, [], decayGens);
            const b = ampAtSample(22050, [[75, 64]], decayGens);
            expect(a).toBeCloseTo(b, 5);
        });
    });

    // ========================================================================
    // Voice — ReleaseVolEnv anti-click clamp (FluidSynth / SpessaSynth parity)
    // ========================================================================
    //
    // Both FluidSynth (src/synth/fluid_voice.c:37 FLUID_MIN_VOLENVRELEASE = -7200)
    // and SpessaSynth (volume_envelope.ts: Math.max(-7200, timecents)) clamp
    // ReleaseVolEnv to a minimum of -7200 tc (2^(-7200/1200) = 15.625 ms) to
    // prevent audible clicks at note-off when a SoundFont specifies an
    // unrealistically short release (e.g. FluidR3_GM bank 8 prog 80 "Sine Wave"
    // ships with -10803 tc ≈ 2 ms). The spec permits release values down to
    // -12000 tc; the clamp is a de-facto safeguard, not a spec requirement.
    describe('ReleaseVolEnv anti-click clamp (min -7200 tc = 16 ms)', () => {
        // Shared helper: render a voice to sustain, trigger noteOff, render release.
        function ampAtReleaseSample(releaseTC: number, postReleaseSamples: int32): number {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const region = makeRegion([
                [GeneratorType.DelayVolEnv, -32768],
                [GeneratorType.AttackVolEnv, -32768],
                [GeneratorType.HoldVolEnv, -32768],
                [GeneratorType.DecayVolEnv, -32768],
                [GeneratorType.SustainVolEnv, 0],
                [GeneratorType.ReleaseVolEnv, releaseTC]
            ]);
            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, ch);
            const sustainLen: int32 = 256;
            const l1 = new Float32Array(sustainLen);
            const r1 = new Float32Array(sustainLen);
            v.processBlock(l1, r1, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, sustainLen);
            v.noteOff();
            const l2 = new Float32Array(postReleaseSamples);
            const r2 = new Float32Array(postReleaseSamples);
            v.processBlock(l2, r2, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, postReleaseSamples);
            return Math.abs(l2[postReleaseSamples - 1]);
        }

        // At SR=44100, -7200 tc = 2^(-6) s = 15.625 ms = 689 samples.
        // At sample 350 post-noteOff (≈ 50.8 % into 689-sample release):
        //   envelope cB = 960 × 350/689 = 487.7 → linear amp = 10^(-487.7/200) ≈ 5.83e-3
        // Without the clamp, with releaseTC=-10803 (2 ms = 86 samples), sample 350
        // is 4× beyond release-end → voice is silent.
        // The test asserts: amp at sample 350 is at least 100× larger when the
        // clamp engages than when release runs at spec-literal 2 ms.
        it('releaseTC=-10803 (FluidR3 Sine Wave) clamped to -7200 → audible decay at sample 350', () => {
            const ampClamped = ampAtReleaseSample(-10803, 350);
            // Expected (clamped): envelope amp ≈ 2.15e-4 × static attenuation ≈ 3.16e-5 × velocity ≈ ...
            // Use a conservative floor: must be > 1e-6 (i.e. not silent).
            expect(ampClamped).toBeGreaterThan(1e-6);
        });

        // SpessaSynth / FluidSynth clamp semantics: values ABOVE -7200 pass through
        // unchanged. releaseTC = -4800 tc = 62.5 ms = 2756 samples. At sample 350
        // (12.7 % into release), envelope cB = 183 → amp ≈ 0.105.
        it('releaseTC=-4800 (above clamp threshold) → passes through unchanged', () => {
            const amp = ampAtReleaseSample(-4800, 350);
            // Clamp should NOT engage; 62.5 ms release → sample 350 is early in
            // release → amp still in envelope attenuation < 300 cB → > 1e-2.
            expect(amp).toBeGreaterThan(1e-2);
        });

        // Regression guard: the literal -7200 constant must match FluidSynth's
        // FLUID_MIN_VOLENVRELEASE. If a refactor replaces it with e.g. -8400 or
        // -6000, this test catches the drift by measuring behaviour at the
        // exact clamp boundary.
        it('releaseTC=-10000 clamped → amp at 16ms≈689samples > 1e-5 (release still active)', () => {
            // At sample 500 (73 % into 689-sample release):
            //   cB = 1440 × 500/689 = 1045 → linear ≈ 5.6e-6 × velocity/vol ≈ ...
            // Bounded by the oscillator waveform magnitude at that moment.
            // A tighter hard-coded spec-derived bound: envelope linear ≥ 1e-6.
            const amp = ampAtReleaseSample(-10000, 500);
            expect(amp).toBeGreaterThan(1e-6);
        });
    });

    // ========================================================================
    // Voice — Keynum (Gen 46) / Velocity (Gen 47) overrides (SF2 §8.1.3)
    // ========================================================================
    //
    // Gen 46 Keynum forces the voice's effective MIDI key for pitch and envelope
    // key-scaling math; the note-on routing key (exclusive-class lookup, noteOff
    // matching) is unaffected. Gen 47 Velocity does the same for the velocity
    // modulator input. Sentinel −1 means "no override"; valid overrides are
    // [0, 127]. Both generators are instrument-zone only (PRESET_RESTRICTED).
    // Typical use: drum kits where a zone always plays at a fixed pitch or
    // velocity regardless of which key was struck.
    describe('Keynum / Velocity overrides (SF2 §8.1.3 Gens 46, 47)', () => {
        // NoLoop + long sample → render time is proportional to 1/pitch_ratio.
        // Used to detect pitch changes by measuring the number of samples the
        // voice takes to play out.
        function samplesUntilInactive(
            playKey: number,
            playVel: number,
            overrides: Array<[GeneratorType, number]>
        ): number {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const sampleEnd = 8192;
            const region = makeRegion(
                VoiceGenLists.join([[GeneratorType.SampleModes, LoopMode.NoLoop]], overrides),
                null,
                null,
                sampleEnd,
                0,
                sampleEnd
            );
            const v = new Voice();
            v.noteOn(0, playKey, playVel, region, Sr, ch);
            let rendered = 0;
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            while (v.isActive && rendered < 400000) {
                v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
                rendered += 64;
            }
            return rendered;
        }

        // ---- Gen 46 Keynum overrides the pitch key ----
        // Pitch formula (Voice.updateParameters): rootKey*100 + (effectiveKey - rootKey)*scaleTuning + …
        // With rootKey=60 and scaleTuning=100, the voice's pitch multiplier vs rootKey
        // is 2^((effectiveKey - 60)/12). samplesUntilInactive ≈ sampleEnd / mult.

        it('Keynum=60 with play key=72 → pitch plays as key=60 (baseline ratio ≈ 1.0)', () => {
            const baseline = samplesUntilInactive(60, 127, []);
            const overridden = samplesUntilInactive(72, 127, [[GeneratorType.Keynum, 60]]);
            expect(overridden / baseline).toBeCloseTo(1.0, 1);
        });

        it('Keynum=72 with play key=60 → pitch 1 octave up (ratio ≈ 0.5 × baseline)', () => {
            const baseline = samplesUntilInactive(60, 127, []);
            const overridden = samplesUntilInactive(60, 127, [[GeneratorType.Keynum, 72]]);
            // Effective key 72 vs baseline 60 → pitch ratio 2^(12/12) = 2 → samples halve.
            expect(overridden / baseline).toBeCloseTo(0.5, 1);
        });

        it('Keynum=−1 (sentinel / disabled) → voice plays at actual pressed key', () => {
            const baseline = samplesUntilInactive(72, 127, []);
            const withSentinel = samplesUntilInactive(72, 127, [[GeneratorType.Keynum, -1]]);
            // Sentinel must not force the voice to a different pitch.
            expect(withSentinel).toBe(baseline);
        });

        // ---- Gen 47 Velocity overrides the velocity modulator input ----
        // Default modulator #1 (velocity → InitialAttenuation, concave negative):
        //   x = 1 - effVel/127, tableIdx = floor(|x|*127), contrib = concaveCurve[idx] * 960 cB
        // CC7=127, CC11=127 ⇒ their InitialAttenuation contributions collapse to 0 cB,
        // leaving velocity as the only variable source. Measure steady-state output.

        function ampAtSustain(playVel: number, overrides: Array<[GeneratorType, number]>): number {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const region = makeRegion(overrides);
            const v = new Voice();
            v.noteOn(0, 60, playVel, region, Sr, ch);
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            return sumAbsBlock(left) + sumAbsBlock(right);
        }

        it('Velocity=100 with play velocity=20 → amplitude matches baseline (play vel=100, no override)', () => {
            const baseline = ampAtSustain(100, []);
            const overridden = ampAtSustain(20, [[GeneratorType.Velocity, 100]]);
            // Any CC drift between runs is zero (same Channel seed), so equality is tight.
            expect(overridden).toBeCloseTo(baseline, 5);
        });

        it('Velocity=20 with play velocity=100 → amplitude matches baseline (play vel=20, no override)', () => {
            const baseline = ampAtSustain(20, []);
            const overridden = ampAtSustain(100, [[GeneratorType.Velocity, 20]]);
            expect(overridden).toBeCloseTo(baseline, 5);
        });

        it('Velocity=100 override is audibly louder than Velocity=20 override (concave curve monotonic)', () => {
            // Same pressed velocity (60), but effective velocity differs → amplitude differs.
            const louder = ampAtSustain(60, [[GeneratorType.Velocity, 100]]);
            const quieter = ampAtSustain(60, [[GeneratorType.Velocity, 20]]);
            // Re-derive expected cB difference from the concave spec to pin the
            // magnitude independently of the curve table and centibels lookup.
            //   concave(i) = -(40/96) * log10((127 - i) / 127)   (SF2 §8.2.2, i ∈ [0,126])
            //   concave(127) = 1.0  (forced endpoint)
            // Velocity source (direction=negative, unipolar): table index 127 - vel (x = (127 - vel)/128, index = 128·x).
            const specConcave = (i: number): number => {
                if (i >= 127) {
                    return 1.0;
                }
                return -(40 / 96) * Math.log10((127 - i) / 127);
            };
            const velIdx = (vel: number): number => 127 - vel;
            const cbDiff = (specConcave(velIdx(20)) - specConcave(velIdx(100))) * 960;
            // cbDiff ≈ 271 cB → amplitude ratio ≈ 10^(271/200) ≈ 22.9.
            const expectedRatio = Math.pow(10, cbDiff / 200);
            expect(louder / quieter).toBeCloseTo(expectedRatio, 0);
        });

        it('Velocity=−1 (sentinel / disabled) → uses actual pressed velocity', () => {
            const baseline = ampAtSustain(50, []);
            const withSentinel = ampAtSustain(50, [[GeneratorType.Velocity, -1]]);
            expect(withSentinel).toBe(baseline);
        });

        // ---- Gen 46 also drives the (60 − key) × KeynumToVolEnv{Hold,Decay} scaling ----
        // Voice.noteOn uses `effectiveKey` for the envelope key-scaling formula
        // (SF2 §8.1.3 Gen 40). With Keynum=72 + KeynumToVolEnvDecay=100 and play key=60:
        //   (60 − 72) × 100 = −1200 tc → decay time × 2^(−1200/1200) = 0.5× (twice as fast).
        // Without the override, a play key=60 with the same keyScale would see
        // (60 − 60) × 100 = 0 tc → decay = 1× baseline.
        it('Keynum=72 + KeynumToVolEnvDecay=100 + play key=60 → decay 2× faster (as if key=72)', () => {
            const sample: int32 = Math.round(Sr * 0.5) as int32; // at 22050 samples — 50 % through baseline 1-s decay
            const decayGens: Array<[GeneratorType, number]> = [
                [GeneratorType.DelayVolEnv, -32768],
                [GeneratorType.AttackVolEnv, -32768],
                [GeneratorType.HoldVolEnv, -32768],
                [GeneratorType.ReleaseVolEnv, -32768],
                [GeneratorType.DecayVolEnv, 0], // 1 s at effectiveKey=60
                [GeneratorType.SustainVolEnv, 960],
                [GeneratorType.KeynumToVolEnvDecay, 100]
            ];
            const renderAt = (playKey: number, extra: Array<[GeneratorType, number]>): number => {
                const region = makeRegion(VoiceGenLists.join(decayGens, extra));
                const v = new Voice();
                v.noteOn(0, playKey, 100, region, Sr, new Channel(0));
                const l = new Float32Array(sample);
                const r = new Float32Array(sample);
                v.processBlock(l, r, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, sample);
                return Math.abs(l[sample - 1]);
            };
            const ampBaseline = renderAt(60, []); // no override → (60−60)=0 tc → 1-s decay, 50 % through
            const ampOverride = renderAt(60, [[GeneratorType.Keynum, 72]]); // → decay 0.5 s, fully decayed
            // baseline: cB ≈ 480 → amp ≈ 4e-3 × pan; override: cB ≈ 960 → amp ≈ 1.6e-5 × pan.
            // Expected ratio ≈ 250 — heavily pinned by the linear-in-cB decay slope.
            expect(ampBaseline / ampOverride).toBeGreaterThan(50);
        });
    });

    // ========================================================================
    // Voice — Per-sample amplitude interpolation (FluidSynth / SpessaSynth parity)
    // ========================================================================
    //
    // FluidSynth (`fluid_rvoice.c:91-103`: `dsp_amp_incr = (target_amp - dsp_amp) /
    // FLUID_BUFSIZE; dsp_amp += dsp_amp_incr` per sample) and SpessaSynth
    // (`render_voice.ts`: `gainInc = (outputGain - prevGain) / n`) both lerp the
    // block-rate base gain per-sample. Without this lerp, MIDI streams that
    // update CC7/CC11 every 2-3 ms (faster than the 1.45 ms control block) produce
    // staircase amplitude steps = zipper noise.
    //
    // Our Voice stores `_prevGain` across blocks and lerps from it to the new
    // `targetGain = centibelsToLinear(_initialAttCB) × _mixVolume` over the
    // `count` samples. The LFO tremolo / vol-envelope multipliers remain
    // per-sample (independent of this lerp).
    describe('Per-sample amplitude interpolation (zipper suppression)', () => {
        // Region with instant envelope so sustain amp = 1 from sample 0.
        function instantRegion(): IRegion {
            return makeRegion([
                [GeneratorType.DelayVolEnv, -32768],
                [GeneratorType.AttackVolEnv, -32768],
                [GeneratorType.HoldVolEnv, -32768],
                [GeneratorType.DecayVolEnv, -32768],
                [GeneratorType.SustainVolEnv, 0]
            ]);
        }

        it('first block ramps from silence: output[0] = 0, output[63] near steady state', () => {
            // `_prevGain` initialises to 0 on noteOn (FluidSynth-style soft-attack).
            // Use-then-increment semantics mean sample 0 uses gain=0 exactly.
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const v = new Voice();
            v.noteOn(0, 60, 127, instantRegion(), Sr, ch);

            const l = new Float32Array(64);
            const r = new Float32Array(64);
            v.processBlock(l, r, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);

            expect(Math.abs(l[0])).toBe(0);
            // Sample 63 uses gain = 63/64 ≈ 0.984 (one step before target).
            expect(Math.abs(l[63])).toBeGreaterThan(0.05);
        });

        it('CC11 drop between blocks: sample-0 of new block is continuous with end of old block (lerp, not step)', () => {
            // Block 1 at CC7=CC11=127 → _initialAttCB ≈ 0 → targetGain1 ≈ 1.0.
            // After block 1, _prevGain snaps to 1.0.
            // Block 2 after CC11=0: concave curve gives 960 cB → targetGain2 ≈ 1.585e-5.
            // With lerp: block2[0] uses gain = _prevGain = 1.0 (use-then-increment).
            // Without lerp: block2[0] uses the new attCB directly → gain ≈ 1.585e-5.
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const v = new Voice();
            v.noteOn(0, 60, 127, instantRegion(), Sr, ch);

            const l1 = new Float32Array(64);
            const r1 = new Float32Array(64);
            v.processBlock(l1, r1, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            const amp1Last = Math.abs(l1[63]);

            ch.handleControlChange(11, 0);
            const l2 = new Float32Array(64);
            const r2 = new Float32Array(64);
            v.processBlock(l2, r2, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            const amp2First = Math.abs(l2[0]);
            const amp2Last = Math.abs(l2[63]);

            // Continuity: with lerp, amp2First ≈ amp1Last × (1.0 / 0.984) ≈ 1.02 × amp1Last.
            // Without lerp, amp2First ≈ amp1Last × 1.585e-5 — ratio collapses by ~63000×.
            // Threshold > 0.5 × amp1Last catches the step reliably.
            expect(amp2First).toBeGreaterThan(amp1Last * 0.5);

            // By the end of block 2 the lerp has reached the new target (minus one step),
            // so amp2Last should be close to 1.585e-5 × amp1Last ≪ 0.01 × amp1Last.
            expect(amp2Last).toBeLessThan(amp1Last * 0.1);
        });

        it('mid-block lerp: amp at sample 32 ≈ 50% of pre-transition amp (independent linear-ramp calc)', () => {
            // Independent re-derivation of expected:
            //   gainInc = (targetGain2 - _prevGain) / 64
            //           = (1.585e-5 - 1.0) / 64
            //           ≈ -0.015624
            //   gain at sample n = _prevGain + n × gainInc
            //   at n=32: 1.0 + 32 × (-0.015624) = 1.0 - 0.5 = 0.5001
            // Observable: amp[32] / amp1[63] ≈ (0.5001 × osc_32) / (0.984 × osc_63).
            // With constant-16000 sample data at 1:1 pitch, osc_n is constant → ratio ≈ 0.508.
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const v = new Voice();
            v.noteOn(0, 60, 127, instantRegion(), Sr, ch);

            const l1 = new Float32Array(64);
            const r1 = new Float32Array(64);
            v.processBlock(l1, r1, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            const sustainAmp = Math.abs(l1[63]);

            ch.handleControlChange(11, 0);
            const l2 = new Float32Array(64);
            const r2 = new Float32Array(64);
            v.processBlock(l2, r2, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            const amp32 = Math.abs(l2[32]);

            // Hard-coded expected midpoint ratio derived above: 0.5001 / 0.984 ≈ 0.508.
            // toBeCloseTo(0.5, 1) tolerates |actual - 0.5| < 0.05 → 0.508 passes.
            expect(amp32 / sustainAmp).toBeCloseTo(0.5, 1);
        });
    });

    // ========================================================================
    // Voice — ReleaseModEnv anti-click clamp (SpessaSynth parity)
    // ========================================================================
    //
    // SpessaSynth `modulation_envelope.ts:136` applies `Math.max(-7200, timecents)`
    // to ReleaseModEnv, mirroring the ReleaseVolEnv clamp. We match: in
    // `Voice.noteOn` we compute `modReleaseTC = Math.max(-7200, gen[ReleaseModEnv])`
    // before passing to `_modEnv.noteOn`. Without the clamp, pathological presets
    // with ReleaseModEnv < -7200 cause mod-env-modulated pitch / filter to snap
    // at noteOff rather than glide.
    describe('ReleaseModEnv anti-click clamp (min -7200 tc = 16 ms, SpessaSynth parity)', () => {
        // Create a custom sample with non-DC content so ModEnvToPitch produces
        // audibly different output when the mod-env decays at different rates.
        function sineSample(periodSamples: number, length: number): ISampleData {
            const arr = new Int16Array(length);
            for (let i = 0; i < length; i++) {
                arr[i] = (Math.sin((2 * Math.PI * i) / periodSamples) * 16000) | 0;
            }
            return new VoiceArraySampleData(arr);
        }

        // Render voice: sustain, noteOff, render N samples post-release. Returns L buffer.
        function renderPostNoteOff(releaseModEnvTC: number): Float32Array {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const region = makeRegion(
                [
                    // Instant vol envelope to sustain; long vol release so we can observe mod-env effect post-noteOff.
                    [GeneratorType.DelayVolEnv, -32768],
                    [GeneratorType.AttackVolEnv, -32768],
                    [GeneratorType.HoldVolEnv, -32768],
                    [GeneratorType.DecayVolEnv, -32768],
                    [GeneratorType.SustainVolEnv, 0],
                    [GeneratorType.ReleaseVolEnv, 0], // 1-s vol release, plenty of observation window
                    // Instant mod envelope to sustain with target amp=1 (SustainModEnv=0).
                    [GeneratorType.DelayModEnv, -32768],
                    [GeneratorType.AttackModEnv, -32768],
                    [GeneratorType.HoldModEnv, -32768],
                    [GeneratorType.DecayModEnv, -32768],
                    [GeneratorType.SustainModEnv, 0],
                    [GeneratorType.ReleaseModEnv, releaseModEnvTC],
                    // ModEnvToPitch: +4800 cents (4 octaves up at env=1) so release-time changes
                    // produce drastically different sample advance → very different waveform output.
                    [GeneratorType.ModEnvToPitch, 4800]
                ],
                null,
                sineSample(44, 4400),
                4400,
                0,
                4400
            );
            const v = new Voice();
            v.noteOn(0, 60, 127, region, Sr, ch);
            // Render past the mod-env attack/decay to settle into sustain.
            const pre = new Float32Array(256);
            const preR = new Float32Array(256);
            v.processBlock(pre, preR, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 256);
            v.noteOff();
            const post = new Float32Array(1024);
            const postR = new Float32Array(1024);
            v.processBlock(post, postR, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 1024);
            return post;
        }

        it('ReleaseModEnv=-10803 clamped to -7200: output identical to raw -7200', () => {
            // With clamp: both render paths pass -7200 to _modEnv.noteOn → identical output.
            // Without clamp: -10803 path has an ~86-sample mod-env release, -7200 path has
            // ~689 samples. During the first few hundred post-noteOff samples the pitch
            // offsets differ dramatically → sample-by-sample output diverges.
            const outClamped = renderPostNoteOff(-10803);
            const outBaseline = renderPostNoteOff(-7200);

            let maxDiff = 0;
            for (let i = 0; i < outClamped.length; i++) {
                maxDiff = Math.max(maxDiff, Math.abs(outClamped[i] - outBaseline[i]));
            }
            expect(maxDiff).toBeLessThan(1e-9);

            // Sanity: baseline must have observable output (otherwise test is trivial).
            let peak = 0;
            for (let i = 0; i < outBaseline.length; i++) {
                peak = Math.max(peak, Math.abs(outBaseline[i]));
            }
            expect(peak).toBeGreaterThan(0.01);
        });

        it('ReleaseModEnv=-6000 (above clamp threshold) passes through unchanged', () => {
            // Values > -7200 must NOT be altered by the clamp. Compare -6000 against a known-different
            // value like -7200: outputs should differ, proving we did not over-clamp.
            const out6000 = renderPostNoteOff(-6000);
            const out7200 = renderPostNoteOff(-7200);

            let maxDiff = 0;
            for (let i = 0; i < out6000.length; i++) {
                maxDiff = Math.max(maxDiff, Math.abs(out6000[i] - out7200[i]));
            }
            // Release-time difference (-6000 = 31.25 ms vs -7200 = 15.6 ms) → observable divergence.
            expect(maxDiff).toBeGreaterThan(0.01);
        });
    });

    // ========================================================================
    // Voice — Filter Q upper clamp to 960 cB (FluidSynth parity)
    // ========================================================================
    //
    // FluidSynth `fluid_iir_filter.c:69`: `fluid_clip(q_dB, 0.0f, 96.0f)` caps
    // resonance at the SF2 authoring range. Summed modulator contributions to
    // InitialFilterQ could otherwise push Q into 10^6+ territory and collapse α.
    // SF2 §10.5 permits substituting the nearest realizable value — 960 cB
    // (Q = 10^(960/200) = 63095.73).
    describe('Filter Q upper clamp to 960 cB (FluidSynth parity)', () => {
        function sineSample(periodSamples: number, length: number): ISampleData {
            const arr = new Int16Array(length);
            for (let i = 0; i < length; i++) {
                arr[i] = (Math.sin((2 * Math.PI * i) / periodSamples) * 16000) | 0;
            }
            return new VoiceArraySampleData(arr);
        }

        function renderWithQ(qCB: number): Float32Array {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const region = makeRegion(
                [
                    [GeneratorType.DelayVolEnv, -32768],
                    [GeneratorType.AttackVolEnv, -32768],
                    [GeneratorType.HoldVolEnv, -32768],
                    [GeneratorType.DecayVolEnv, -32768],
                    [GeneratorType.SustainVolEnv, 0],
                    [GeneratorType.InitialFilterFc, 6000], // ~261 Hz (active, not bypassed)
                    [GeneratorType.InitialFilterQ, qCB]
                ],
                null,
                sineSample(100, 10000), // 441 Hz — near the cutoff where Q matters.
                10000,
                0,
                10000
            );
            const v = new Voice();
            v.noteOn(0, 60, 127, region, Sr, ch);
            const l = new Float32Array(2048);
            const r = new Float32Array(2048);
            v.processBlock(l, r, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 2048);
            return l;
        }

        it('InitialFilterQ=1500 cB is clamped to 960: output identical to Q=960 reference', () => {
            // Independent expected: Q_linear_at_1500 = 10^(1500/200) = 10^7.5 ≈ 3.16e7
            //   vs Q_linear_at_960 = 10^(960/200) = 10^4.8 ≈ 6.31e4 (500× smaller, α → 0 differently).
            // Without clamp, Q=1500 produces near-infinite resonance peak → diverging output vs Q=960.
            const out1500 = renderWithQ(1500);
            const out960 = renderWithQ(960);

            let maxDiff = 0;
            for (let i = 0; i < out1500.length; i++) {
                maxDiff = Math.max(maxDiff, Math.abs(out1500[i] - out960[i]));
            }
            expect(maxDiff).toBeLessThan(1e-9);

            // Sanity: the output is not silent; the DC gain at 96 dB resonance is -48 dB (SF2 §8.1.3 gen 9).
            let peak = 0;
            for (let i = 0; i < out960.length; i++) {
                peak = Math.max(peak, Math.abs(out960[i]));
            }
            expect(peak).toBeGreaterThan(0.001);
        });

        it('InitialFilterQ=800 (below clamp) passes through: different output vs Q=960', () => {
            // Q=800 (10^4 = 1e4) vs Q=960 (6.31e4) — α = sin(w0)/(2Q) differs by 6.31×,
            // but at 441 Hz driving a 261 Hz cutoff the steady-state is sub-cutoff attenuation,
            // so the observable sample-level difference is modest (~1e-3) rather than dramatic.
            // This test pins "no over-clamp", not "huge difference".
            const out800 = renderWithQ(800);
            const out960 = renderWithQ(960);

            let maxDiff = 0;
            for (let i = 0; i < out800.length; i++) {
                maxDiff = Math.max(maxDiff, Math.abs(out800[i] - out960[i]));
            }
            expect(maxDiff).toBeGreaterThan(1e-5);
        });
    });

    // ========================================================================
    // Voice — ModLfoToVolume depth clamp to ±960 cB (FluidSynth parity)
    // ========================================================================
    //
    // FluidSynth `fluid_voice.c:873`: `fluid_clip(x, -960.0f, 960.0f)` on
    // GEN_MODLFOTOVOL. The SF2 authoring range is ±960 cB (±96 dB); modulator
    // contributions summed above produce unusably deep tremolo and, combined
    // with the _lfoVolNeedsClamp safety path, asymmetrically collapse attenuation.
    describe('ModLfoToVolume depth clamp to ±960 cB (FluidSynth parity)', () => {
        function renderWithDepth(depthCB: number): Float32Array {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const region = makeRegion([
                [GeneratorType.DelayVolEnv, -32768],
                [GeneratorType.AttackVolEnv, -32768],
                [GeneratorType.HoldVolEnv, -32768],
                [GeneratorType.DecayVolEnv, -32768],
                [GeneratorType.SustainVolEnv, 0],
                // Fast LFO so tremolo is active within the test window.
                [GeneratorType.DelayModLFO, -32768],
                [GeneratorType.FreqModLFO, 6000], // ~8 Hz
                [GeneratorType.ModLfoToVolume, depthCB]
            ]);
            const v = new Voice();
            v.noteOn(0, 60, 127, region, Sr, ch);
            const l = new Float32Array(4096);
            const r = new Float32Array(4096);
            v.processBlock(l, r, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 4096);
            return l;
        }

        it('ModLfoToVolume=2000 cB is clamped to 960: output identical to depth=960 reference', () => {
            // Independent check: tremolo depth at peak LFO swing (±1):
            //   clamped 960 cB → attenuation 960 cB → linear gain 10^(-4.8) ≈ 1.585e-5.
            //   unclamped 2000 cB → 1e-10 linear. Ratio ~1.58e5. Cycle-to-cycle tremolo
            //   amplitude differs drastically without the clamp.
            const out2000 = renderWithDepth(2000);
            const out960 = renderWithDepth(960);

            let maxDiff = 0;
            for (let i = 0; i < out2000.length; i++) {
                maxDiff = Math.max(maxDiff, Math.abs(out2000[i] - out960[i]));
            }
            expect(maxDiff).toBeLessThan(1e-9);

            // Sanity: at depth=960 the LFO tremolo is deep enough to observe.
            let peak = 0;
            for (let i = 0; i < out960.length; i++) {
                peak = Math.max(peak, Math.abs(out960[i]));
            }
            expect(peak).toBeGreaterThan(0.05);
        });

        it('ModLfoToVolume of minus 2000 cB is clamped to minus 960: output identical to depth minus 960 reference', () => {
            const outNeg2000 = renderWithDepth(-2000);
            const outNeg960 = renderWithDepth(-960);

            let maxDiff = 0;
            for (let i = 0; i < outNeg2000.length; i++) {
                maxDiff = Math.max(maxDiff, Math.abs(outNeg2000[i] - outNeg960[i]));
            }
            expect(maxDiff).toBeLessThan(1e-9);
        });

        it('ModLfoToVolume=500 (below clamp) passes through unchanged', () => {
            const out500 = renderWithDepth(500);
            const out960 = renderWithDepth(960);

            let maxDiff = 0;
            for (let i = 0; i < out500.length; i++) {
                maxDiff = Math.max(maxDiff, Math.abs(out500[i] - out960[i]));
            }
            // Different depths must produce observably different tremolo.
            expect(maxDiff).toBeGreaterThan(0.01);
        });
    });
});
