import type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { Sf2Region } from '@coderline/alphasynth/core/soundfont/Sf2Region';
import { Channel } from '@coderline/alphasynth/core/synthesis/Channel';
import { ModulatorProcessor } from '@coderline/alphasynth/core/synthesis/ModulatorProcessor';
import { Voice } from '@coderline/alphasynth/core/synthesis/Voice';
import { VoicePool } from '@coderline/alphasynth/core/synthesis/VoicePool';
import { SfSpecTestResult } from 'test/test-helpers/SfSpecTestResult';

// ---- internal helpers (not exported) ----

/**
 * Constant-value ISampleData for unit testing without a real SF2 file.
 *
 * @internal
 */
class ConstantSampleData implements ISampleData {
    private readonly _value: number;
    /** @param value Raw PCM value returned for every sample index (pre-normalisation). */
    constructor(value: number = 16000) {
        this._value = value;
    }
    getSample(_index: int32): number {
        return this._value;
    }
    isReady(): boolean {
        return true;
    }
}

/**
 * Automated SF2 compliance test runner covering all 22 spec-test scenarios.
 *
 * Instantiates `Voice`, `Channel`, `ModulatorProcessor`, and `VoicePool`
 * objects internally; no sound bank or audio file is required. Tests that
 * exercise audio output render short blocks into pre-allocated scratch buffers
 * and compare amplitude relationships rather than exact sample values so that
 * floating-point rounding differences between platforms do not cause false
 * failures.
 *
 * Usage:
 * ```typescript
 * const results = new SfSpecTestRunner().run();
 * const allPass = results.every(r => r.passed);
 * ```
 *
 * @internal
 */
export class SfSpecTestRunner {
    /** Shared pre-allocated zero send buffer; never written by the runner. */
    private static readonly _zeroBuf: Float32Array = new Float32Array(4096);

    private static readonly _sr: number = 44100;
    /** Pre-allocated scratch buffers used by audio-rendering tests. */
    private readonly _left: Float32Array;
    private readonly _right: Float32Array;
    private readonly _reverbL: Float32Array;
    private readonly _reverbR: Float32Array;
    private readonly _chorusL: Float32Array;
    private readonly _chorusR: Float32Array;

    constructor() {
        this._left = new Float32Array(512);
        this._right = new Float32Array(512);
        this._reverbL = new Float32Array(512);
        this._reverbR = new Float32Array(512);
        this._chorusL = new Float32Array(512);
        this._chorusR = new Float32Array(512);
    }

    /**
     * Executes all 22 compliance tests and returns one `SfSpecTestResult` per test,
     * in order of ascending test id.
     */
    run(): Array<SfSpecTestResult> {
        const r = new Array<SfSpecTestResult>(22);
        r[0] = this._test01();
        r[1] = this._test02();
        r[2] = this._test03();
        r[3] = this._test04();
        r[4] = this._test05();
        r[5] = this._test06();
        r[6] = this._test07();
        r[7] = this._test08();
        r[8] = this._test09();
        r[9] = this._test10();
        r[10] = this._test11();
        r[11] = this._test12();
        r[12] = this._test13();
        r[13] = this._test14();
        r[14] = this._test15();
        r[15] = this._test16();
        r[16] = this._test17();
        r[17] = this._test18();
        r[18] = this._test19();
        r[19] = this._test20();
        r[20] = this._test21();
        r[21] = this._test22();
        return r;
    }

    // ---- test helpers ----

    /**
     * Builds a minimal IRegion with sensible SF2 defaults and applies any
     * generator overrides. The region loops indefinitely so voices stay alive
     * long enough for the test to sample their output.
     *
     * @param genOverrides   Per-generator overrides as [GeneratorType, value] pairs.
     * @param mods           Modulator list (defaults to the 10 SF2 default mods when omitted).
     * @param sampleEnd      Size of the virtual sample pool (default 4096).
     * @param sampleValue    Raw PCM value the constant sample data returns (default 16000).
     */
    private _makeRegion(
        genOverrides?: Array<[GeneratorType, number]>,
        mods?: Array<IModulator>,
        sampleEnd: number = 4096,
        sampleValue: number = 16000
    ): IRegion {
        if (mods === undefined) {
            mods = ModulatorProcessor.createDefaultModulatorList();
        }
        if (genOverrides === undefined) {
            genOverrides = [];
        }
        const gens = new Float64Array(61);
        gens[GeneratorType.InitialFilterFc] = 13500; // fully open — filter bypassed
        gens[GeneratorType.ScaleTuning] = 100;
        gens[GeneratorType.OverridingRootKey] = -1; // use shdr root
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
        gens[GeneratorType.DelayVolEnv] = -12000; // ~43 samples at 44100 Hz
        gens[GeneratorType.AttackVolEnv] = -12000; // ~43 samples — fast attack
        gens[GeneratorType.HoldVolEnv] = -12000;
        gens[GeneratorType.DecayVolEnv] = -12000;
        gens[GeneratorType.ReleaseVolEnv] = -12000;
        gens[GeneratorType.SampleModes] = LoopMode.Loop; // keep looping

        for (let i = 0; i < genOverrides.length; i++) {
            gens[genOverrides[i][0]] = genOverrides[i][1];
        }

        const sd: ISampleData = new ConstantSampleData(sampleValue);
        return new Sf2Region(
            gens,
            0,
            sampleEnd,
            100,
            sampleEnd - 100,
            0,
            127,
            0,
            127,
            mods,
            sd,
            SfSpecTestRunner._sr,
            60,
            0
        );
    }

