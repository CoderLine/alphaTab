import type { IModulator } from '@coderline/alphasynth/core/bank/IRegion';
import { MathTables } from '@coderline/alphasynth/core/core/MathTables';
import { GeneratorType, TransformType } from '@coderline/alphasynth/core/core/SynthTypes';
import { Sf2Modulator } from '@coderline/alphasynth/core/soundfont/Sf2Region';
import { Channel } from '@coderline/alphasynth/core/synthesis/Channel';
import { ModulatorProcessor, ResolvedModulator } from '@coderline/alphasynth/core/synthesis/ModulatorProcessor';
import { describe, expect, it } from 'vitest';

describe('Modulator', () => {
    function makeChannel(): Channel {
        // Default CC values: CC7=100, CC10=64, CC11=127, CC91=40
        return new Channel(0);
    }

    function makeContrib(): Float64Array {
        return new Float64Array(GeneratorType.COUNT);
    }

    function makeIModulator(
        srcOper: number,
        destOper: number,
        amount: number,
        amtSrcOper = 0,
        transOper = TransformType.Linear
    ): IModulator {
        return new Sf2Modulator(srcOper, destOper, amount, amtSrcOper, transOper);
    }

    // ========================================================================
    // ModulatorProcessor.createDefaultModulators
    // ========================================================================

    describe('ModulatorProcessor.createDefaultModulators', () => {
        it('returns exactly 10 modulators', () => {
            const mods = ModulatorProcessor.createDefaultModulators();
            expect(mods.length).toBe(10);
        });

        it('all entries are ResolvedModulator instances', () => {
            const mods = ModulatorProcessor.createDefaultModulators();
            for (const m of mods) {
                expect(m).toBeInstanceOf(ResolvedModulator);
            }
        });

        it('#1 velocity -> InitialAttenuation: amount 960, concave negative unipolar', () => {
            const m = ModulatorProcessor.createDefaultModulators()[0];
            expect(m.destOper).toBe(GeneratorType.InitialAttenuation);
            expect(m.amount).toBe(960);
            expect(m.amtSrcOper).toBe(0);
            expect(m.transOper).toBe(TransformType.Linear);
            // srcOper: index=2, isCC=0, direction=1, polarity=0, curve=1(concave)
            // = (1<<10)|(0<<9)|(1<<8)|(0<<7)|2 = 1024+256+2 = 1282
            expect(m.srcOper).toBe(1282);
        });

        it('#2 velocity -> InitialFilterFc: amount -2400, linear negative unipolar', () => {
            const m = ModulatorProcessor.createDefaultModulators()[1];
            expect(m.destOper).toBe(GeneratorType.InitialFilterFc);
            expect(m.amount).toBe(-2400);
            // srcOper: index=2, isCC=0, direction=1, polarity=0, curve=0(linear)
            // = (0<<10)|(0<<9)|(1<<8)|(0<<7)|2 = 256+2 = 258
            expect(m.srcOper).toBe(258);
        });

        it('#3 channelPressure -> VibLfoToPitch: amount 50, linear positive unipolar', () => {
            const m = ModulatorProcessor.createDefaultModulators()[2];
            expect(m.destOper).toBe(GeneratorType.VibLfoToPitch);
            expect(m.amount).toBe(50);
            // srcOper: index=13, isCC=0, direction=0, polarity=0, curve=0
            expect(m.srcOper).toBe(13);
        });

        it('#4 CC1 -> VibLfoToPitch: amount 50, linear positive unipolar', () => {
            const m = ModulatorProcessor.createDefaultModulators()[3];
            expect(m.destOper).toBe(GeneratorType.VibLfoToPitch);
            expect(m.amount).toBe(50);
            // srcOper: index=1, isCC=1, direction=0, polarity=0, curve=0
            // = (1<<7)|1 = 129
            expect(m.srcOper).toBe(129);
        });

        it('#5 CC7 -> InitialAttenuation: amount 960, concave negative unipolar', () => {
            const m = ModulatorProcessor.createDefaultModulators()[4];
            expect(m.destOper).toBe(GeneratorType.InitialAttenuation);
            expect(m.amount).toBe(960);
            // srcOper: index=7, isCC=1, direction=1, polarity=0, curve=1(concave)
            // = (1<<10)|(1<<8)|(1<<7)|7 = 1024+256+128+7 = 1415
            expect(m.srcOper).toBe(1415);
        });

        it('#6 CC10 -> Pan: amount 500 (FluidSynth/hardware, not the §8.4.6 text), linear positive BIPOLAR', () => {
            const m = ModulatorProcessor.createDefaultModulators()[5];
            expect(m.destOper).toBe(GeneratorType.Pan);
            expect(m.amount).toBe(500);
            // srcOper: index=10, isCC=1, direction=0, polarity=1, curve=0
            // = (1<<9)|(1<<7)|10 = 512+128+10 = 650
            expect(m.srcOper).toBe(650);
        });

        it('#7 CC11 -> InitialAttenuation: amount 960, concave negative unipolar', () => {
            const m = ModulatorProcessor.createDefaultModulators()[6];
            expect(m.destOper).toBe(GeneratorType.InitialAttenuation);
            expect(m.amount).toBe(960);
            // srcOper: index=11, isCC=1, direction=1, polarity=0, curve=1(concave)
            // = (1<<10)|(1<<8)|(1<<7)|11 = 1024+256+128+11 = 1419
            expect(m.srcOper).toBe(1419);
        });

        it('#8 CC91 -> ReverbEffectsSend: amount 200, linear positive unipolar', () => {
            const m = ModulatorProcessor.createDefaultModulators()[7];
            expect(m.destOper).toBe(GeneratorType.ReverbEffectsSend);
            expect(m.amount).toBe(200);
            // srcOper: index=91, isCC=1, direction=0, polarity=0, curve=0
            // = (1<<7)|91 = 219
            expect(m.srcOper).toBe(219);
        });

        it('#9 CC93 -> ChorusEffectsSend: amount 200, linear positive unipolar', () => {
            const m = ModulatorProcessor.createDefaultModulators()[8];
            expect(m.destOper).toBe(GeneratorType.ChorusEffectsSend);
            expect(m.amount).toBe(200);
            // srcOper: index=93, isCC=1, direction=0, polarity=0, curve=0
            // = (1<<7)|93 = 221
            expect(m.srcOper).toBe(221);
        });

        it('#10 pitch wheel -> FineTune: amount 12700, bipolar linear, amount source = pitch wheel sensitivity', () => {
            const m = ModulatorProcessor.createDefaultModulators()[9];
            expect(m.destOper).toBe(GeneratorType.FineTune);
            expect(m.amount).toBe(12700);
            // srcOper: index=14, isCC=0, direction=0, polarity=1, curve=0 = (1<<9)|14 = 526
            expect(m.srcOper).toBe(526);
            expect(m.amtSrcOper).toBe(16);
        });

        it('each call returns an independent array', () => {
            const a = ModulatorProcessor.createDefaultModulators();
            const b = ModulatorProcessor.createDefaultModulators();
            expect(a).not.toBe(b);
            a[0].amount = 9999;
            expect(b[0].amount).toBe(960);
        });
    });

    // ========================================================================
    // ModulatorProcessor.mergeModulators
    // ========================================================================

    describe('ModulatorProcessor.mergeModulators', () => {
        it('no instrument or preset mods: output equals defaults', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const out: Array<ResolvedModulator> = [];
            const count = ModulatorProcessor.mergeModulators(defaults, [], [], out);
            expect(count).toBe(10);
            expect(out.length).toBe(10);
            // Spot-check first entry matches default #1
            expect(out[0].destOper).toBe(GeneratorType.InitialAttenuation);
            expect(out[0].amount).toBe(960);
        });

        it('clears existing content in outMerged before filling', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const out: Array<ResolvedModulator> = [new ResolvedModulator(), new ResolvedModulator()];
            ModulatorProcessor.mergeModulators(defaults, [], [], out);
            expect(out.length).toBe(10);
        });

        it('instrument mod with matching triple and amount != 0 replaces default', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            // Replace #1 (velocity->attenuation, srcOper=1282, dest=48, amtSrc=0) with amount=500
            const instMod = makeIModulator(1282, GeneratorType.InitialAttenuation, 500, 0);
            const out: Array<ResolvedModulator> = [];
            const count = ModulatorProcessor.mergeModulators(defaults, [instMod], [], out);
            // Count stays at 10 (replacement, not addition)
            expect(count).toBe(10);
            // Find the replaced entry
            const replaced = out.find(m => m.srcOper === 1282 && m.destOper === GeneratorType.InitialAttenuation);
            expect(replaced).toBeDefined();
            expect(replaced!.amount).toBe(500);
        });

        it('instrument mod with matching triple and amount = 0 cancels the default', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            // Cancel #1 (srcOper=1282, dest=48, amtSrc=0)
            const instMod = makeIModulator(1282, GeneratorType.InitialAttenuation, 0, 0);
            const out: Array<ResolvedModulator> = [];
            const count = ModulatorProcessor.mergeModulators(defaults, [instMod], [], out);
            expect(count).toBe(9); // one default removed
            // Cancelled entry should not appear
            const cancelled = out.find(
                m => m.srcOper === 1282 && m.destOper === GeneratorType.InitialAttenuation && m.amtSrcOper === 0
            );
            expect(cancelled).toBeUndefined();
        });

        it('instrument mod with novel triple is appended as new', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const novel = makeIModulator(0xabcd, GeneratorType.ModLfoToPitch, 300, 0);
            const out: Array<ResolvedModulator> = [];
            const count = ModulatorProcessor.mergeModulators(defaults, [novel], [], out);
            expect(count).toBe(11); // 10 defaults + 1 new
            const added = out.find(m => m.srcOper === 0xabcd);
            expect(added).toBeDefined();
            expect(added!.amount).toBe(300);
        });

        it('preset mods are always appended regardless of triple match', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            // Preset mod with same triple as default #1 — should STILL be appended (additive)
            const presetMod = makeIModulator(1282, GeneratorType.InitialAttenuation, 100, 0);
            const out: Array<ResolvedModulator> = [];
            const count = ModulatorProcessor.mergeModulators(defaults, [], [presetMod], out);
            expect(count).toBe(11); // 10 defaults + 1 preset
            // Default #1 still exists with original amount
            const defaultEntry = out.find(
                m => m.srcOper === 1282 && m.destOper === GeneratorType.InitialAttenuation && m.amount === 960
            );
            expect(defaultEntry).toBeDefined();
            // Preset entry also exists with its own amount
            const presetEntry = out.find(
                m => m.srcOper === 1282 && m.destOper === GeneratorType.InitialAttenuation && m.amount === 100
            );
            expect(presetEntry).toBeDefined();
        });

        it('output entries are independent ResolvedModulator instances', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const out: Array<ResolvedModulator> = [];
            ModulatorProcessor.mergeModulators(defaults, [], [], out);
            out[0].amount = 9999;
            expect(defaults[0].amount).toBe(960); // original unchanged
        });

        it('successive calls with the same outMerged reuse existing object identities', () => {
            // The pool-reuse design: objects beyond the write cursor are retained
            // between calls so the second call never constructs new ResolvedModulator instances.
            const defaults = ModulatorProcessor.createDefaultModulators();
            const out: Array<ResolvedModulator> = [];
            ModulatorProcessor.mergeModulators(defaults, [], [], out);
            // Capture the object references after the first call.
            const refs = out.map(m => m);
            ModulatorProcessor.mergeModulators(defaults, [], [], out);
            // All 10 slots must be the same objects (reused, not reconstructed).
            for (let i = 0; i < 10; i++) {
                expect(out[i]).toBe(refs[i]);
            }
        });

        it('cancel followed by re-merge reuses the freed pool slot on the next append', () => {
            // Cancel one default, then re-merge with a novel instrument mod.
            // The novel mod should occupy the vacated slot rather than a new allocation.
            const defaults = ModulatorProcessor.createDefaultModulators();
            const out: Array<ResolvedModulator> = [];
            ModulatorProcessor.mergeModulators(defaults, [], [], out);
            const slotsAfterFirst = out.length; // 10
            expect(slotsAfterFirst).toBe(10);

            // Cancel #1 (srcOper=1282, dest=48, amtSrc=0) + append one novel mod.
            const cancel = makeIModulator(1282, GeneratorType.InitialAttenuation, 0, 0);
            const novel = makeIModulator(0x1234, GeneratorType.Pan, 42, 0);
            ModulatorProcessor.mergeModulators(defaults, [cancel, novel], [], out);

            // Net count: 10 - 1 + 1 = 10
            expect(out.length).toBe(10);
            const novelEntry = out.find(m => m.srcOper === 0x1234);
            expect(novelEntry).toBeDefined();
            expect(novelEntry!.amount).toBe(42);
        });
    });

    // ========================================================================
    // ModulatorProcessor.evaluate
    // ========================================================================

    describe('ModulatorProcessor.evaluate', () => {
        it('zeroes outContrib even when it has existing content', () => {
            const ch = makeChannel();
            const contrib = makeContrib();
            contrib.fill(99);
            ModulatorProcessor.evaluate([], 0, ch, 60, 100, contrib);
            for (let i = 0; i < contrib.length; i++) {
                expect(contrib[i]).toBe(0);
            }
        });

        it('empty modulator list leaves all contributions zero', () => {
            const ch = makeChannel();
            const contrib = makeContrib();
            ModulatorProcessor.evaluate([], 0, ch, 60, 100, contrib);
            expect(contrib.every(v => v === 0)).toBe(true);
        });

        it('skips modulators with destOper out of range', () => {
            const ch = makeChannel();
            const contrib = makeContrib();
            const bad = makeIModulator(0, 999, 100); // destOper 999 is out of range
            ModulatorProcessor.evaluate([bad], 1, ch, 60, 100, contrib);
            expect(contrib.every(v => v === 0)).toBe(true);
        });

        it('skips a modulator with destOper = GeneratorType.COUNT (exact upper boundary)', () => {
            // GeneratorType.COUNT is the first invalid index — the guard is `dest >= COUNT`,
            // so COUNT itself must be rejected, not written to outContrib[-1] or wrapping.
            const ch = makeChannel();
            const contrib = makeContrib();
            const atBoundary = makeIModulator(0, GeneratorType.COUNT, 100);
            ModulatorProcessor.evaluate([atBoundary], 1, ch, 60, 100, contrib);
            expect(contrib.every(v => v === 0)).toBe(true);
        });

        it('velocity modulator #1: max velocity (127) contributes 0 cB attenuation', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            // Isolate only modulator #1 (velocity -> attenuation, concave negative)
            const mod1: Array<IModulator> = [defaults[0]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod1, 1, ch, 60, 127, contrib);
            // At velocity=127, direction=negative → x=0, concave[0]=0 → contribution=0
            expect(contrib[GeneratorType.InitialAttenuation]).toBeCloseTo(0, 5);
        });

        it('velocity modulator #1: min velocity (0) contributes 960 × 127/128 cB attenuation', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            const mod1: Array<IModulator> = [defaults[0]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod1, 1, ch, 60, 0, contrib);
            // Velocity 0, descending: x = 127/128, concave[127] = 1 capped at the 127/128 maximum → 960 × 127/128
            expect(contrib[GeneratorType.InitialAttenuation]).toBeCloseTo(952.5, 5);
        });

        it('velocity modulator #1: mid velocity produces intermediate attenuation', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(
                ModulatorProcessor.createDefaultModulatorList(),
                defaults.length,
                ch,
                60,
                64,
                contrib
            );
            const att = contrib[GeneratorType.InitialAttenuation];
            expect(att).toBeGreaterThan(0);
            expect(att).toBeLessThan(960 * 3); // three attenuation mods
        });

        it('CC7=127 (max volume) contributes 0 cB from modulator #5', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            ch.handleControlChange(7, 127);
            // Isolate only modulator #5 (CC7 -> attenuation)
            const mod5: Array<IModulator> = [defaults[4]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod5, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.InitialAttenuation]).toBeCloseTo(0, 5);
        });

        it('CC7=0 (min volume) contributes 960 × 127/128 cB from modulator #5', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            ch.handleControlChange(7, 0);
            const mod5: Array<IModulator> = [defaults[4]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod5, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.InitialAttenuation]).toBeCloseTo(952.5, 5);
        });

        // Regression — SF2 §8.2.2 concave coefficient.
        // Endpoint tests (CC7=0 / CC7=127) hit clamped table values (concave[0]=0,
        // concave[127]=1) and would pass even with a halved coefficient. These
        // intermediate CC and velocity values exercise the curve's actual shape;
        // a 2× error anywhere in the concave pipeline produces a ~50% deviation
        // that these tolerances (±2 cB) catch but float-indexing noise does not.
        // Expected values match the SF2 formula `att_cB = 960 × concave[127 − cc]`
        // where concave[i] = -(40/96) × log10((127-i)/127).
        it('CC7=72 → 98.588490 cB from modulator #5 (intermediate CC, catches halved-coefficient bug)', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            ch.handleControlChange(7, 72);
            const mod5: Array<IModulator> = [defaults[4]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod5, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.InitialAttenuation]).toBeCloseTo(98.58849, 4);
            expect(contrib[GeneratorType.InitialAttenuation]).toBeCloseTo(960 * (-(40 / 96) * Math.log10(72 / 127)), 9);
        });

        it('CC7=100 (GM default) → 41.521488 cB from modulator #5 (concave[27])', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            ch.handleControlChange(7, 100);
            const mod5: Array<IModulator> = [defaults[4]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod5, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.InitialAttenuation]).toBeCloseTo(41.521488, 5);
            expect(contrib[GeneratorType.InitialAttenuation]).toBeCloseTo(
                960 * (-(40 / 96) * Math.log10(100 / 127)),
                9
            );
        });

        it('velocity=95 → 50.432046 cB from modulator #1 (intermediate vel, concave[32])', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            const mod1: Array<IModulator> = [defaults[0]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod1, 1, ch, 60, 95, contrib);
            expect(contrib[GeneratorType.InitialAttenuation]).toBeCloseTo(50.432046, 5);
        });

        it('CC10=0 (full left) contributes -500 to Pan from modulator #6', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            ch.handleControlChange(10, 0);
            const mod6: Array<IModulator> = [defaults[5]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod6, 1, ch, 60, 64, contrib);
            // CC10=0: 0 → -1 (SF2 §8.4.6), output = -1 × 500
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(-500, 6);
        });

        it('CC10=127 (full right) contributes +496.09375 (127/128 × 500) to Pan from modulator #6', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            ch.handleControlChange(10, 127);
            const mod6: Array<IModulator> = [defaults[5]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod6, 1, ch, 60, 64, contrib);
            // CC10=127 maps to 127/128 (SF2 §8.4.6): 500 × 127/128
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(496.09375, 6);
        });

        it('CC10=64 (center) contributes exactly zero Pan offset from modulator #6', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel(); // default CC10=64
            const mod6: Array<IModulator> = [defaults[5]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod6, 1, ch, 60, 64, contrib);
            // CC10=64: 64/128 → bipolar 0 (SF2 §9.5.3 Table 2)
            expect(contrib[GeneratorType.Pan]).toBe(0);
        });

        it('CC91 at default (40) contributes to ReverbEffectsSend', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel(); // CC91=40 by default
            const mod8: Array<IModulator> = [defaults[7]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod8, 1, ch, 60, 64, contrib);
            // CC91=40: 40/128 × 200
            expect(contrib[GeneratorType.ReverbEffectsSend]).toBeCloseTo(62.5, 6);
        });

        it('CC93=0 contributes 0 to ChorusEffectsSend from modulator #9', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            ch.handleControlChange(93, 0);
            const mod9: Array<IModulator> = [defaults[8]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod9, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.ChorusEffectsSend]).toBeCloseTo(0, 5);
        });

        it('respects count parameter: extra entries beyond count are ignored', () => {
            const ch = makeChannel();
            const contrib = makeContrib();
            const mods = [makeIModulator(0, GeneratorType.Pan, 500), makeIModulator(0, GeneratorType.Pan, 500)];
            // Only process first entry
            ModulatorProcessor.evaluate(mods, 1, ch, 60, 64, contrib);
            // srcOper=0 → none (always 1.0), linear positive unipolar, amount=500 → output=500
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(500, 5);
        });

        it('TransformType.AbsoluteValue takes absolute value of output', () => {
            const ch = makeChannel();
            const contrib = makeContrib();
            // srcOper=0 (none=1.0), direction=0, polarity=0 → source=1.0, amount=-300 → output=-300
            // With AbsoluteValue transform → |−300| = 300
            const mod = makeIModulator(0, GeneratorType.Pan, -300, 0, TransformType.AbsoluteValue);
            ModulatorProcessor.evaluate([mod], 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(300, 5);
        });

        it('multiple modulators targeting the same dest accumulate additively', () => {
            const ch = makeChannel();
            const contrib = makeContrib();
            // Two mods, each source=none (→1.0), amount=200 → total=400
            const m1 = makeIModulator(0, GeneratorType.Pan, 200);
            const m2 = makeIModulator(0, GeneratorType.Pan, 200);
            ModulatorProcessor.evaluate([m1, m2], 2, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(400, 5);
        });

        it('a reused scratch with stale content gives the same contributions as a fresh one', () => {
            const ch = makeChannel();
            ch.handleControlChange(1, 96);
            // velocity → link of mod 1 (100/128 × 64 = 50); link → Pan (50/128 × 500 = 195.3125);
            // velocity × CC1 → FineTune exercises the secondary source.
            const mods = [
                makeIModulator(2, 0x8000 | 1, 64),
                makeIModulator(0x007f, GeneratorType.Pan, 500),
                makeIModulator(2, GeneratorType.FineTune, 100, 0x0081)
            ];
            const fresh = makeContrib();
            ModulatorProcessor.evaluate(mods, mods.length, ch, 60, 100, fresh);
            const scratch = new Float64Array(ModulatorProcessor.scratchLength(mods.length));
            const reused = makeContrib();
            for (let round = 0; round < 2; round++) {
                scratch.fill(1e9);
                ModulatorProcessor.evaluate(mods, mods.length, ch, 60, 100, reused, scratch);
                for (let i = 0; i < reused.length; i++) {
                    expect(reused[i]).toBe(fresh[i]);
                }
            }
            expect(fresh[GeneratorType.Pan]).toBe(195.3125);
            expect(fresh[GeneratorType.FineTune]).toBe((100 / 128) * (96 / 128) * 100);
        });
    });

    // ========================================================================
    // evaluateSource — curve correctness
    // ========================================================================

    describe('evaluateSource curve correctness', () => {
        it('linear positive unipolar CC at max (127) yields 127/128 * amount', () => {
            const ch = makeChannel();
            ch.handleControlChange(20, 127);
            // srcOper: index=20, isCC=1, direction=0, polarity=0, curve=0(linear) = (1<<7)|20 = 148
            const mod = makeIModulator(148, GeneratorType.Pan, 1000);
            const contrib = makeContrib();
            ModulatorProcessor.evaluate([mod], 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(992.1875, 6);
        });

        it('linear negative unipolar CC at max (127) yields 0.0 * amount', () => {
            const ch = makeChannel();
            ch.handleControlChange(20, 127);
            // srcOper: index=20, isCC=1, direction=1, polarity=0, curve=0 = (1<<8)|(1<<7)|20 = 256+128+20 = 404
            const mod = makeIModulator(404, GeneratorType.Pan, 1000);
            const contrib = makeContrib();
            ModulatorProcessor.evaluate([mod], 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(0, 5);
        });

        it('concave positive unipolar at input 127 yields 127/128 * amount (curve capped at the 7-bit maximum)', () => {
            const ch = makeChannel();
            ch.handleControlChange(20, 127);
            // srcOper: index=20, isCC=1, direction=0, polarity=0, curve=1(concave) = (1<<10)|(1<<7)|20 = 1024+128+20 = 1172
            const mod = makeIModulator(1172, GeneratorType.Pan, 1000);
            const contrib = makeContrib();
            ModulatorProcessor.evaluate([mod], 1, ch, 60, 64, contrib);
            // At CC=127: x=127/128, index 127, concaveCurve[127]=1.0 capped at 127/128
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(992.1875, 6);
        });

        it('concave positive unipolar at input 0 yields 0.0 * amount', () => {
            const ch = makeChannel();
            ch.handleControlChange(20, 0);
            // Same srcOper as above
            const mod = makeIModulator(1172, GeneratorType.Pan, 1000);
            const contrib = makeContrib();
            ModulatorProcessor.evaluate([mod], 1, ch, 60, 64, contrib);
            // At CC=0: x=0, tableIdx=0, concaveCurve[0]=0.0
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(0, 5);
        });

        it('convex positive unipolar at input 127 yields 127/128 * amount', () => {
            const ch = makeChannel();
            ch.handleControlChange(20, 127);
            // srcOper: index=20, isCC=1, direction=0, polarity=0, curve=2(convex) = (2<<10)|(1<<7)|20 = 2048+128+20 = 2196
            const mod = makeIModulator(2196, GeneratorType.Pan, 1000);
            const contrib = makeContrib();
            ModulatorProcessor.evaluate([mod], 1, ch, 60, 64, contrib);
            // convexCurve[127] = 1.0 capped at 127/128
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(992.1875, 6);
        });

        it('convex positive unipolar at input 0 yields 0.0 * amount', () => {
            const ch = makeChannel();
            ch.handleControlChange(20, 0);
            const mod = makeIModulator(2196, GeneratorType.Pan, 1000);
            const contrib = makeContrib();
            ModulatorProcessor.evaluate([mod], 1, ch, 60, 64, contrib);
            // convexCurve[0] = 1.0 - concaveCurve[127] = 1.0 - 1.0 = 0.0
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(0, 5);
        });

        it('switch positive unipolar: value at threshold (>=64) yields 1.0 * amount', () => {
            const ch = makeChannel();
            ch.handleControlChange(20, 64);
            // srcOper: curve=3(switch), index=20, isCC=1, direction=0, polarity=0
            // = (3<<10)|(1<<7)|20 = 3072+128+20 = 3220
            const mod = makeIModulator(3220, GeneratorType.Pan, 500);
            const contrib = makeContrib();
            ModulatorProcessor.evaluate([mod], 1, ch, 60, 64, contrib);
            // CC=64: x=64/128 = 0.5 >= 0.5 → 1.0; output=500
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(500, 5);
        });

        it('switch positive unipolar: value below threshold (<64) yields 0.0 * amount', () => {
            const ch = makeChannel();
            ch.handleControlChange(20, 63);
            const mod = makeIModulator(3220, GeneratorType.Pan, 500);
            const contrib = makeContrib();
            ModulatorProcessor.evaluate([mod], 1, ch, 60, 64, contrib);
            // CC=63: x=63/128 < 0.5 → 0.0; output=0
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(0, 5);
        });

        it('none source (index=0, general) always evaluates to 1.0', () => {
            // srcOper=0: index=0, isCC=0, dir=0, pol=0, linear → raw=127, x=1.0 → curved=1.0
            const ch = makeChannel();
            const mod = makeIModulator(0, GeneratorType.Pan, 700);
            const contrib = makeContrib();
            ModulatorProcessor.evaluate([mod], 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(700, 5);
        });

        it('velocity source (general index=2) reflects key-on velocity', () => {
            // srcOper: index=2, isCC=0, dir=0, pol=0, linear = 2
            const ch = makeChannel();
            const mod = makeIModulator(2, GeneratorType.Pan, 127);
            const contrib = makeContrib();
            ModulatorProcessor.evaluate([mod], 1, ch, 60, 64, contrib);
            // velocity=64: x=64/128 → 0.5 × 127
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(63.5, 6);
        });

        it('key source (general index=3) reflects note key number', () => {
            // srcOper: index=3, isCC=0, dir=0, pol=0, linear = 3
            const ch = makeChannel();
            const mod = makeIModulator(3, GeneratorType.Pan, 127);
            const contrib = makeContrib();
            ModulatorProcessor.evaluate([mod], 1, ch, 69, 100, contrib);
            // key=69: x=69/128, output = 69/128 × 127
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(68.4609375, 6);
        });

        it('secondary source (amtSrcOper) scales the primary output', () => {
            // primary source=none(1.0), secondary=none(1.0), amount=1000 → 1000
            const ch = makeChannel();
            const mod = makeIModulator(0, GeneratorType.Pan, 1000, 0);
            const contrib = makeContrib();
            ModulatorProcessor.evaluate([mod], 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(1000, 5);
        });

        it('concave curve mid-point is between 0 and 1 (non-linear)', () => {
            // Verify that at input≈63 the concave output is not 0.5 (it curves toward 0)
            const curved = MathTables.concaveCurve[63];
            expect(curved).toBeGreaterThan(0);
            expect(curved).toBeLessThan(0.5);
        });
    });

    // ========================================================================
    // ModulatorProcessor — channel pressure (modulator #3)
    // ========================================================================

    describe('ModulatorProcessor — channel pressure (modulator #3)', () => {
        it('pressure=0 contributes 0 to VibLfoToPitch', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = new Channel(0);
            ch.applyChannelPressure(0);
            const mod3: Array<IModulator> = [defaults[2]];
            const contrib = new Float64Array(GeneratorType.COUNT);
            ModulatorProcessor.evaluate(mod3, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.VibLfoToPitch]).toBeCloseTo(0, 5);
        });

        it('pressure=127 contributes 50 × 127/128 cents to VibLfoToPitch', () => {
            // Modulator #3: channelPressure → VibLfoToPitch, amount=50, linear positive unipolar.
            // At pressure=127: x=127/128, output = 50 × 127/128 cents.
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = new Channel(0);
            ch.applyChannelPressure(127);
            const mod3: Array<IModulator> = [defaults[2]];
            const contrib = new Float64Array(GeneratorType.COUNT);
            ModulatorProcessor.evaluate(mod3, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.VibLfoToPitch]).toBeCloseTo(49.609375, 6);
        });

        it('pressure=64 contributes 25 cents (linear mid-point)', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = new Channel(0);
            ch.applyChannelPressure(64);
            const mod3: Array<IModulator> = [defaults[2]];
            const contrib = new Float64Array(GeneratorType.COUNT);
            ModulatorProcessor.evaluate(mod3, 1, ch, 60, 64, contrib);
            // 64/128 × 50
            expect(contrib[GeneratorType.VibLfoToPitch]).toBeCloseTo(25, 6);
        });
    });

    // ========================================================================
    // Default modulators: each evaluated in isolation at intermediate inputs
    // against spec-derived expected values (SF2 §8.4.1 Table 8). Endpoint-only
    // tests pass with any monotonic curve hitting {0,max}; these intermediate
    // tests fail if a curve coefficient, amount, source index, direction, or
    // polarity is off.
    // ========================================================================

    describe('ModulatorProcessor.evaluate — all default modulators at intermediate inputs', () => {
        // Mod #2: velocity → InitialFilterFc (linear negative unipolar, amount=−2400)
        // At vel=64 (SF2 §8.4.2): −2400 × (127 − 64)/128 = −1181.25 cents of filter cutoff
        it('#2 vel=64 → -1181.25 cents to InitialFilterFc', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            const mod2: Array<IModulator> = [defaults[1]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod2, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.InitialFilterFc]).toBeCloseTo(-1181.25, 6);
            expect(contrib[GeneratorType.InitialFilterFc]).toBeCloseTo((-2400 * (127 - 64)) / 128, 9);
        });

        it('#2 vel=0 → -2381.25 cents (-2400 × 127/128, full filter close at silence)', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            const mod2: Array<IModulator> = [defaults[1]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod2, 1, ch, 60, 0, contrib);
            expect(contrib[GeneratorType.InitialFilterFc]).toBeCloseTo(-2381.25, 6);
        });

        it('#2 vel=127 → 0 cents (no filter reduction at full velocity)', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            const mod2: Array<IModulator> = [defaults[1]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod2, 1, ch, 60, 127, contrib);
            expect(contrib[GeneratorType.InitialFilterFc]).toBeCloseTo(0, 1);
        });

        // Mod #4: CC1 → VibLfoToPitch (linear positive unipolar, amount=50)
        it('#4 CC1=64 → 25 cents to VibLfoToPitch', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            ch.handleControlChange(1, 64);
            const mod4: Array<IModulator> = [defaults[3]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod4, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.VibLfoToPitch]).toBeCloseTo(25, 6);
        });

        it('#4 CC1=127 → 49.609375 cents to VibLfoToPitch', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            ch.handleControlChange(1, 127);
            const mod4: Array<IModulator> = [defaults[3]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod4, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.VibLfoToPitch]).toBeCloseTo(49.609375, 6);
        });

        // Mod #6: CC10 → Pan (linear positive BIPOLAR, amount=500)
        // BIPOLAR: x = (cc/128) × 2 − 1, so CC10=32 → −0.5 → ×500 = −250
        it('#6 CC10=32 → -250 to Pan (intermediate bipolar)', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            ch.handleControlChange(10, 32);
            const mod6: Array<IModulator> = [defaults[5]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod6, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(-250, 6);
        });

        it('#6 CC10=96 → +250 to Pan (intermediate bipolar, right side)', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            ch.handleControlChange(10, 96);
            const mod6: Array<IModulator> = [defaults[5]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod6, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.Pan]).toBeCloseTo(250, 6);
        });

        // Mod #7: CC11 → InitialAttenuation (concave negative unipolar, amount=960).
        // Same curve as CC7 but independent source — if someone wires CC7 into #7
        // by mistake, CC11=64 + CC7=127 would give 0 cB instead of ~119.
        it('#7 CC11=64 → 119.049499 cB to InitialAttenuation (distinct from CC7 path)', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            ch.handleControlChange(11, 64);
            ch.handleControlChange(7, 127); // isolate: no contribution from CC7
            const mod7: Array<IModulator> = [defaults[6]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod7, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.InitialAttenuation]).toBeCloseTo(119.049499, 5);
        });

        it('#7 CC11=0 → 952.5 cB (full attenuation from expression, 127/128 cap)', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            ch.handleControlChange(11, 0);
            const mod7: Array<IModulator> = [defaults[6]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod7, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.InitialAttenuation]).toBeCloseTo(952.5, 6);
        });

        // Mod #8: CC91 → ReverbEffectsSend (linear positive unipolar, amount=200)
        it('#8 CC91=64 → 100 to ReverbEffectsSend (intermediate)', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            ch.handleControlChange(91, 64);
            const mod8: Array<IModulator> = [defaults[7]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod8, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.ReverbEffectsSend]).toBeCloseTo(100, 6);
        });

        it('#8 CC91=127 → 198.4375 to ReverbEffectsSend (max, 127/128)', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            ch.handleControlChange(91, 127);
            const mod8: Array<IModulator> = [defaults[7]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod8, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.ReverbEffectsSend]).toBeCloseTo(198.4375, 6);
        });

        // Mod #9: CC93 → ChorusEffectsSend (linear positive unipolar, amount=200)
        it('#9 CC93=64 → 100 to ChorusEffectsSend', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            ch.handleControlChange(93, 64);
            const mod9: Array<IModulator> = [defaults[8]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod9, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.ChorusEffectsSend]).toBeCloseTo(100, 6);
        });

        it('#9 CC93=127 → 198.4375 to ChorusEffectsSend (max, 127/128)', () => {
            const defaults = ModulatorProcessor.createDefaultModulators();
            const ch = makeChannel();
            ch.handleControlChange(93, 127);
            const mod9: Array<IModulator> = [defaults[8]];
            const contrib = makeContrib();
            ModulatorProcessor.evaluate(mod9, 1, ch, 60, 64, contrib);
            expect(contrib[GeneratorType.ChorusEffectsSend]).toBeCloseTo(198.4375, 6);
        });
    });

    // ========================================================================
    // SF2 §8.2.1 source transform: 4 curves × 2 direction × 2 polarity = 16 combos.
    //
    // srcOper bit layout:
    //   bits 0..6 = controller index
    //   bit 7     = 1 for MIDI CC, 0 for general controller
    //   bit 8     = direction (0 positive, 1 negative)
    //   bit 9     = polarity  (0 unipolar, 1 bipolar)
    //   bits 10-11 = curve type (0 linear, 1 concave, 2 convex, 3 switch)
    //
    // The ModulatorProcessor applies, in order: normalize to [0,127/128] (v/128) → direction
    // flip (x = 127/128 − v/128 if neg) → bipolar remap (x = 2x−1 if bipolar) → curve lookup
    // at index trunc(128·|x|).
    // At CC1=32 (intermediate), every combo produces a distinct output; a wired-wrong
    // curve/direction/polarity permutation would flip a sign or change magnitude ≥50%.
    // ========================================================================

    describe('Source transforms — 16 curve × direction × polarity combinations at CC1=32', () => {
        const Cc1Value = 32;
        const Amt = 1000; // scales output so rounding artefacts stay below tolerance

        const CurveLinear = 0;
        const CurveConcave = 1;
        const CurveConvex = 2;
        const CurveSwitch = 3;

        function srcOper(curve: number, dir: number, pol: number): number {
            // CC1 source (index=1), MIDI-CC flag set
            return (curve << 10) | (pol << 9) | (dir << 8) | (1 << 7) | 1;
        }

        function runMod(curve: number, dir: number, pol: number): number {
            const ch = makeChannel();
            ch.handleControlChange(1, Cc1Value);
            const mod = makeIModulator(srcOper(curve, dir, pol), GeneratorType.ReverbEffectsSend, Amt);
            const contrib = makeContrib();
            ModulatorProcessor.evaluate([mod], 1, ch, 60, 64, contrib);
            return contrib[GeneratorType.ReverbEffectsSend];
        }

        // Linear: output = x (directly)
        it('Linear pos uni → x = CC/128', () => {
            expect(runMod(CurveLinear, 0, 0)).toBeCloseTo(250, 6);
        });

        it('Linear pos bi → x = 2·CC/128 − 1', () => {
            expect(runMod(CurveLinear, 0, 1)).toBeCloseTo(-500, 6);
        });

        it('Linear neg uni → x = (127 − CC)/128', () => {
            expect(runMod(CurveLinear, 1, 0)).toBeCloseTo(742.1875, 6);
        });

        it('Linear neg bi → x = 2·(127 − CC)/128 − 1', () => {
            expect(runMod(CurveLinear, 1, 1)).toBeCloseTo(484.375, 6);
        });

        // Concave: output = concave[trunc(128·|x|)] (sign of x preserved if negative)
        it('Concave pos uni → concave[32] × AMT', () => {
            expect(runMod(CurveConcave, 0, 0)).toBeCloseTo(MathTables.concaveCurve[32] * Amt, 1);
        });

        it('Concave pos bi → negative output (2·32/128 − 1 = −0.5)', () => {
            // x=-0.5, tableIdx=64, output = -concave[64] × AMT = -126.859655
            expect(runMod(CurveConcave, 0, 1)).toBeCloseTo(-MathTables.concaveCurve[64] * Amt, 6);
            expect(runMod(CurveConcave, 0, 1)).toBeCloseTo(-126.859655, 5);
        });

        it('Concave neg uni → concave[95] × AMT (x=1-0.252=0.748)', () => {
            expect(runMod(CurveConcave, 1, 0)).toBeCloseTo(MathTables.concaveCurve[95] * Amt, 1);
        });

        it('Concave neg bi → concave[62] × AMT (x=2·95/128−1=0.484375)', () => {
            expect(runMod(CurveConcave, 1, 1)).toBeCloseTo(MathTables.concaveCurve[62] * Amt, 6);
            expect(runMod(CurveConcave, 1, 1)).toBeCloseTo(121.204318, 5);
        });

        // Convex: output = convex[floor(|x|·127)] = 1 - concave[127 - tableIdx]
        it('Convex pos uni → convex[32] × AMT', () => {
            expect(runMod(CurveConvex, 0, 0)).toBeCloseTo(MathTables.convexCurve[32] * Amt, 1);
        });

        it('Convex pos bi → negative output (x=-0.5)', () => {
            expect(runMod(CurveConvex, 0, 1)).toBeCloseTo(-MathTables.convexCurve[64] * Amt, 6);
            expect(runMod(CurveConvex, 0, 1)).toBeCloseTo(-875.990105, 5);
        });

        it('Convex neg uni → convex[95] × AMT (x=0.748)', () => {
            expect(runMod(CurveConvex, 1, 0)).toBeCloseTo(MathTables.convexCurve[95] * Amt, 1);
        });

        it('Convex neg bi → convex[62] × AMT (x=0.484375)', () => {
            expect(runMod(CurveConvex, 1, 1)).toBeCloseTo(MathTables.convexCurve[62] * Amt, 6);
            expect(runMod(CurveConvex, 1, 1)).toBeCloseTo(870.244987, 5);
        });

        // Switch: unipolar threshold 0.5 → {0,1}; bipolar threshold 0 → {-1,+1}
        it('Switch pos uni → 0 (x=0.252 < 0.5)', () => {
            expect(runMod(CurveSwitch, 0, 0)).toBeCloseTo(0, 1);
        });

        it('Switch pos bi → -AMT (x=-0.496 < 0)', () => {
            expect(runMod(CurveSwitch, 0, 1)).toBeCloseTo(-Amt, 1);
        });

        it('Switch neg uni → AMT (x=0.748 ≥ 0.5)', () => {
            expect(runMod(CurveSwitch, 1, 0)).toBeCloseTo(Amt, 1);
        });

        it('Switch neg bi → AMT (x=0.496 ≥ 0)', () => {
            expect(runMod(CurveSwitch, 1, 1)).toBeCloseTo(Amt, 1);
        });
    });
});
