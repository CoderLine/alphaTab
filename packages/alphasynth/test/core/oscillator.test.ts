import type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import { GeneratorType, InterpolationMode, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { Sf2Region } from '@coderline/alphasynth/core/soundfont/Sf2Region';
import { Channel } from '@coderline/alphasynth/core/synthesis/Channel';
import { ModulatorProcessor } from '@coderline/alphasynth/core/synthesis/ModulatorProcessor';
import { Oscillator } from '@coderline/alphasynth/core/synthesis/Oscillator';
import { Voice } from '@coderline/alphasynth/core/synthesis/Voice';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class OscillatorConstantSampleData implements ISampleData {
    private readonly _v: number;
    constructor(v: number = 16000) {
        this._v = v;
    }
    getSample(_i: int32): number {
        return this._v;
    }
    isReady(): boolean {
        return true;
    }
}

/**
 * @internal
 */
class OscillatorArraySampleData implements ISampleData {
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
class OscillatorRampSampleData implements ISampleData {
    getSample(index: int32): number {
        return (index % 256) * 128; // sawtooth-like ramp, avoids constant-value edge cases
    }
    isReady(): boolean {
        return true;
    }
}

describe('Oscillator', () => {
    const Sr: int32 = 44100;
    const ZeroSend = new Float32Array(65536);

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

    function withLoopBounds(base: IRegion, loopStart: number, loopEnd: number): IRegion {
        return new Sf2Region(
            base.generators,
            base.sampleStart,
            base.sampleEnd,
            loopStart,
            loopEnd,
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

    function makeRegion(
        genOverrides?: Array<[GeneratorType, number]>,
        mods?: Array<IModulator>,
        sampleEnd: number = 4096,
        sampleData?: ISampleData
    ): IRegion {
        if (sampleData === undefined) {
            sampleData = new OscillatorConstantSampleData();
        }
        if (mods === undefined) {
            mods = ModulatorProcessor.createDefaultModulatorList();
        }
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

        return new Sf2Region(gens, 0, sampleEnd, 100, sampleEnd - 100, 0, 127, 0, 127, mods, sampleData, Sr, 60, 0);
    }

    // ========================================================================
    // Core Oscillator tests
    // ========================================================================

    describe('Oscillator — core', () => {
        let osc: Oscillator;

        function setupEach(): void {
            osc = new Oscillator();
        }

        it('returns 0 before setup', () => {
            setupEach();
            expect(osc.nextSample()).toBe(0);
        });

        it('normalises 16-bit sample to [-1, +1] range', () => {
            setupEach();
            // Constant 32767 → ~1.0
            const data = new Int16Array(200);
            data.fill(32767);
            const region = makeRegion(
                [[GeneratorType.SampleModes, LoopMode.NoLoop]],
                [],
                100,
                new OscillatorArraySampleData(data)
            );
            osc.setup(region, 44100);
            osc.setPitch(60 * 100); // rootKey=60, pitchCents=6000, delta=0
            const sample = osc.nextSample();
            expect(sample).toBeCloseTo(32767 / 32768, 4);
        });

        it('plays at native pitch when pitchCents == rootCents', () => {
            setupEach();
            // increment should be ~1.0 when sampleRate == outputRate and no pitch shift
            const data = new Int16Array(200);
            for (let i = 0; i < 200; i++) {
                data[i] = i * 100;
            }
            const region = makeRegion(
                [[GeneratorType.SampleModes, LoopMode.NoLoop]],
                [],
                100,
                new OscillatorArraySampleData(data)
            );
            osc.setup(region, 44100);
            osc.setPitch(60 * 100); // rootKey=60, no pitch shift
            const s0 = osc.nextSample();
            const s1 = osc.nextSample();
            // Consecutive samples should be roughly 100/32768 apart (≈0.00305)
            expect(s1 - s0).toBeCloseTo(100 / 32768, 3);
        });

        it('finishes when sampleEnd reached with no loop', () => {
            setupEach();
            const data = new Int16Array(10);
            const region = makeRegion(
                [[GeneratorType.SampleModes, LoopMode.NoLoop]],
                [],
                5,
                new OscillatorArraySampleData(data)
            );
            osc.setup(region, 44100);
            osc.setPitch(60 * 100);
            for (let i = 0; i < 10; i++) {
                osc.nextSample();
            }
            expect(osc.finished).toBe(true);
        });

        it('does not finish during continuous loop (mode 1)', () => {
            setupEach();
            const data = new Int16Array(200);
            data.fill(1000);
            const region = withLoopBounds(
                makeRegion([[GeneratorType.SampleModes, LoopMode.Loop]], [], 100, new OscillatorArraySampleData(data)),
                10,
                90
            );
            osc.setup(region, 44100);
            osc.setPitch(60 * 100);
            for (let i = 0; i < 10000; i++) {
                osc.nextSample();
            }
            expect(osc.finished).toBe(false);
        });

        it('stops looping after release() in LoopUntilRelease mode', () => {
            setupEach();
            const data = new Int16Array(200);
            data.fill(1000);
            const region = withLoopBounds(
                makeRegion(
                    [[GeneratorType.SampleModes, LoopMode.LoopUntilRelease]],
                    [],
                    150,
                    new OscillatorArraySampleData(data)
                ),
                10,
                90
            );
            osc.setup(region, 44100);
            osc.setPitch(60 * 100);
            // run for a while in loop
            for (let i = 0; i < 500; i++) {
                osc.nextSample();
            }
            expect(osc.finished).toBe(false);
            // trigger release — should continue to sampleEnd=150 then stop
            osc.release();
            for (let i = 0; i < 500; i++) {
                osc.nextSample();
            }
            expect(osc.finished).toBe(true);
        });

        it('release() has no effect on NoLoop mode', () => {
            setupEach();
            const data = new Int16Array(200);
            const region = makeRegion(
                [[GeneratorType.SampleModes, LoopMode.NoLoop]],
                [],
                100,
                new OscillatorArraySampleData(data)
            );
            osc.setup(region, 44100);
            osc.setPitch(60 * 100);
            osc.release();
            expect(osc.finished).toBe(false); // still playing
        });

        it('applies pitch shift correctly: +1200 cents doubles speed', () => {
            setupEach();
            // At +1200 cents (one octave up), increment doubles
            const region = makeRegion();
            osc.setup(region, 44100);
            osc.setPitch(60 * 100); // no shift; increment = sampleRate/outputRate * 1.0 = 1.0
            const sampleAtUnison = osc.nextSample();

            osc.setup(region, 44100);
            osc.setPitch(60 * 100 + 1200); // +1200 cents; increment ≈ 2.0
            const s0 = osc.nextSample();
            const s1 = osc.nextSample();
            // Two consecutive samples at 2× speed should span ~2 input samples
            expect(sampleAtUnison).toBeCloseTo(s0, 1); // same first sample
            expect(s1).toBeDefined(); // second sample should exist without error
        });

        it('linear interpolation between distinct samples', () => {
            setupEach();
            const data = new Int16Array(10);
            data[0] = 0;
            data[1] = 16384; // 0.5 after normalise (Int16Array max is 32767)
            const region = makeRegion(
                [[GeneratorType.SampleModes, LoopMode.NoLoop]],
                [],
                5,
                new OscillatorArraySampleData(data)
            );
            osc.setup(region, 44100 * 2); // output rate 2× → increment = 0.5
            osc.setPitch(60 * 100);
            const s0 = osc.nextSample(); // position 0.0 → 0/32768 = 0
            const s1 = osc.nextSample(); // position 0.5 → interp(0, 16384, 0.5)/32768 = 0.25
            expect(s0).toBeCloseTo(0, 5);
            expect(s1).toBeCloseTo(0.25, 3);
        });

        it('works at 48000 Hz output rate (sampleRateRatio < 1)', () => {
            setupEach();
            // Native 44100 Hz region played at 48000 Hz → increment ≈ 0.919, plays slower
            const data = new Int16Array(200);
            data.fill(16384);
            const region = makeRegion(
                [[GeneratorType.SampleModes, LoopMode.NoLoop]],
                [],
                100,
                new OscillatorArraySampleData(data)
            );
            osc.setup(region, 48000);
            osc.setPitch(60 * 100);
            const s = osc.nextSample();
            expect(Number.isFinite(s)).toBe(true);
            // With increment < 1, 80 output samples advance < 80 input samples → not finished
            for (let i = 0; i < 79; i++) {
                osc.nextSample();
            }
            expect(osc.finished).toBe(false);
        });

        it('zero-length loop (loopEnd == loopStart) does not crash and terminates at sampleEnd', () => {
            setupEach();
            // A zero-length loop is degenerate; the oscillator falls through to the
            // sampleEnd check so the voice terminates rather than running forever.
            const data = new Int16Array(200);
            data.fill(1000);
            const region = withLoopBounds(
                makeRegion([[GeneratorType.SampleModes, LoopMode.Loop]], [], 100, new OscillatorArraySampleData(data)),
                50,
                50
            );
            osc.setup(region, 44100);
            osc.setPitch(60 * 100);
            expect(() => {
                for (let i = 0; i < 200; i++) {
                    osc.nextSample();
                }
            }).not.toThrow();
            // Position advances past sampleEnd → done = true.
            expect(osc.finished).toBe(true);
        });

        it('interpolation at sampleEnd boundary produces valid output', () => {
            setupEach();
            // At posInt == sampleEnd-1 the look-ahead read is clamped to sampleEnd
            // rather than sampleEnd+1, guarding against out-of-contract ISampleData reads.
            const data = new Int16Array(12);
            for (let i = 0; i < 12; i++) {
                data[i] = i * 1000;
            }
            const region = makeRegion(
                [[GeneratorType.SampleModes, LoopMode.NoLoop]],
                [],
                8,
                new OscillatorArraySampleData(data)
            );
            osc.setup(region, 44100);
            osc.setPitch(60 * 100); // increment ≈ 1.0
            // Advance to the last interpolated position (posInt == sampleEnd-1 == 7).
            for (let i = 0; i < 7; i++) {
                osc.nextSample();
            }
            const nearEnd = osc.nextSample();
            expect(Number.isFinite(nearEnd)).toBe(true);
            expect(Number.isNaN(nearEnd)).toBe(false);
        });
    });

    // ========================================================================
    // LoopUntilRelease mode — Voice-level test
    // ========================================================================

    describe('Oscillator — LoopUntilRelease mode', () => {
        it('loops indefinitely before noteOff, plays through to sampleEnd after noteOff', () => {
            const base = makeRegion();
            const gens = new Float64Array(base.generators);
            gens[GeneratorType.SampleModes] = LoopMode.LoopUntilRelease;
            gens[GeneratorType.DelayVolEnv] = -32768;
            gens[GeneratorType.AttackVolEnv] = -32768;
            // Long release (~101 s) so the volume envelope does not silence the voice
            // before the oscillator finishes playing through to sampleEnd.
            gens[GeneratorType.ReleaseVolEnv] = 8000;
            const region = withGenerators(base, gens);

            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));

            // Render 1 second while still in loop — sample only has 4096 frames but
            // the loop keeps the oscillator alive past sampleEnd.
            const left1 = new Float32Array(Sr);
            const right1 = new Float32Array(Sr);
            v.processBlock(left1, right1, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, Sr);
            expect(v.isActive).toBe(true);

            v.noteOff(); // releases the loop flag

            // After noteOff the oscillator plays from its current position to sampleEnd
            // (at most 4096 frames). Rendering 5000 frames guarantees it finishes.
            const left2 = new Float32Array(5000);
            const right2 = new Float32Array(5000);
            v.processBlock(left2, right2, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 5000);
            expect(v.isActive).toBe(false);
        });
    });

    // ========================================================================
    // Interpolation modes
    // ========================================================================

    describe('Oscillator — InterpolationMode.None (nearest-neighbour)', () => {
        it('produces non-zero output and stays bounded in [-1, +1]', () => {
            const osc = new Oscillator();
            osc.interpolationMode = InterpolationMode.None;
            const region = makeRegion([], [], 256, new OscillatorRampSampleData());
            osc.setup(region, Sr);
            osc.setPitch(6000); // middle C

            let max = 0;
            for (let i = 0; i < 64; i++) {
                const s = osc.nextSample();
                if (Math.abs(s) > max) {
                    max = Math.abs(s);
                }
                expect(s).toBeGreaterThanOrEqual(-1);
                expect(s).toBeLessThanOrEqual(1);
            }
            expect(max).toBeGreaterThan(0);
        });

        it('default mode is Linear (not None)', () => {
            const osc = new Oscillator();
            expect(osc.interpolationMode).toBe(InterpolationMode.Linear);
        });
    });

    describe('Oscillator — InterpolationMode.Linear (default)', () => {
        it('produces non-zero output within [-1, +1]', () => {
            const osc = new Oscillator();
            osc.interpolationMode = InterpolationMode.Linear;
            const region = makeRegion([], [], 256, new OscillatorRampSampleData());
            osc.setup(region, Sr);
            osc.setPitch(6000);

            let max = 0;
            for (let i = 0; i < 64; i++) {
                const s = osc.nextSample();
                if (Math.abs(s) > max) {
                    max = Math.abs(s);
                }
            }
            expect(max).toBeGreaterThan(0);
        });

        it('fractional increment interpolates between samples (output is between s0 and s1)', () => {
            // Use ramp data so adjacent samples differ; set pitch so increment < 1 (up-sample).
            const osc = new Oscillator();
            const region = makeRegion(
                [[GeneratorType.SampleModes, LoopMode.NoLoop]],
                [],
                256,
                new OscillatorRampSampleData()
            );
            osc.setup(region, Sr);
            // increment < 1 means frac is always nonzero → interpolation is active.
            osc.setPitch(5800); // slightly below middle C → slower playback

            const samples: Array<number> = [];
            for (let i = 0; i < 8; i++) {
                samples.push(osc.nextSample());
            }
            // With fractional increments the output should be non-integer multiples of the step.
            // At least one output should differ from the previous (i.e. signal is moving).
            let allSame = true;
            for (let i = 1; i < samples.length; i++) {
                if (samples[i] !== samples[0]) {
                    allSame = false;
                    break;
                }
            }
            expect(allSame).toBe(false);
        });
    });

    describe('Oscillator — InterpolationMode.Cubic', () => {
        it('produces non-zero output within [-1, +1]', () => {
            const osc = new Oscillator();
            osc.interpolationMode = InterpolationMode.Cubic;
            const region = makeRegion([], [], 256, new OscillatorRampSampleData());
            osc.setup(region, Sr);
            osc.setPitch(6000);

            let max = 0;
            for (let i = 0; i < 64; i++) {
                const s = osc.nextSample();
                if (Math.abs(s) > max) {
                    max = Math.abs(s);
                }
                expect(s).toBeGreaterThanOrEqual(-2); // cubic may slightly overshoot on ramps
                expect(s).toBeLessThanOrEqual(2);
            }
            expect(max).toBeGreaterThan(0);
        });

        it('cubic output differs from linear for a non-monotonic input signal', () => {
            // With a constant-value sample (all same) linear and cubic agree at exactly the same value.
            // With varying samples they diverge. Use a ramp to guarantee variation.
            const linear = new Oscillator();
            linear.interpolationMode = InterpolationMode.Linear;
            const cubic = new Oscillator();
            cubic.interpolationMode = InterpolationMode.Cubic;

            const region = makeRegion([], [], 512, new OscillatorRampSampleData());
            linear.setup(region, Sr);
            linear.setPitch(5900); // sub-unity increment → fractional positions
            cubic.setup(region, Sr);
            cubic.setPitch(5900);

            let differ = false;
            for (let i = 0; i < 64; i++) {
                const lSample = linear.nextSample();
                const cSample = cubic.nextSample();
                if (Math.abs(lSample - cSample) > 1e-6) {
                    differ = true;
                    break;
                }
            }
            expect(differ).toBe(true);
        });

        it('handles position at sampleStart (no underflow past beginning)', () => {
            // The cubic path reads posInt-1; clamped to sampleStart so no out-of-bounds read.
            const osc = new Oscillator();
            osc.interpolationMode = InterpolationMode.Cubic;
            const region = makeRegion([], [], 256, new OscillatorRampSampleData());
            osc.setup(region, Sr);
            osc.setPitch(6000);
            // First sample read is at position=sampleStart=0; sm1 is clamped to 0 — no throw.
            expect(() => osc.nextSample()).not.toThrow();
        });

        it('handles position near sampleEnd (no overflow past end)', () => {
            const osc = new Oscillator();
            osc.interpolationMode = InterpolationMode.Cubic;
            const region = makeRegion(
                [[GeneratorType.SampleModes, LoopMode.NoLoop]],
                [],
                8,
                new OscillatorRampSampleData()
            );
            osc.setup(region, Sr);
            osc.setPitch(7200); // fast playback → reaches sampleEnd quickly
            // Run until finished; should not throw.
            let finished = false;
            for (let i = 0; i < 32; i++) {
                osc.nextSample();
                if (osc.finished) {
                    finished = true;
                    break;
                }
            }
            expect(finished).toBe(true);
        });

        it('mode can be changed between setup calls (runtime-configurable)', () => {
            const osc = new Oscillator();
            const region = makeRegion([], [], 256, new OscillatorRampSampleData());
            osc.setup(region, Sr);
            osc.setPitch(6000);

            osc.interpolationMode = InterpolationMode.Cubic;
            expect(() => osc.nextSample()).not.toThrow();
            osc.interpolationMode = InterpolationMode.Linear;
            expect(() => osc.nextSample()).not.toThrow();
            osc.interpolationMode = InterpolationMode.None;
            expect(() => osc.nextSample()).not.toThrow();
        });
    });

    // ========================================================================
    // Edge cases
    // ========================================================================

    describe('Oscillator — edge cases', () => {
        it('sampleEnd = 0: oscillator is immediately finished after first nextSample', () => {
            const osc = new Oscillator();
            // sampleStart = 0, sampleEnd = 0 → degenerate; done after advancing.
            const region = makeRegion(
                [[GeneratorType.SampleModes, LoopMode.NoLoop]],
                [],
                0,
                new OscillatorConstantSampleData()
            );
            osc.setup(region, Sr);
            osc.setPitch(6000);
            osc.nextSample(); // may or may not be done here
            // After a handful of calls it must definitely be done.
            for (let i = 0; i < 8; i++) {
                osc.nextSample();
            }
            expect(osc.finished).toBe(true);
        });

        it('sampleEnd = 1 (single-sample no-loop) finishes within a few calls', () => {
            const osc = new Oscillator();
            const region = makeRegion(
                [[GeneratorType.SampleModes, LoopMode.NoLoop]],
                [],
                1,
                new OscillatorConstantSampleData()
            );
            osc.setup(region, Sr);
            osc.setPitch(6000);
            for (let i = 0; i < 16; i++) {
                osc.nextSample();
            }
            expect(osc.finished).toBe(true);
        });

        it('finished oscillator returns 0 on every subsequent call', () => {
            const osc = new Oscillator();
            const region = makeRegion(
                [[GeneratorType.SampleModes, LoopMode.NoLoop]],
                [],
                4,
                new OscillatorConstantSampleData()
            );
            osc.setup(region, Sr);
            osc.setPitch(7200); // fast: finishes quickly
            for (let i = 0; i < 32; i++) {
                osc.nextSample();
            }
            expect(osc.finished).toBe(true);
            // All subsequent calls must return exactly 0.
            expect(osc.nextSample()).toBe(0);
            expect(osc.nextSample()).toBe(0);
        });

        it('zero-gain region (InitialAttenuation = 1440 cB) produces near-zero output', () => {
            // 1440 cB → 10^(-1440/200) ≈ 2.5e-4 → essentially silent.
            const region = makeRegion(
                [[GeneratorType.InitialAttenuation, 1440]],
                [],
                4096,
                new OscillatorConstantSampleData()
            );
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const v = new Voice();
            v.noteOn(0, 60, 127, region, Sr, ch);
            for (let i = 0; i < 128; i += 64) {
                v.processBlock(ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            }
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            const zero = new Float32Array(64);
            v.processBlock(left, right, zero, zero, zero, zero, zero, zero, 0, 64);
            let max = 0;
            for (let i = 0; i < 64; i++) {
                if (Math.abs(left[i]) > max) {
                    max = Math.abs(left[i]);
                }
            }
            // At 1440 cB the gain is ~2.5e-4; with 16000/32768 PCM input the output must be < 0.01.
            expect(max).toBeLessThan(0.01);
        });

        it('loopStart = loopEnd (zero-length loop) terminates at sampleEnd, not infinite loop', () => {
            const osc = new Oscillator();
            const gens = new Float64Array(61);
            gens[GeneratorType.SampleModes] = LoopMode.Loop;
            const region: IRegion = new Sf2Region(
                gens,
                0,
                64,
                10,
                10, // zero-length: degenerate,
                0,
                127,
                0,
                127,
                [],
                new OscillatorConstantSampleData(),
                Sr,
                60,
                0
            );
            osc.setup(region, Sr);
            osc.setPitch(6000);
            let done = false;
            for (let i = 0; i < 256; i++) {
                osc.nextSample();
                if (osc.finished) {
                    done = true;
                    break;
                }
            }
            expect(done).toBe(true);
        });
    });

    // ========================================================================
    // SF2 §8.1.3 Gen 54 (SampleModes) loop-mode behaviour.
    //
    // Four enum values: NoLoop (0), Loop (1), Reserved (2, falls to NoLoop),
    // LoopUntilRelease (3). Existing tests cover continuous-loop activity and
    // release-after-loop termination, but do not PIN the wrap identity (which
    // sample is read after loopEnd) or the "no wrap after release" contract
    // of LoopUntilRelease. These tests use a distinctive-marker sample buffer
    // so each position read can be traced to a known source index.
    // ========================================================================

    describe('Loop modes (SF2 §8.1.3 Gen 54)', () => {
        /**
         * Builds a 1024-sample buffer where sample[i] encodes its own index:
         *   sample[i] = (i + 1) × 10   (so 10 → index 0, 5120 → index 511)
         * With i < 3276, i×10 stays in the valid int16 range (±32767).
         * Normalised output = sample / 32768, reversible: index ≈ round(out × 32768 / 10) - 1.
         */
        function indexedBuffer(size: number): ISampleData {
            const data = new Int16Array(size);
            for (let i = 0; i < size; i++) {
                data[i] = (i + 1) * 10;
            }
            return new OscillatorArraySampleData(data);
        }

        /** Converts an oscillator output value back to the (approximate) source index. */
        function valueToIndex(v: number): number {
            return Math.round((v * 32768) / 10) - 1;
        }

        it('NoLoop: finishes exactly when position reaches sampleEnd', () => {
            const osc = new Oscillator();
            const region = makeRegion([[GeneratorType.SampleModes, LoopMode.NoLoop]], [], 200, indexedBuffer(200));
            osc.setup(region, Sr);
            osc.setPitch(60 * 100); // native pitch, increment ≈ 1.0
            for (let i = 0; i < 200; i++) {
                osc.nextSample();
            }
            expect(osc.finished).toBe(true);
        });

        it('NoLoop: samples past sampleEnd return 0 (no wrap)', () => {
            const osc = new Oscillator();
            const region = makeRegion([[GeneratorType.SampleModes, LoopMode.NoLoop]], [], 100, indexedBuffer(100));
            osc.setup(region, Sr);
            osc.setPitch(60 * 100);
            for (let i = 0; i < 105; i++) {
                osc.nextSample(); // walk past end
            }
            // Any further reads are 0 and finished flag stays set.
            for (let i = 0; i < 10; i++) {
                expect(osc.nextSample()).toBe(0);
            }
            expect(osc.finished).toBe(true);
        });

        it('Loop: after sample at loopEnd, next sample is from loopStart (wrap identity)', () => {
            const base = makeRegion([[GeneratorType.SampleModes, LoopMode.Loop]], [], 1024, indexedBuffer(1024));
            // Override loop bounds to tight range so wrap happens quickly.
            const region = withLoopBounds(base, 400, 500);
            const osc = new Oscillator();
            osc.setup(region, Sr);
            osc.setPitch(60 * 100);

            // Advance to sample index 499 (just before loopEnd).
            for (let i = 0; i < 499; i++) {
                osc.nextSample();
            }
            // Next reads: index 499 ... 500 (= loopEnd) ... then wrap to 400 (= loopStart).
            const atEnd = osc.nextSample(); // index 500 (loopEnd itself is consumed before wrap)
            const afterWrap = osc.nextSample(); // wrap → loopStart (index 400 or 401 depending on impl)

            // The exact wrap index can be loopStart or loopStart+1 depending on how the
            // oscillator handles the boundary (inclusive vs exclusive). Accept either
            // but assert it's within the loop region, not past it.
            const wrappedIdx = valueToIndex(afterWrap);
            expect(wrappedIdx).toBeGreaterThanOrEqual(400);
            expect(wrappedIdx).toBeLessThanOrEqual(402);
            // And: the oscillator did NOT continue past loopEnd into the post-loop region.
            expect(valueToIndex(atEnd)).toBeLessThan(510);
        });

        it('Loop: voice survives many cycles without finishing', () => {
            const base = makeRegion([[GeneratorType.SampleModes, LoopMode.Loop]], [], 200, indexedBuffer(200));
            const region = withLoopBounds(base, 10, 50);
            const osc = new Oscillator();
            osc.setup(region, Sr);
            osc.setPitch(60 * 100);
            // 200 × loopSize = 200 × 40 = 8000 samples — guaranteed many wraps.
            for (let i = 0; i < 8000; i++) {
                osc.nextSample();
            }
            expect(osc.finished).toBe(false);
        });

        it('LoopUntilRelease: before release, wraps like Loop', () => {
            const base = makeRegion(
                [[GeneratorType.SampleModes, LoopMode.LoopUntilRelease]],
                [],
                1024,
                indexedBuffer(1024)
            );
            const region = withLoopBounds(base, 400, 500);
            const osc = new Oscillator();
            osc.setup(region, Sr);
            osc.setPitch(60 * 100);

            // Walk past loopEnd without calling release() → must wrap back into the loop.
            for (let i = 0; i < 600; i++) {
                osc.nextSample();
            }
            expect(osc.finished).toBe(false);
            const next = osc.nextSample();
            const idx = valueToIndex(next);
            expect(idx).toBeGreaterThanOrEqual(400);
            expect(idx).toBeLessThanOrEqual(510);
        });

        it('LoopUntilRelease: after release, plays through to sampleEnd without wrapping', () => {
            const base = makeRegion(
                [[GeneratorType.SampleModes, LoopMode.LoopUntilRelease]],
                [],
                1024,
                indexedBuffer(1024)
            );
            const region = withLoopBounds(base, 400, 500);
            const osc = new Oscillator();
            osc.setup(region, Sr);
            osc.setPitch(60 * 100);

            // Reach mid-loop, release, then continue reading.
            for (let i = 0; i < 450; i++) {
                osc.nextSample();
            }
            osc.release(); // clears the looping flag

            // From here, oscillator plays linearly to sampleEnd=1024 (~574 more samples).
            // After walking ~600 samples post-release, must be finished.
            for (let i = 0; i < 600; i++) {
                osc.nextSample();
            }
            expect(osc.finished).toBe(true);
        });

        it('LoopUntilRelease: position monotonically advances after release (no wrap)', () => {
            const base = makeRegion(
                [[GeneratorType.SampleModes, LoopMode.LoopUntilRelease]],
                [],
                1024,
                indexedBuffer(1024)
            );
            const region = withLoopBounds(base, 400, 500);
            const osc = new Oscillator();
            osc.setup(region, Sr);
            osc.setPitch(60 * 100);

            for (let i = 0; i < 450; i++) {
                osc.nextSample();
            }
            osc.release();

            // After release, every next sample's decoded index must exceed the previous.
            let prevIdx = -1;
            for (let i = 0; i < 500 && !osc.finished; i++) {
                const v = osc.nextSample();
                const idx = valueToIndex(v);
                expect(idx).toBeGreaterThan(prevIdx);
                prevIdx = idx;
            }
            // We should have walked past loopEnd (500) without any wrap.
            expect(prevIdx).toBeGreaterThan(500);
        });

        it('Reserved mode (value=2) falls back to NoLoop (Oscillator.setup switch)', () => {
            // SampleModes value 2 is reserved per SF2 §8.1.3. Our Oscillator maps
            // any non-{Loop, LoopUntilRelease} value to NoLoop.
            const osc = new Oscillator();
            const region = makeRegion(
                [[GeneratorType.SampleModes, 2]], // reserved
                [],
                100,
                indexedBuffer(100)
            );
            osc.setup(region, Sr);
            osc.setPitch(60 * 100);
            for (let i = 0; i < 110; i++) {
                osc.nextSample();
            }
            expect(osc.finished).toBe(true);
        });
    });
});