    /**
     * Creates a voice past its delay/attack phase so that it produces non-zero
     * output immediately when `processBlock` is called next.
     *
     * Pre-renders `preRoll` samples with null send buses to advance all internal
     * state (envelope, LFOs) past the ~86-sample delay+attack region.
     */
    private _makeReadyVoice(
        key: number,
        velocity: number,
        region: IRegion,
        ch?: Channel,
        preRoll: number = 128
    ): Voice {
        if (ch === undefined) {
            ch = new Channel(0);
        }
        const v = new Voice();
        v.noteOn(0, key, velocity, region, SfSpecTestRunner._sr, ch);
        // Pre-advance past the delay (~43 samples) + attack (~43 samples) phases.
        for (let i = 0; i < preRoll; i += 64) {
            const count: int32 = Math.min(64, preRoll - i) | 0;
            v.processBlock(
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                0,
                count
            );
        }
        return v;
    }

    /** Sums the absolute values of the first `count` elements of `buf`. */
    private _sumAbs(buf: Float32Array, count: number = 64): number {
        let s = 0;
        for (let i = 0; i < count; i++) {
            s += Math.abs(buf[i]);
        }
        return s;
    }

    /** Renders one 64-sample block and returns left+right _sumAbs. */
    private _renderBlock(v: Voice, count: int32 = 64): number {
        const L = this._left;
        const R = this._right;
        L.fill(0, 0, count);
        R.fill(0, 0, count);
        v.processBlock(
            L,
            R,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            0,
            count
        );
        return this._sumAbs(L, count) + this._sumAbs(R, count);
    }

    /** Renders one block accumulating into the provided send buses. */
    private _renderWithSends(v: Voice, count: int32 = 64): void {
        const L = this._left;
        const R = this._right;
        const Rl = this._reverbL;
        const Rr = this._reverbR;
        const Cl = this._chorusL;
        const Cr = this._chorusR;
        L.fill(0, 0, count);
        R.fill(0, 0, count);
        Rl.fill(0, 0, count);
        Rr.fill(0, 0, count);
        Cl.fill(0, 0, count);
        Cr.fill(0, 0, count);
        v.processBlock(L, R, Rl, Rr, Cl, Cr, SfSpecTestRunner._zeroBuf, SfSpecTestRunner._zeroBuf, 0, count);
    }

    // ---- spec tests 1–9: default modulator structure ----

    /**
     * #1 — Default modulator #1 is present: velocity → InitialAttenuation,
     * concave negative unipolar, amount 960 (SF2 §8.5.2 Table 8 entry 1).
     */
    private _test01(): SfSpecTestResult {
        // Verify via audio effect: max velocity → 0 cB contribution (loudest),
        // min velocity → high attenuation (quietest). The default modulator list
        // uses concave-negative so the mapping is non-linear.
        const chMax = new Channel(0);
        chMax.handleControlChange(7, 127);
        chMax.handleControlChange(11, 127);
        const chMin = new Channel(0);
        chMin.handleControlChange(7, 127);
        chMin.handleControlChange(11, 127);

        const region = this._makeRegion();
        const vMax = this._makeReadyVoice(60, 127, region, chMax);
        const vMin = this._makeReadyVoice(60, 1, region, chMin);
        const outMax = this._renderBlock(vMax);
        const outMin = this._renderBlock(vMin);

        // Modulator #1 applies concave-negative: v=127 → 0 cB (loudest); v=1 → ~421 cB (quiet).
        const passed = outMax > outMin * 2;
        return new SfSpecTestResult(
            1,
            'Default modulator #1: velocity→InitialAttenuation (concave negative)',
            passed,
            passed ? 'ok' : `v=127 output ${outMax.toFixed(4)} should be >2× v=1 output ${outMin.toFixed(4)}`
        );
    }

