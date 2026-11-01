import type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { Sf2Region } from '@coderline/alphasynth/core/soundfont/Sf2Region';
import { Channel } from '@coderline/alphasynth/core/synthesis/Channel';
import { ModulatorProcessor } from '@coderline/alphasynth/core/synthesis/ModulatorProcessor';
import { Voice } from '@coderline/alphasynth/core/synthesis/Voice';
import { SfSpecTestResult } from 'test/test-helpers/SfSpecTestResult';
import { SfSpecTestRunner } from 'test/test-helpers/SfSpecTestRunner';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class SpecComplianceConstantSampleData implements ISampleData {
    private readonly _v: number;
    constructor(v: number = 16000) {
        this._v = v;
    }
    getSample(_i: number): number {
        return this._v;
    }
    isReady(): boolean {
        return true;
    }
}

describe('Spec Compliance', () => {
    const Sr = 44100;
    const ZeroSend = new Float32Array(65536);

    function makeRegion(
        genOverrides?: Array<[GeneratorType, number]>,
        mods?: Array<IModulator>,
        sampleEnd: number = 4096,
        sampleData?: ISampleData
    ): IRegion {
        if (sampleData === undefined) {
            sampleData = new SpecComplianceConstantSampleData();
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

    function makeReadyVoice(key: number, velocity: number, region: IRegion, ch?: Channel): Voice {
        if (ch === undefined) {
            ch = new Channel(0);
        }
        const v = new Voice();
        v.noteOn(0, key, velocity, region, Sr, ch);
        // Advance past the delay, attack and the 10 ms minimum note length by rendering 512 samples.
        for (let i = 0; i < 512; i += 64) {
            v.processBlock(ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
        }
        return v;
    }

    // ====================================================================
    // SfSpecTestResult
    // ====================================================================

    describe('SfSpecTestResult', () => {
        it('stores all constructor fields', () => {
            const r = new SfSpecTestResult(5, 'test name', true, 'ok');
            expect(r.id).toBe(5);
            expect(r.name).toBe('test name');
            expect(r.passed).toBe(true);
            expect(r.message).toBe('ok');
        });

        it('failed result stores false + message', () => {
            const r = new SfSpecTestResult(7, 'failing test', false, 'mismatch');
            expect(r.passed).toBe(false);
            expect(r.message).toBe('mismatch');
        });
    });

    // ====================================================================
    // SfSpecTestRunner — structure
    // ====================================================================

    describe('SfSpecTestRunner — run() returns 22 results', () => {
        const results = new SfSpecTestRunner().run();

        it('returns exactly 22 results', () => {
            expect(results.length).toBe(22);
        });

        it('each result has an id matching its 1-based index', () => {
            for (let i = 0; i < 22; i++) {
                expect(results[i].id).toBe(i + 1);
            }
        });

        it('each result has a non-empty name', () => {
            for (const r of results) {
                expect(r.name.length).toBeGreaterThan(0);
            }
        });
    });

    // ====================================================================
    // SfSpecTestRunner — individual tests pass
    // ====================================================================

    describe('SfSpecTestRunner — all 22 spec tests pass', () => {
        const results = new SfSpecTestRunner().run();

        it('every spec test passes', () => {
            expect(results.length).toBe(22);
            for (const r of results) {
                expect(r.passed, `#${r.id}: ${r.name}: ${r.message}`).toBe(true);
            }
        });
    });

    // ====================================================================
    // Voice — stealScore
    // ====================================================================

    describe('Voice — stealScore', () => {
        it('non-releasing voice has stealScore in [1, 2]', () => {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const region = makeRegion();
            const v = makeReadyVoice(60, 127, region, ch);
            // Voice is in sustain/attack — not releasing.
            expect(v.stealScore).toBeGreaterThanOrEqual(1.0);
            expect(v.stealScore).toBeLessThanOrEqual(2.0);
        });

        it('releasing voice has stealScore in [0, 1]', () => {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const region = makeRegion([[GeneratorType.ReleaseVolEnv, -3000]]); // ~0.125s release
            const v = makeReadyVoice(60, 127, region, ch);
            v.noteOff();
            // Advance a few samples into the release phase.
            v.processBlock(ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            expect(v.stealScore).toBeGreaterThanOrEqual(0);
            expect(v.stealScore).toBeLessThanOrEqual(1.0);
        });

        it('stealScore of releasing voice is lower than a sustaining voice', () => {
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const region = makeRegion([[GeneratorType.ReleaseVolEnv, -3000]]);

            const vSustain = makeReadyVoice(60, 127, region, ch);
            const vRelease = makeReadyVoice(60, 127, region, ch);
            vRelease.noteOff();
            vRelease.processBlock(
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                0,
                64
            );

            expect(vRelease.stealScore).toBeLessThan(vSustain.stealScore);
        });
    });
});