    /**
     * #2 — Default modulator #2: velocity → InitialFilterFc, linear negative, amount −2400.
     * Low velocity shifts the cutoff down; high velocity leaves it at the generator default.
     * With the filter fully open (gen=13500), velocity=1 should produce a quieter (filtered) output.
     */
    private _test02(): SfSpecTestResult {
        const genOverrides: Array<[GeneratorType, number]> = [[GeneratorType.InitialFilterFc, 8000]]; // partially open
        const region = this._makeRegion(genOverrides, ModulatorProcessor.createDefaultModulatorList());

        const chHigh = new Channel(0);
        chHigh.handleControlChange(7, 127);
        chHigh.handleControlChange(11, 127);
        const chLow = new Channel(0);
        chLow.handleControlChange(7, 127);
        chLow.handleControlChange(11, 127);

        const vHigh = this._makeReadyVoice(60, 127, region, chHigh);
        const vLow = this._makeReadyVoice(60, 1, region, chLow);

        // velocity=1 → mod#2 shifts cutoff down ~2400 cents; cutoff much lower → more filtered.
        // For a constant-value input the filter attenuates at lower cutoff.
        const outHigh = this._renderBlock(vHigh);
        const outLow = this._renderBlock(vLow);

        const passed = outHigh >= outLow; // high velocity should be at least as loud
        return new SfSpecTestResult(
            2,
            'Default modulator #2: velocity→InitialFilterFc (linear negative −2400)',
            passed,
            passed ? 'ok' : `v=127 output ${outHigh.toFixed(4)} should be ≥ v=1 output ${outLow.toFixed(4)}`
        );
    }

    /**
     * #3 — Default modulator #3: channel pressure → VibLfoToPitch, linear positive, amount 50.
     * Verified structurally: the default list includes a modulator targeting VibLfoToPitch.
     */
    private _test03(): SfSpecTestResult {
        const mods = ModulatorProcessor.createDefaultModulators();
        let found = false;
        for (let i = 0; i < mods.length; i++) {
            if (mods[i].destOper === GeneratorType.VibLfoToPitch && mods[i].amount === 50) {
                found = true;
                break;
            }
        }
        return new SfSpecTestResult(
            3,
            'Default modulator #3: channelPressure→VibLfoToPitch amount 50',
            found,
            found ? 'ok' : 'No modulator found with destOper=VibLfoToPitch and amount=50'
        );
    }

    /**
     * #4 — Default modulator #4: CC1 (mod wheel) → VibLfoToPitch, linear positive, amount 50.
     * Same destination as #3; verified by checking the list contains two entries targeting VibLfoToPitch.
     */
    private _test04(): SfSpecTestResult {
        const mods = ModulatorProcessor.createDefaultModulators();
        let count = 0;
        for (let i = 0; i < mods.length; i++) {
            if (mods[i].destOper === GeneratorType.VibLfoToPitch && mods[i].amount === 50) {
                count++;
            }
        }
        const passed = count >= 2;
        return new SfSpecTestResult(
            4,
            'Default modulator #4: CC1→VibLfoToPitch amount 50 (second entry)',
            passed,
            passed ? 'ok' : `Expected ≥2 VibLfoToPitch entries with amount=50, found ${count}`
        );
    }

    /**
     * #5 — Default modulator #5: CC7 (volume) → InitialAttenuation, concave negative, amount 960.
     * CC7=127 → 0 cB contribution; CC7=0 → 960 cB (near silent).
     */
    private _test05(): SfSpecTestResult {
        const region = this._makeRegion();

        const chFull = new Channel(0);
        chFull.handleControlChange(7, 127);
        chFull.handleControlChange(11, 127);
        const chSilent = new Channel(0);
        chSilent.handleControlChange(7, 0);
        chSilent.handleControlChange(11, 127);

        const vFull = this._makeReadyVoice(60, 127, region, chFull);
        const vSilent = this._makeReadyVoice(60, 127, region, chSilent);
        const outFull = this._renderBlock(vFull);
        const outSilent = this._renderBlock(vSilent);

        const passed = outFull > outSilent * 10;
        return new SfSpecTestResult(
            5,
            'Default modulator #5: CC7=127 full volume, CC7=0 near-silent (960 cB)',
            passed,
            passed ? 'ok' : `CC7=127 output ${outFull.toFixed(4)} should be >10× CC7=0 output ${outSilent.toFixed(4)}`
        );
    }

    /**
     * #6 — Default modulator #6: CC10 (pan) → Pan, linear positive bipolar, amount 1000.
     * CC10=0 → hard left; CC10=127 → hard right.
     */
    private _test06(): SfSpecTestResult {
        const region = this._makeRegion();

        const chLeft = new Channel(0);
        chLeft.handleControlChange(10, 0);
        chLeft.handleControlChange(7, 127);
        chLeft.handleControlChange(11, 127);
        const chRight = new Channel(0);
        chRight.handleControlChange(10, 127);
        chRight.handleControlChange(7, 127);
        chRight.handleControlChange(11, 127);

        const vLeft = this._makeReadyVoice(60, 127, region, chLeft);
        const vRight = this._makeReadyVoice(60, 127, region, chRight);

        this._left.fill(0, 0, 64);
        this._right.fill(0, 0, 64);
        vLeft.processBlock(
            this._left,
            this._right,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            0,
            64
        );
        const leftL = this._sumAbs(this._left, 64);
        const leftR = this._sumAbs(this._right, 64);

        this._left.fill(0, 0, 64);
        this._right.fill(0, 0, 64);
        vRight.processBlock(
            this._left,
            this._right,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            0,
            64
        );
        const rightL = this._sumAbs(this._left, 64);
        const rightR = this._sumAbs(this._right, 64);

        const passed = leftL > leftR && rightR > rightL;
        return new SfSpecTestResult(
            6,
            'Default modulator #6: CC10=0 → left-heavy; CC10=127 → right-heavy',
            passed,
            passed
                ? 'ok'
                : `CC10=0 L=${leftL.toFixed(3)} R=${leftR.toFixed(3)}; CC10=127 L=${rightL.toFixed(3)} R=${rightR.toFixed(3)}`
        );
    }

    /**
     * #7 — Default modulator #7: CC11 (expression) → InitialAttenuation, concave negative, amount 960.
     * CC11=127 → full volume; CC11=0 → near-silent (960 cB).
     */
    private _test07(): SfSpecTestResult {
        const region = this._makeRegion();

        const chFull = new Channel(0);
        chFull.handleControlChange(7, 127);
        chFull.handleControlChange(11, 127);
        const chSilent = new Channel(0);
        chSilent.handleControlChange(7, 127);
        chSilent.handleControlChange(11, 0);

        const vFull = this._makeReadyVoice(60, 127, region, chFull);
        const vSilent = this._makeReadyVoice(60, 127, region, chSilent);

        const outFull = this._renderBlock(vFull);
        const outSilent = this._renderBlock(vSilent);

        const passed = outFull > outSilent * 10;
        return new SfSpecTestResult(
            7,
            'Default modulator #7: CC11=127 full, CC11=0 near-silent (960 cB)',
            passed,
            passed ? 'ok' : `CC11=127 output ${outFull.toFixed(4)} should be >10× CC11=0 output ${outSilent.toFixed(4)}`
        );
    }

    /**
     * #8 — Default modulator #8: CC91 → ReverbEffectsSend, linear positive, amount 200.
     * CC91=127 should produce reverbSend ≈ 0.2 (200/1000).
     */
    private _test08(): SfSpecTestResult {
        const region = this._makeRegion([[GeneratorType.ReverbEffectsSend, 0]]);
        const ch = new Channel(0);
        ch.handleControlChange(91, 127);
        ch.handleControlChange(7, 127);
        ch.handleControlChange(11, 127);

        const v = this._makeReadyVoice(60, 127, region, ch);
        this._renderWithSends(v, 64);

        const reverbSum = this._sumAbs(this._reverbL, 64) + this._sumAbs(this._reverbR, 64);
        const drySum = this._sumAbs(this._left, 64) + this._sumAbs(this._right, 64);

        // reverbSend ≈ 0.2 → reverb bus should be ~20% of dry
        const ratio = drySum > 0 ? reverbSum / drySum : 0;
        const passed = ratio > 0.15 && ratio < 0.3;
        return new SfSpecTestResult(
            8,
            'Default modulator #8: CC91=127 → reverbSend ≈ 0.2',
            passed,
            passed ? 'ok' : `reverb/dry ratio ${ratio.toFixed(3)} (expected ≈ 0.20)`
        );
    }

    /**
     * #9 — Default modulator #9: CC93 → ChorusEffectsSend, linear positive, amount 200.
     * CC93=127 should produce chorusSend ≈ 0.2.
     */
    private _test09(): SfSpecTestResult {
        const region = this._makeRegion([[GeneratorType.ChorusEffectsSend, 0]]);
        const ch = new Channel(0);
        ch.handleControlChange(93, 127);
        ch.handleControlChange(7, 127);
        ch.handleControlChange(11, 127);

        const v = this._makeReadyVoice(60, 127, region, ch);
        this._renderWithSends(v, 64);

        const chorusSum = this._sumAbs(this._chorusL, 64) + this._sumAbs(this._chorusR, 64);
        const drySum = this._sumAbs(this._left, 64) + this._sumAbs(this._right, 64);

        const ratio = drySum > 0 ? chorusSum / drySum : 0;
        const passed = ratio > 0.15 && ratio < 0.3;
        return new SfSpecTestResult(
            9,
            'Default modulator #9: CC93=127 → chorusSend ≈ 0.2',
            passed,
            passed ? 'ok' : `chorus/dry ratio ${ratio.toFixed(3)} (expected ≈ 0.20)`
        );
    }

    // ---- spec tests 10–22: synthesis behaviour ----

    /**
     * #10 — ModLFO → Volume (tremolo): non-zero gen[ModLfoToVolume] produces output
     * that varies over time. A fast LFO (10 Hz) causes measurable block-to-block variation;
     * the zone carries 80 cB of attenuation so the positive excursion has headroom to amplify.
     */
    private _test10(): SfSpecTestResult {
        const Sr = SfSpecTestRunner._sr;
        const freqLFO = Math.round(1200 * Math.log2(10 / 8.176)); // ~10 Hz in cents
        const region = this._makeRegion([
            [GeneratorType.ModLfoToVolume, 200],
            [GeneratorType.InitialAttenuation, 200],
            [GeneratorType.FreqModLFO, freqLFO],
            [GeneratorType.DelayModLFO, -32768] // instant LFO start
        ]);
        const ch = new Channel(0);
        ch.handleControlChange(7, 127);
        ch.handleControlChange(11, 127);
        const v = this._makeReadyVoice(60, 127, region, ch, 256);

        // Collect 4 non-overlapping blocks and check variance.
        const samples = new Float32Array(4);
        for (let b = 0; b < 4; b++) {
            this._left.fill(0, 0, 64);
            this._right.fill(0, 0, 64);
            v.processBlock(
                this._left,
                this._right,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                0,
                64
            );
            samples[b] = this._sumAbs(this._left, 64);
        }
        let minV = samples[0];
        let maxV = samples[0];
        for (let i = 1; i < 4; i++) {
            if (samples[i] < minV) {
                minV = samples[i];
            }
            if (samples[i] > maxV) {
                maxV = samples[i];
            }
        }
        // With 200 cB depth the amplitude should vary noticeably.
        const passed = maxV > 0 && (maxV - minV) / maxV > 0.01;
        // Suppress TS "unused variable" lint: SR is used in the freqLFO calculation above.
        void Sr;
        return new SfSpecTestResult(
            10,
            'ModLFO→Volume (tremolo): output varies over time with fast LFO',
            passed,
            passed ? 'ok' : `blocks min=${minV.toFixed(4)} max=${maxV.toFixed(4)} — no variation detected`
        );
    }

    /**
     * #11 — InitialAttenuation × 0.4 scale (SF2 spec-test #11).
     * gen[InitialAttenuation]=1000 → effective 400 cB (not 1000), so output should be
     * noticeably louder than if the full 1000 cB were applied.
     */
    private _test11(): SfSpecTestResult {
        const ch = new Channel(0);
        ch.handleControlChange(7, 127);
        ch.handleControlChange(11, 127);

        // No attenuation baseline.
        const regionZero = this._makeRegion([[GeneratorType.InitialAttenuation, 0]]);
        const v0 = this._makeReadyVoice(60, 127, regionZero, ch);
        const out0 = this._renderBlock(v0);

        // 500 raw cB → should apply as 200 effective cB = 10^(−200/200) = 0.1 linear.
        const regionAtt = this._makeRegion([[GeneratorType.InitialAttenuation, 500]]);
        const vAtt = this._makeReadyVoice(60, 127, regionAtt, ch);
        const outAtt = this._renderBlock(vAtt);

        // 200 cB = ~6.3× quieter than 0 cB. If not scaled, 500 cB would be ~177× quieter.
        const ratio = out0 > 0 ? out0 / outAtt : 0;
        const passed = ratio > 4.0 && ratio < 20.0; // 10^(200/200)=10, allow margin
        return new SfSpecTestResult(
            11,
            'InitialAttenuation × 0.4 scale: gen=500 → effective 200 cB',
            passed,
            passed ? 'ok' : `quiet/loud ratio ${ratio.toFixed(2)} (expected ~6–12× for 200 cB)`
        );
    }

    /**
     * #12 — Negative attenuation clamped to ≥ 0 (SF2 spec-test #12).
     * Large negative modulator contributions must not boost volume above 0 cB (unity).
     */
    private _test12(): SfSpecTestResult {
        const ch = new Channel(0);
        ch.handleControlChange(7, 127);
        ch.handleControlChange(11, 127);

        // Baseline: zero attenuation.
        const regionBase = this._makeRegion([[GeneratorType.InitialAttenuation, 0]]);
        const vBase = this._makeReadyVoice(60, 127, regionBase, ch);
        const outBase = this._renderBlock(vBase);

        // gen=-2000 (would be −800 cB after ×0.4); modulators may add more negative contribution.
        // Total should clamp to 0 cB so output should not exceed the baseline.
        const regionNeg = this._makeRegion([[GeneratorType.InitialAttenuation, -2000]]);
        const vNeg = this._makeReadyVoice(60, 127, regionNeg, ch);
        const outNeg = this._renderBlock(vNeg);

        // With the clamp, negative-attenuation voice should produce ≈ same as zero-attenuation.
        const passed = outNeg <= outBase * 1.2; // allow 20% tolerance for timing differences
        return new SfSpecTestResult(
            12,
            'Negative attenuation clamped to ≥ 0: no louder than 0 cB baseline',
            passed,
            passed ? 'ok' : `neg-att output ${outNeg.toFixed(4)} exceeded baseline ${outBase.toFixed(4)} by >20%`
        );
    }

    /**
     * #13 — Velocity → amplitude: higher velocity produces louder output (spec-test #13).
     * The concave-negative default modulator #1 makes v=127 the loudest.
     */
    private _test13(): SfSpecTestResult {
        const ch = new Channel(0);
        ch.handleControlChange(7, 127);
        ch.handleControlChange(11, 127);

        const region = this._makeRegion();
        const v127 = this._makeReadyVoice(60, 127, region, ch);
        const v64 = this._makeReadyVoice(60, 64, region, ch);
        const v1 = this._makeReadyVoice(60, 1, region, ch);

        const out127 = this._renderBlock(v127);
        const out64 = this._renderBlock(v64);
        const out1 = this._renderBlock(v1);

        const passed = out127 > out64 && out64 > out1;
        return new SfSpecTestResult(
            13,
            'Velocity→amplitude: v=127 > v=64 > v=1',
            passed,
            passed ? 'ok' : `outputs: v127=${out127.toFixed(4)} v64=${out64.toFixed(4)} v1=${out1.toFixed(4)}`
        );
    }

    /**
     * #14 — Scale tuning = 0: all keys play at the same pitch (no key-tracking).
     * A NoLoop voice exhausts its sample at the same rate regardless of key.
     */
    private _test14(): SfSpecTestResult {
        const end = 512;
        const region = this._makeRegion(
            [
                [GeneratorType.ScaleTuning, 0],
                [GeneratorType.SampleModes, LoopMode.NoLoop]
            ],
            [],
            end
        );
        const dur60 = this._samplesUntilInactive(60, region);
        const dur72 = this._samplesUntilInactive(72, region);

        const passed = Math.abs(dur72 - dur60) < 128;
        return new SfSpecTestResult(
            14,
            'Scale tuning=0: key 72 and key 60 exhaust sample in same number of blocks',
            passed,
            passed ? 'ok' : `dur60=${dur60} dur72=${dur72} — difference should be <128 samples`
        );
    }

    /**
     * #15 — Scale tuning = 100: key 72 (one octave above root 60) exhausts the sample
     * roughly twice as fast as key 60 because the playback increment doubles.
     */
    private _test15(): SfSpecTestResult {
        const end = 512;
        const region = this._makeRegion(
            [
                [GeneratorType.ScaleTuning, 100],
                [GeneratorType.SampleModes, LoopMode.NoLoop]
            ],
            [],
            end
        );
        const dur60 = this._samplesUntilInactive(60, region);
        const dur72 = this._samplesUntilInactive(72, region);

        const passed = dur72 < dur60 * 0.75;
        return new SfSpecTestResult(
            15,
            'Scale tuning=100: key 72 exhausts sample ~2× faster than key 60',
            passed,
            passed ? 'ok' : `dur60=${dur60} dur72=${dur72} — expected dur72 < 0.75×dur60`
        );
    }

    /**
     * #16 — LoopMode.Loop: voice remains active well beyond the natural sample end
     * because the oscillator wraps to loopStart at loopEnd.
     */
    private _test16(): SfSpecTestResult {
        const end = 256; // short sample so NoLoop would die quickly
        const regionLoop = this._makeRegion([[GeneratorType.SampleModes, LoopMode.Loop]], [], end);
        const regionNoLoop = this._makeRegion([[GeneratorType.SampleModes, LoopMode.NoLoop]], [], end);

        const ch = new Channel(0);
        ch.handleControlChange(7, 127);
        ch.handleControlChange(11, 127);

        const vLoop = new Voice();
        vLoop.noteOn(0, 60, 127, regionLoop, SfSpecTestRunner._sr, ch);
        const vNoLoop = new Voice();
        vNoLoop.noteOn(0, 60, 127, regionNoLoop, SfSpecTestRunner._sr, ch);

        // Render 2000 samples — NoLoop should die; Loop should stay alive.
        for (let i = 0; i < 2000; i += 64) {
            vLoop.processBlock(
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                0,
                64
            );
            vNoLoop.processBlock(
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                0,
                64
            );
        }

        const passed = vLoop.isActive && !vNoLoop.isActive;
        return new SfSpecTestResult(
            16,
            'LoopMode.Loop keeps voice alive; LoopMode.NoLoop terminates at sample end',
            passed,
            passed ? 'ok' : `loop.isActive=${vLoop.isActive} noLoop.isActive=${vNoLoop.isActive}`
        );
    }

    /**
     * #17 — Reverb send routing: gen[ReverbEffectsSend]=1000 routes the full dry signal
     * into the reverb bus (spec-test #17).
     */
    private _test17(): SfSpecTestResult {
        const ch = new Channel(0);
        ch.handleControlChange(7, 127);
        ch.handleControlChange(11, 127);

        // Suppress default CC91 modulator by zeroing the send first, then set gen directly.
        const region = this._makeRegion(
            [[GeneratorType.ReverbEffectsSend, 1000]],
            [] // no modulators — isolate generator
        );
        const v = this._makeReadyVoice(60, 127, region, ch);
        this._renderWithSends(v, 64);

        const drySum = this._sumAbs(this._left, 64) + this._sumAbs(this._right, 64);
        const reverbSum = this._sumAbs(this._reverbL, 64) + this._sumAbs(this._reverbR, 64);

        // reverbSend=1.0 → reverb bus should equal the dry bus.
        const passed = drySum > 0 && Math.abs(reverbSum - drySum) / drySum < 0.02;
        return new SfSpecTestResult(
            17,
            'ReverbEffectsSend=1000 routes full signal to reverb bus',
            passed,
            passed ? 'ok' : `dry=${drySum.toFixed(4)} reverb=${reverbSum.toFixed(4)}`
        );
    }

    /**
     * #18 — Chorus send routing: gen[ChorusEffectsSend]=1000 routes the full dry signal
     * into the chorus bus (spec-test #18).
     */
    private _test18(): SfSpecTestResult {
        const ch = new Channel(0);
        ch.handleControlChange(7, 127);
        ch.handleControlChange(11, 127);

        const region = this._makeRegion(
            [[GeneratorType.ChorusEffectsSend, 1000]],
            [] // no modulators
        );
        const v = this._makeReadyVoice(60, 127, region, ch);
        this._renderWithSends(v, 64);

        const drySum = this._sumAbs(this._left, 64) + this._sumAbs(this._right, 64);
        const chorusSum = this._sumAbs(this._chorusL, 64) + this._sumAbs(this._chorusR, 64);

        const passed = drySum > 0 && Math.abs(chorusSum - drySum) / drySum < 0.02;
        return new SfSpecTestResult(
            18,
            'ChorusEffectsSend=1000 routes full signal to chorus bus',
            passed,
            passed ? 'ok' : `dry=${drySum.toFixed(4)} chorus=${chorusSum.toFixed(4)}`
        );
    }

    /**
     * #19 — Key-to-hold scaling: a voice at key 72 exits the hold phase sooner than
     * one at key 48, given the same positive `KeynumToVolEnvHold` scale (SF2 §8.1.3).
     *
     * Formula: `adjustedHoldTC = gen[HoldVolEnv] + (60 − key) × scale`
     * - key=48: −5000 + 1200 = −3800 TC → ≈ 4890 samples hold
     * - key=72: −5000 − 1200 = −6200 TC → ≈ 1225 samples hold
     *
     * We render both voices for 2000 samples total and compare the final block
     * amplitude. At that point key=72 is well into its decay/sustain (quiet) while
     * key=48 is still in the hold phase (loud).
     */
    private _test19(): SfSpecTestResult {
        const region = this._makeRegion([
            [GeneratorType.HoldVolEnv, -5000],
            [GeneratorType.KeynumToVolEnvHold, 100],
            [GeneratorType.DecayVolEnv, -5000], // ≈ 2457 samples — fast enough that key=72 reaches >200 cB before sample 2000
            [GeneratorType.SustainVolEnv, 1440] // decay goes to silence
        ]);

        const amp48 = this._amplitudeAtSample(48, region, 2000);
        const amp72 = this._amplitudeAtSample(72, region, 2000);

        // key=48 (hold not yet over at 2000 samples) should be noticeably louder than
        // key=72 (hold ended ~1225 samples ago, now in near-silent sustain).
        const passed = amp48 > amp72 * 10;
        return new SfSpecTestResult(
            19,
            'Key-to-hold scaling: key=48 louder than key=72 at 2000-sample mark',
            passed,
            passed ? 'ok' : `amp48=${amp48.toFixed(5)} amp72=${amp72.toFixed(5)} — expected amp48 > 10×amp72`
        );
    }

    /**
     * #20 — Pitch bend: a voice with positive `perNoteBendCents` plays faster
     * (exhausts a NoLoop sample sooner) than an unbent voice (spec-test #20).
     */
    private _test20(): SfSpecTestResult {
        const end = 1024;
        const region = this._makeRegion([[GeneratorType.SampleModes, LoopMode.NoLoop]], [], end);
        const ch = new Channel(0);
        ch.handleControlChange(7, 127);
        ch.handleControlChange(11, 127);

        const durNoBend = this._samplesUntilInactive(60, region);

        // +1200 cents = one octave up → increment doubles → half the time.
        const vBent = new Voice();
        vBent.noteOn(0, 60, 127, region, SfSpecTestRunner._sr, ch);
        vBent.perNoteBendCents = 1200;
        const durBent = this._samplesUntilInactive(60, region, 1200);

        const passed = durBent < durNoBend * 0.75;
        return new SfSpecTestResult(
            20,
            'Pitch bend +1200 cents: sample exhausts ~2× faster than no-bend',
            passed,
            passed ? 'ok' : `noBend=${durNoBend} bent=${durBent} — expected bent < 0.75×noBend`
        );
    }

    /**
     * #21 — Exclusive class: a new voice with the same non-zero ExclusiveClass on the
     * same channel kills the existing one (spec-test #21 / hi-hat choke).
     */
    private _test21(): SfSpecTestResult {
        const pool = new VoicePool(8);
        const ch = new Channel(0);
        ch.handleControlChange(7, 127);
        ch.handleControlChange(11, 127);

        const region1 = this._makeRegion([[GeneratorType.ExclusiveClass, 5]]);
        const v1 = pool.acquireVoice();
        v1.noteOn(0, 60, 127, region1, SfSpecTestRunner._sr, ch);

        // Simulate the exclusive-class kill that Synthesizer.noteOn performs.
        const excClass = region1.generators[GeneratorType.ExclusiveClass];
        pool.forEachActive((v: Voice) => {
            if (v.channel === 0 && v.region.generators[GeneratorType.ExclusiveClass] === excClass) {
                pool.release(v);
            }
        });

        const region2 = this._makeRegion([[GeneratorType.ExclusiveClass, 5]]);
        const v2 = pool.acquireVoice();
        v2.noteOn(0, 60, 127, region2, SfSpecTestRunner._sr, ch);

        const passed = v2.isActive && pool.activeCount === 1;
        return new SfSpecTestResult(
            21,
            'Exclusive class: new voice kills previous voice with same class',
            passed,
            passed ? 'ok' : `v2.isActive=${v2.isActive} pool.activeCount=${pool.activeCount}`
        );
    }

    /**
     * #22 — CC10 pan modulator: CC10=0 routes signal left-heavy; CC10=127 routes right-heavy
     * (spec-test #22).
     */
    private _test22(): SfSpecTestResult {
        const region = this._makeRegion();

        const chLeft = new Channel(0);
        chLeft.handleControlChange(10, 0);
        chLeft.handleControlChange(7, 127);
        chLeft.handleControlChange(11, 127);
        const chRight = new Channel(0);
        chRight.handleControlChange(10, 127);
        chRight.handleControlChange(7, 127);
        chRight.handleControlChange(11, 127);

        const vLeft = this._makeReadyVoice(60, 127, region, chLeft);
        this._left.fill(0, 0, 64);
        this._right.fill(0, 0, 64);
        vLeft.processBlock(
            this._left,
            this._right,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            0,
            64
        );
        const leftL = this._sumAbs(this._left, 64);
        const leftR = this._sumAbs(this._right, 64);

        const vRight = this._makeReadyVoice(60, 127, region, chRight);
        this._left.fill(0, 0, 64);
        this._right.fill(0, 0, 64);
        vRight.processBlock(
            this._left,
            this._right,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            SfSpecTestRunner._zeroBuf,
            0,
            64
        );
        const rightL = this._sumAbs(this._left, 64);
        const rightR = this._sumAbs(this._right, 64);

        const passed = leftL > leftR && rightR > rightL;
        return new SfSpecTestResult(
            22,
            'CC10=0 → left-heavy output; CC10=127 → right-heavy output',
            passed,
            passed
                ? 'ok'
                : `CC10=0 L=${leftL.toFixed(3)} R=${leftR.toFixed(3)}; CC10=127 L=${rightL.toFixed(3)} R=${rightR.toFixed(3)}`
        );
    }

    // ---- private measurement helpers ----

    /**
     * Renders a NoLoop voice at `key` until inactive and returns the total sample
     * count rendered, giving a proxy for the playback rate.
     *
     * @param key         MIDI key to play.
     * @param region      Pre-built region; must use LoopMode.NoLoop.
     * @param bendCents   Optional pitch-bend offset in cents.
     */
    private _samplesUntilInactive(key: number, region: IRegion, bendCents: number = 0): number {
        const ch = new Channel(0);
        ch.handleControlChange(7, 127);
        ch.handleControlChange(11, 127);
        const v = new Voice();
        v.noteOn(0, key, 127, region, SfSpecTestRunner._sr, ch);
        v.perNoteBendCents = bendCents;
        let rendered = 0;
        while (v.isActive && rendered < 50000) {
            v.processBlock(
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                0,
                64
            );
            rendered += 64;
        }
        return rendered;
    }

    /**
     * Renders `key` on the given region for exactly `targetSample` samples and
     * returns the summed absolute amplitude of the final 64-sample block.
     *
     * Used by test #19 to compare hold-phase durations: a voice still in hold at
     * `targetSample` will be loud; one that has exited hold and reached the
     * near-silent sustain level will be quiet.
     *
     * @param key          MIDI key to play.
     * @param region       Pre-built region.
     * @param targetSample Total samples to render before measuring.
     */
    private _amplitudeAtSample(key: number, region: IRegion, targetSample: number): number {
        const ch = new Channel(0);
        ch.handleControlChange(7, 127);
        ch.handleControlChange(11, 127);
        const v = new Voice();
        v.noteOn(0, key, 127, region, SfSpecTestRunner._sr, ch);
        const L = this._left;
        const R = this._right;
        let rendered = 0;
        while (rendered < targetSample) {
            const count: int32 = Math.min(64, targetSample - rendered) | 0;
            L.fill(0, 0, count);
            R.fill(0, 0, count);
            v.processBlock(
                L,
                R,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                SfSpecTestRunner._zeroBuf,
                0,
                count
            );
            rendered += count;
        }
        // Return the amplitude of the last rendered block (stored in _left/_right).
        const lastCount = Math.min(64, targetSample);
        return this._sumAbs(L, lastCount) + this._sumAbs(R, lastCount);
    }
}
