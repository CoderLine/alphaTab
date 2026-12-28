import type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import { Sf2SoundBank } from '@coderline/alphasynth/core/soundfont/Sf2SoundBank';
import { Channel } from '@coderline/alphasynth/core/synthesis/Channel';
import { ModulatorProcessor } from '@coderline/alphasynth/core/synthesis/ModulatorProcessor';
import { Voice } from '@coderline/alphasynth/core/synthesis/Voice';
import { Sf2Builder, type Sf2ZoneBuilder } from 'test/test-helpers/Sf2Builder';
import { describe, expect, it } from 'vitest';

/**
 * One-preset, one-instrument font with all four zone layers exposed, for SF2 §8–§9.5 modulator tests.
 * Call `finish()` after adding generators/modulators; it writes sampleID / instrument last.
 * @internal
 */
class A8Font {
    readonly builder: Sf2Builder;
    readonly instGlobal: Sf2ZoneBuilder;
    readonly instLocal: Sf2ZoneBuilder;
    readonly presetGlobal: Sf2ZoneBuilder;
    readonly presetLocal: Sf2ZoneBuilder;
    private readonly _sample: number;
    private readonly _instrument: number;

    constructor(data: Int16Array, sampleModes: number) {
        this.builder = new Sf2Builder();
        this._sample = this.builder.addSample({ data: data });
        const inst = this.builder.addInstrument('A8');
        const preset = this.builder.addPreset('A8', 0, 0);
        this._instrument = inst.index;
        this.instGlobal = inst.globalZone();
        this.instLocal = inst.addZone().gen(54, sampleModes);
        this.presetGlobal = preset.globalZone();
        this.presetLocal = preset.addZone();
    }

    /** DC sample (looped) — steady output level equals the voice's static gain. */
    static dc(): A8Font {
        return new A8Font(Sf2Builder.constant(2000, 8000), 1);
    }

    /** 882 Hz sine at 44.1 kHz (period 50; default loop 8..2008 spans 40 whole periods), root key 60. */
    static sine(): A8Font {
        return new A8Font(Sf2Builder.sine(2016, 50), 1);
    }

    finish(): ArrayBuffer {
        this.instLocal.sampleId(this._sample);
        this.presetLocal.instrument(this._instrument);
        return this.builder.toArrayBuffer();
    }
}

/**
 * Shared helpers: font → region, modulator evaluation, single-voice rendering.
 * @internal
 */
class A8Helpers {
    /** Destination with no default modulator (ModLfoToPitch, gen 5) used to observe one modulator in isolation. */
    static readonly ProbeDest: number = 5;
    /** Probe amount: 12800 = 100 × 128, so a 7-bit source value v/128 maps to 100·v. */
    static readonly Amount: number = 12800;

    /** Source enumerator (SF2 §8.2 p.39): type bits 10–15, P bit 9, D bit 8, CC bit 7, index bits 0–6. */
    static src(index: number, cc: number, d: number, p: number, type: number): number {
        return type * 1024 + p * 512 + d * 256 + cc * 128 + index;
    }

    static region(buffer: ArrayBuffer, key: number, vel: number): IRegion {
        const out: Array<IRegion> = [];
        const preset = Sf2SoundBank.load(buffer).findPreset(0, 0);
        if (preset !== null) {
            preset.findRegions(key, vel, out);
        }
        return out[0];
    }

    /** Region of a DC font whose instrument zone carries exactly one extra modulator. */
    static single(srcOper: number, destOper: number, amount: number, amtSrcOper: number, transOper: number): IRegion {
        const f = A8Font.dc();
        f.instLocal.mod(srcOper, destOper, amount, amtSrcOper, transOper);
        return A8Helpers.region(f.finish(), 60, 100);
    }

    /** Summed modulator contribution to `dest` for the given channel state and note. */
    static contrib(mods: Array<IModulator>, ch: Channel, key: number, vel: number, dest: number): number {
        const out = new Float64Array(64);
        ModulatorProcessor.evaluate(mods, mods.length, ch, key, vel, out);
        return out[dest];
    }

    /** A channel with CC7 = CC11 = 127 so the default attenuation modulators contribute 0 cB. */
    static loudChannel(): Channel {
        const ch = new Channel(0);
        ch.handleControlChange(7, 127);
        ch.handleControlChange(11, 127);
        return ch;
    }

    /** Renders one voice (key 60, velocity 127) into interleaved [L0, R0, L1, R1, …]. */
    static render(region: IRegion, ch: Channel, frames: number): Float32Array {
        const v = new Voice();
        v.noteOn(0, 60, 127, region, 44100, ch);
        return A8Helpers.renderVoice(v, frames);
    }

    static renderVoice(v: Voice, frames: number): Float32Array {
        const l = new Float32Array(frames);
        const r = new Float32Array(frames);
        const z = new Float32Array(frames);
        for (let o = 0; o < frames; o += 64) {
            v.processBlock(l, r, z, z, z, z, z, z, o, 64);
        }
        const out = new Float32Array(frames * 2);
        for (let i = 0; i < frames; i++) {
            out[i * 2] = l[i];
            out[i * 2 + 1] = r[i];
        }
        return out;
    }

    static maxAbsDiff(a: Float32Array, b: Float32Array): number {
        let m = 0;
        for (let i = 0; i < a.length; i++) {
            m = Math.max(m, Math.abs(a[i] - b[i]));
        }
        return m;
    }

    /** Re-typed SF2 concave curve on the 0..127 table domain: −(400/960)·log10((127−n)/127). */
    static concave(n: number): number {
        if (n <= 0) {
            return 0;
        }
        if (n >= 127) {
            return 1;
        }
        return (-5 / 12) * Math.log10((127 - n) / 127);
    }

    /** Re-typed SF2 convex curve: mirror image of concave, 1 + (400/960)·log10(n/127). */
    static convex(n: number): number {
        if (n <= 0) {
            return 0;
        }
        if (n >= 127) {
            return 1;
        }
        return 1 + (5 / 12) * Math.log10(n / 127);
    }
}

describe('A8 audit — SF2 modulator system (§8.2–§8.4, §9.5)', () => {
    describe('modulator record and source enumeration (§7.8, §8.2)', () => {
        it('REQ-A8-01: sfModList fields reach the region unchanged (signed amount)', () => {
            const r = A8Helpers.single(0x0c82, 5, -1234, 0x0084, 2);
            const m = r.modulators.find((x: IModulator) => x.srcOper === 0x0c82);
            expect(m).toBeDefined();
            expect(m!.destOper).toBe(5);
            expect(m!.amount).toBe(-1234);
            expect(m!.amtSrcOper).toBe(0x0084);
            expect(m!.transOper).toBe(2);
        });

        it('REQ-A8-02: the CC flag selects the MIDI CC palette (index 2 = CC2, not velocity)', () => {
            const r = A8Helpers.single(A8Helpers.src(2, 1, 0, 0, 3), 5, 700, 0, 0);
            const ch = new Channel(0);
            const vals: Array<number> = [0, 40, 63, 64, 100];
            const expected: Array<number> = [0, 0, 0, 700, 700];
            for (let i = 0; i < vals.length; i++) {
                ch.handleControlChange(2, vals[i]);
                expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 5)).toBe(expected[i]);
            }
        });

        it('REQ-A8-03: primary source 0 (no controller) maps to 1 regardless of D/P/type bits', () => {
            const ch = new Channel(0);
            const opers: Array<number> = [0x0000, 0x0100, 0x0200, 0x0300, 0x0d00];
            for (const oper of opers) {
                const r = A8Helpers.single(oper, 5, 777, 0, 0);
                expect(A8Helpers.contrib(r.modulators, ch, 30, 50, 5)).toBe(777);
                expect(A8Helpers.contrib(r.modulators, ch, 90, 110, 5)).toBe(777);
            }
        });

        it('REQ-A8-04: amount source 0 (no controller) multiplies by 1', () => {
            const ch = new Channel(0);
            ch.handleControlChange(2, 100);
            const r0 = A8Helpers.single(A8Helpers.src(2, 1, 0, 0, 3), 5, 333, 0x0000, 0);
            const r1 = A8Helpers.single(A8Helpers.src(2, 1, 0, 0, 3), 5, 333, 0x0100, 0);
            expect(A8Helpers.contrib(r0.modulators, ch, 60, 127, 5)).toBe(333);
            expect(A8Helpers.contrib(r1.modulators, ch, 60, 127, 5)).toBe(333);
        });

        it('REQ-A8-05: general controller 2 is the note-on velocity', () => {
            const r = A8Helpers.single(A8Helpers.src(2, 0, 0, 0, 3), 5, 500, 0, 0);
            const ch = new Channel(0);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 20, 5)).toBe(0);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 63, 5)).toBe(0);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 64, 5)).toBe(500);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 101, 5)).toBe(500);
        });

        it('REQ-A8-06: general controller 3 is the note-on key number', () => {
            const r = A8Helpers.single(A8Helpers.src(3, 0, 0, 0, 3), 5, 500, 0, 0);
            const ch = new Channel(0);
            expect(A8Helpers.contrib(r.modulators, ch, 12, 127, 5)).toBe(0);
            expect(A8Helpers.contrib(r.modulators, ch, 63, 127, 5)).toBe(0);
            expect(A8Helpers.contrib(r.modulators, ch, 64, 127, 5)).toBe(500);
            expect(A8Helpers.contrib(r.modulators, ch, 99, 127, 5)).toBe(500);
        });

        it('REQ-A8-08: general controller 13 is the channel pressure', () => {
            const r = A8Helpers.single(A8Helpers.src(13, 0, 0, 0, 3), 5, 500, 0, 0);
            const ch = new Channel(0);
            const vals: Array<number> = [10, 63, 64, 120];
            const expected: Array<number> = [0, 0, 500, 500];
            for (let i = 0; i < vals.length; i++) {
                ch.applyChannelPressure(vals[i]);
                expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 5)).toBe(expected[i]);
            }
        });

        it('REQ-A8-15: CC 33–63 (LSB range) are accepted as sources (FluidSynth reading)', () => {
            const r = A8Helpers.single(A8Helpers.src(40, 1, 0, 0, 3), 5, 250, 0, 0);
            const ch = new Channel(0);
            ch.handleControlChange(40, 90);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 5)).toBe(250);
            ch.handleControlChange(40, 30);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 5)).toBe(0);
        });
    });

    describe('source curves (§8.2.2–§8.2.4, §9.5.2–§9.5.3)', () => {
        it('REQ-A8-21: concave, positive, unipolar follows −(400/960)·log10((127−v)/127)', () => {
            const r = A8Helpers.single(A8Helpers.src(2, 1, 0, 0, 1), 5, A8Helpers.Amount, 0, 0);
            const ch = new Channel(0);
            const vals: Array<number> = [32, 64, 95];
            const hard: Array<number> = [0.0525334, 0.1268597, 0.2494391];
            for (let i = 0; i < vals.length; i++) {
                ch.handleControlChange(2, vals[i]);
                const got = A8Helpers.contrib(r.modulators, ch, 60, 127, 5) / A8Helpers.Amount;
                expect(got).toBeCloseTo(A8Helpers.concave(vals[i]), 9);
                expect(got).toBeCloseTo(hard[i], 6);
            }
        });

        it('REQ-A8-23: convex, positive, unipolar follows 1 + (400/960)·log10(v/127)', () => {
            const r = A8Helpers.single(A8Helpers.src(2, 1, 0, 0, 2), 5, A8Helpers.Amount, 0, 0);
            const ch = new Channel(0);
            const vals: Array<number> = [32, 64, 95];
            const hard: Array<number> = [0.7505609, 0.8759901, 0.9474666];
            for (let i = 0; i < vals.length; i++) {
                ch.handleControlChange(2, vals[i]);
                const got = A8Helpers.contrib(r.modulators, ch, 60, 127, 5) / A8Helpers.Amount;
                expect(got).toBeCloseTo(A8Helpers.convex(vals[i]), 9);
                expect(got).toBeCloseTo(hard[i], 6);
            }
        });

        it('REQ-A8-26: switch unipolar: min below half range, max from half range; D bit mirrors', () => {
            const pos = A8Helpers.single(A8Helpers.src(2, 1, 0, 0, 3), 5, 1000, 0, 0);
            const neg = A8Helpers.single(A8Helpers.src(2, 1, 1, 0, 3), 5, 1000, 0, 0);
            const ch = new Channel(0);
            const vals: Array<number> = [1, 32, 63, 64, 96, 126];
            for (const v of vals) {
                ch.handleControlChange(2, v);
                expect(A8Helpers.contrib(pos.modulators, ch, 60, 127, 5)).toBe(v >= 64 ? 1000 : 0);
                expect(A8Helpers.contrib(neg.modulators, ch, 60, 127, 5)).toBe(v <= 63 ? 1000 : 0);
            }
        });

        it('REQ-A8-27: switch bipolar: −1 below half range, +1 from half range; D bit mirrors', () => {
            const pos = A8Helpers.single(A8Helpers.src(2, 1, 0, 1, 3), 5, 1000, 0, 0);
            const neg = A8Helpers.single(A8Helpers.src(2, 1, 1, 1, 3), 5, 1000, 0, 0);
            const ch = new Channel(0);
            const vals: Array<number> = [1, 32, 63, 64, 96, 126];
            for (const v of vals) {
                ch.handleControlChange(2, v);
                expect(A8Helpers.contrib(pos.modulators, ch, 60, 127, 5)).toBe(v >= 64 ? 1000 : -1000);
                expect(A8Helpers.contrib(neg.modulators, ch, 60, 127, 5)).toBe(v <= 63 ? 1000 : -1000);
            }
        });
    });

    describe('transform and output (§8.3, §9.5.1)', () => {
        it('REQ-A8-28: transform 0 passes the signed product through', () => {
            const r = A8Helpers.single(A8Helpers.src(2, 1, 0, 1, 3), 5, 640, 0, 0);
            const ch = new Channel(0);
            ch.handleControlChange(2, 30);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 5)).toBe(-640);
            ch.handleControlChange(2, 90);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 5)).toBe(640);
        });

        it('REQ-A8-29: transform 2 outputs the absolute value of the product', () => {
            const r = A8Helpers.single(A8Helpers.src(2, 1, 0, 1, 3), 5, 640, 0, 2);
            const rn = A8Helpers.single(A8Helpers.src(2, 1, 0, 1, 3), 5, -640, 0, 2);
            const ch = new Channel(0);
            const vals: Array<number> = [10, 30, 90, 120];
            for (const v of vals) {
                ch.handleControlChange(2, v);
                expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 5)).toBe(640);
                expect(A8Helpers.contrib(rn.modulators, ch, 60, 127, 5)).toBe(640);
            }
        });

        it('REQ-A8-30: an undefined transform value is treated as linear (SpessaSynth reading)', () => {
            const r = A8Helpers.single(A8Helpers.src(2, 1, 0, 1, 3), 5, 640, 0, 1);
            const ch = new Channel(0);
            ch.handleControlChange(2, 30);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 5)).toBe(-640);
        });

        it('REQ-A8-31: output = amount × map(primary) × map(secondary), secondary uses its own curve', () => {
            // Primary: CC2 switch (1 when CC2 ≥ 64); secondary: CC4 convex positive unipolar.
            const r = A8Helpers.single(
                A8Helpers.src(2, 1, 0, 0, 3),
                5,
                A8Helpers.Amount,
                A8Helpers.src(4, 1, 0, 0, 2),
                0
            );
            const ch = new Channel(0);
            ch.handleControlChange(2, 100);
            const vals: Array<number> = [32, 64, 95];
            const hard: Array<number> = [0.7505609, 0.8759901, 0.9474666];
            for (let i = 0; i < vals.length; i++) {
                ch.handleControlChange(4, vals[i]);
                const got = A8Helpers.contrib(r.modulators, ch, 60, 127, 5) / A8Helpers.Amount;
                expect(got).toBeCloseTo(A8Helpers.convex(vals[i]), 9);
                expect(got).toBeCloseTo(hard[i], 6);
            }
            ch.handleControlChange(2, 10);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 5)).toBe(0);
        });

        it('REQ-A8-32: non-identical modulators on one destination sum', () => {
            const f = A8Font.dc();
            f.instLocal.mod(A8Helpers.src(2, 1, 0, 0, 3), 5, 100, 0, 0);
            f.instLocal.mod(A8Helpers.src(4, 1, 0, 0, 3), 5, 30, 0, 0);
            f.instLocal.mod(0, 5, -7, 0, 0);
            const r = A8Helpers.region(f.finish(), 60, 100);
            const ch = new Channel(0);
            ch.handleControlChange(2, 100);
            ch.handleControlChange(4, 100);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 5)).toBe(123);
            ch.handleControlChange(4, 0);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 5)).toBe(93);
        });

        it('REQ-A8-34: modulators to undefined destinations (14, 61, 99) have no audible effect', () => {
            const base = A8Font.dc();
            const withMods = A8Font.dc();
            withMods.instLocal.mod(0, 14, 5000, 0, 0);
            withMods.instLocal.mod(0, 61, 5000, 0, 0);
            withMods.instLocal.mod(0, 99, 5000, 0, 0);
            const a = A8Helpers.render(A8Helpers.region(base.finish(), 60, 127), A8Helpers.loudChannel(), 2048);
            const b = A8Helpers.render(A8Helpers.region(withMods.finish(), 60, 127), A8Helpers.loudChannel(), 2048);
            expect(A8Helpers.maxAbsDiff(a, b)).toBe(0);
        });
    });

    describe('default modulators (§8.4)', () => {
        it('REQ-A8-35: the ten §8.4.1–§8.4.10 default modulator records are present exactly once', () => {
            const r = A8Helpers.region(A8Font.dc().finish(), 60, 100);
            // [src, dest, amount, amtSrc, trans] re-typed from the spec hex values (pp.41–44).
            const spec: Array<Array<number>> = [
                [0x0502, 48, 960, 0, 0],
                [0x0102, 8, -2400, 0, 0],
                [0x000d, 6, 50, 0, 0],
                [0x0081, 6, 50, 0, 0],
                // §8.4.5 prints 0x0582 but its own field breakdown (CC=1, index=7) encodes 0x0587.
                [0x0587, 48, 960, 0, 0],
                // §8.4.6 prints amount 1000; the engine uses 500 as FluidSynth (fluid_synth.c:454-457) and hardware.
                [0x028a, 17, 500, 0, 0],
                [0x058b, 48, 960, 0, 0],
                [0x00db, 16, 200, 0, 0],
                [0x00dd, 15, 200, 0, 0],
                [0x020e, 52, 12700, 0x0010, 0]
            ];
            expect(r.modulators.length).toBe(10);
            for (const s of spec) {
                const hits = r.modulators.filter(
                    (m: IModulator) =>
                        m.srcOper === s[0] &&
                        m.destOper === s[1] &&
                        m.amount === s[2] &&
                        m.amtSrcOper === s[3] &&
                        m.transOper === s[4]
                );
                expect(hits.length).toBe(1);
            }
        });

        it('REQ-A8-36: velocity → filter cutoff uses the 2.04 record (no velocity-switch amount source)', () => {
            const r = A8Helpers.region(A8Font.dc().finish(), 60, 100);
            const velToFc = r.modulators.filter((m: IModulator) => m.destOper === 8);
            expect(velToFc.length).toBe(1);
            expect(velToFc[0].srcOper).toBe(0x0102);
            expect(velToFc[0].amtSrcOper).toBe(0);
            // At velocity 127 the negative unipolar source is 0 in both the 127- and 128-step mappings.
            const ch = new Channel(0);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 8)).toBe(0);
            // 2.01 used amount source 0x0502 (switch on velocity) which zeroes it for vel ≥ 64; 2.04 does not.
            expect(A8Helpers.contrib(r.modulators, ch, 60, 90, 8)).toBeLessThan(-500);
        });

        it('REQ-A8-39: defaults exist only at instrument level — a preset copy of a default adds to it', () => {
            const f = A8Font.dc();
            f.presetLocal.mod(0x0587, 48, 960, 0, 0);
            const r = A8Helpers.region(f.finish(), 60, 127);
            const ch = A8Helpers.loudChannel();
            ch.handleControlChange(7, 64);
            const one = 960 * A8Helpers.concave(127 - 64);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 48)).toBeCloseTo(2 * one, 6);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 48)).toBeCloseTo(238.099, 3);
        });
    });

    describe('hierarchy and identity (§7.4/§7.8, §9.5.1)', () => {
        it('REQ-A8-40: identity ignores the transform field (FluidSynth reading of §7.4) — replaces default', () => {
            const f = A8Font.dc();
            f.instLocal.mod(0x0587, 48, 960, 0, 2);
            const r = A8Helpers.region(f.finish(), 60, 127);
            const ch = A8Helpers.loudChannel();
            ch.handleControlChange(7, 64);
            expect(r.modulators.filter((m: IModulator) => m.srcOper === 0x0587).length).toBe(1);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 48)).toBeCloseTo(960 * A8Helpers.concave(63), 6);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 48)).toBeCloseTo(119.0495, 4);
        });

        it('REQ-A8-41: a later identical modulator in the same instrument zone wins', () => {
            const f = A8Font.dc();
            f.instLocal.mod(A8Helpers.src(2, 1, 0, 0, 3), 5, 300, 0, 0);
            f.instLocal.mod(A8Helpers.src(2, 1, 0, 0, 3), 5, 100, 0, 0);
            const r = A8Helpers.region(f.finish(), 60, 100);
            const ch = new Channel(0);
            ch.handleControlChange(2, 100);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 5)).toBe(100);
        });

        it('REQ-A8-43: an instrument global-zone modulator identical to a default replaces it', () => {
            const f = A8Font.dc();
            f.instGlobal.mod(0x0587, 48, 480, 0, 0);
            const r = A8Helpers.region(f.finish(), 60, 127);
            const ch = A8Helpers.loudChannel();
            const vals: Array<number> = [32, 64, 95];
            for (const v of vals) {
                ch.handleControlChange(7, v);
                expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 48)).toBeCloseTo(
                    480 * A8Helpers.concave(127 - v),
                    6
                );
            }
            ch.handleControlChange(7, 64);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 48)).toBeCloseTo(59.52475, 4);
        });

        it('REQ-A8-44: a local instrument modulator identical to a global one replaces it', () => {
            const f = A8Font.dc();
            f.instGlobal.mod(0x0587, 48, 480, 0, 0);
            f.instLocal.mod(0x0587, 48, 240, 0, 0);
            f.instGlobal.mod(A8Helpers.src(2, 1, 0, 0, 3), 5, 300, 0, 0);
            f.instLocal.mod(A8Helpers.src(2, 1, 0, 0, 3), 5, 70, 0, 0);
            const r = A8Helpers.region(f.finish(), 60, 127);
            const ch = A8Helpers.loudChannel();
            ch.handleControlChange(7, 64);
            ch.handleControlChange(2, 100);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 48)).toBeCloseTo(240 * A8Helpers.concave(63), 6);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 5)).toBe(70);
        });

        it('REQ-A8-45: a non-identical instrument modulator on a default destination adds to it', () => {
            const f = A8Font.dc();
            f.instLocal.mod(A8Helpers.src(7, 1, 1, 0, 3), 48, 100, 0, 0);
            const r = A8Helpers.region(f.finish(), 60, 127);
            const ch = A8Helpers.loudChannel();
            ch.handleControlChange(7, 30);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 48)).toBeCloseTo(960 * A8Helpers.concave(97) + 100, 6);
            ch.handleControlChange(7, 96);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 48)).toBeCloseTo(960 * A8Helpers.concave(31), 6);
        });

        it('REQ-A8-46: an identical instrument modulator with amount 0 disables a default', () => {
            const f = A8Font.dc();
            f.instLocal.mod(0x028a, 17, 0, 0, 0);
            const r = A8Helpers.region(f.finish(), 60, 127);
            const ch = new Channel(0);
            const vals: Array<number> = [0, 32, 96];
            for (const v of vals) {
                ch.handleControlChange(10, v);
                expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 17)).toBe(0);
            }
        });

        it('REQ-A8-47: a preset modulator identical to an instrument modulator adds to it', () => {
            const f = A8Font.dc();
            f.instLocal.mod(A8Helpers.src(2, 1, 0, 0, 3), 5, 300, 0, 0);
            f.presetLocal.mod(A8Helpers.src(2, 1, 0, 0, 3), 5, 100, 0, 0);
            f.presetGlobal.mod(A8Helpers.src(4, 1, 0, 0, 3), 5, 20, 0, 0);
            const r = A8Helpers.region(f.finish(), 60, 100);
            const ch = new Channel(0);
            ch.handleControlChange(2, 100);
            ch.handleControlChange(4, 100);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 5)).toBe(420);
            ch.handleControlChange(2, 0);
            expect(A8Helpers.contrib(r.modulators, ch, 60, 127, 5)).toBe(20);
        });

        it('REQ-A8-49: a preset-level modulator on an instrument-only generator (54 sampleModes) is ignored', () => {
            const len = 400;
            const looped = new A8Font(Sf2Builder.constant(len, 8000), 1);
            const plain = new A8Font(Sf2Builder.constant(len, 8000), 0);
            plain.presetLocal.mod(0, 54, 1, 0, 0);
            const vLoop = new Voice();
            vLoop.noteOn(0, 60, 127, A8Helpers.region(looped.finish(), 60, 127), 44100, A8Helpers.loudChannel());
            const vPlain = new Voice();
            vPlain.noteOn(0, 60, 127, A8Helpers.region(plain.finish(), 60, 127), 44100, A8Helpers.loudChannel());
            A8Helpers.renderVoice(vLoop, 2048);
            A8Helpers.renderVoice(vPlain, 2048);
            expect(vLoop.isActive).toBe(true);
            expect(vPlain.isActive).toBe(false);
        });
    });

    describe('destinations, clamping and real-time behaviour (§8.1.3, §9.5.1)', () => {
        it('REQ-A8-50: modulator output adds to the instrument + preset generator sum (pan)', () => {
            const modded = A8Font.dc();
            modded.instLocal.gen(17, -200).mod(0, 17, 250, 0, 0);
            modded.presetLocal.gen(17, 50);
            const ref = A8Font.dc();
            ref.instLocal.gen(17, 100);
            const unmod = A8Font.dc();
            unmod.instLocal.gen(17, -200);
            unmod.presetLocal.gen(17, 50);
            const a = A8Helpers.render(A8Helpers.region(modded.finish(), 60, 127), A8Helpers.loudChannel(), 2048);
            const b = A8Helpers.render(A8Helpers.region(ref.finish(), 60, 127), A8Helpers.loudChannel(), 2048);
            const c = A8Helpers.render(A8Helpers.region(unmod.finish(), 60, 127), A8Helpers.loudChannel(), 2048);
            expect(A8Helpers.maxAbsDiff(a, b)).toBe(0);
            expect(A8Helpers.maxAbsDiff(a, c)).toBeGreaterThan(0.01);
        });

        it('REQ-A8-51: modulators reach filter cutoff, filter Q and the effect sends', () => {
            const fcMod = A8Font.sine();
            fcMod.instLocal.gen(8, 6000).gen(9, 100).mod(0, 8, 1500, 0, 0).mod(0, 9, 150, 0, 0);
            const fcRef = A8Font.sine();
            fcRef.instLocal.gen(8, 7500).gen(9, 250);
            const fcBase = A8Font.sine();
            fcBase.instLocal.gen(8, 6000).gen(9, 100);
            const a = A8Helpers.render(A8Helpers.region(fcMod.finish(), 60, 127), A8Helpers.loudChannel(), 2048);
            const b = A8Helpers.render(A8Helpers.region(fcRef.finish(), 60, 127), A8Helpers.loudChannel(), 2048);
            const c = A8Helpers.render(A8Helpers.region(fcBase.finish(), 60, 127), A8Helpers.loudChannel(), 2048);
            expect(A8Helpers.maxAbsDiff(a, b)).toBeLessThan(1e-6);
            expect(A8Helpers.maxAbsDiff(a, c)).toBeGreaterThan(0.01);

            const sends = A8Font.dc();
            sends.instLocal.mod(0, 16, 300, 0, 0).mod(0, 15, 450, 0, 0);
            const ch = A8Helpers.loudChannel();
            ch.handleControlChange(91, 0);
            ch.handleControlChange(93, 0);
            const v = new Voice();
            v.noteOn(0, 60, 127, A8Helpers.region(sends.finish(), 60, 127), 44100, ch);
            expect(v.reverbSend).toBeCloseTo(0.3, 9);
            expect(v.chorusSend).toBeCloseTo(0.45, 9);
        });

        it('REQ-A8-53: a CC change during a note updates the modulated value on the next block', () => {
            const ch = A8Helpers.loudChannel();
            const v = new Voice();
            v.noteOn(0, 60, 127, A8Helpers.region(A8Font.dc().finish(), 60, 127), 44100, ch);
            const before = A8Helpers.renderVoice(v, 2048);
            ch.handleControlChange(7, 64);
            const after = A8Helpers.renderVoice(v, 2048);
            const ratio = after[2000 * 2] / before[2000 * 2];
            // CC7 = 64 → 960 × concave(127 − 64) cB.
            expect(ratio).toBeCloseTo(Math.pow(10, (-960 * A8Helpers.concave(63)) / 200), 3);
            expect(ratio).toBeCloseTo(0.253953, 3);
        });

        it('REQ-A8-54: pan sum is clamped to ±500 after modulation', () => {
            const modded = A8Font.dc();
            modded.instLocal.gen(17, 300).mod(0, 17, 2000, 0, 0);
            const ref = A8Font.dc();
            ref.instLocal.gen(17, 500);
            const a = A8Helpers.render(A8Helpers.region(modded.finish(), 60, 127), A8Helpers.loudChannel(), 1024);
            const b = A8Helpers.render(A8Helpers.region(ref.finish(), 60, 127), A8Helpers.loudChannel(), 1024);
            expect(A8Helpers.maxAbsDiff(a, b)).toBe(0);
        });

        it('REQ-A8-55: effect-send sums are clamped to 0..1000 (0..100 %)', () => {
            const hi = A8Font.dc();
            hi.instLocal.mod(0, 16, 3000, 0, 0).mod(0, 15, -3000, 0, 0);
            const ch = A8Helpers.loudChannel();
            ch.handleControlChange(91, 0);
            const v = new Voice();
            v.noteOn(0, 60, 127, A8Helpers.region(hi.finish(), 60, 127), 44100, ch);
            expect(v.reverbSend).toBe(1);
            expect(v.chorusSend).toBe(0);
        });

        it('REQ-A8-56: negative modulated attenuation is clamped at 0 cB (no gain above unity)', () => {
            const modded = A8Font.dc();
            modded.instLocal.mod(0, 48, -500, 0, 0);
            const a = A8Helpers.render(A8Helpers.region(modded.finish(), 60, 127), A8Helpers.loudChannel(), 1024);
            const b = A8Helpers.render(A8Helpers.region(A8Font.dc().finish(), 60, 127), A8Helpers.loudChannel(), 1024);
            expect(A8Helpers.maxAbsDiff(a, b)).toBe(0);
        });

        it('REQ-A8-57: filter Q sum is clamped to 960 cB after modulation', () => {
            const modded = A8Font.sine();
            modded.instLocal.gen(8, 7000).gen(9, 900).mod(0, 9, 500, 0, 0);
            const ref = A8Font.sine();
            ref.instLocal.gen(8, 7000).gen(9, 960);
            const a = A8Helpers.render(A8Helpers.region(modded.finish(), 60, 127), A8Helpers.loudChannel(), 2048);
            const b = A8Helpers.render(A8Helpers.region(ref.finish(), 60, 127), A8Helpers.loudChannel(), 2048);
            expect(A8Helpers.maxAbsDiff(a, b)).toBe(0);
        });

        it('REQ-A8-60: the velocity source sees the gen 47 (velocity) override', () => {
            const forced = A8Font.dc();
            forced.instLocal.gen(47, 100).mod(A8Helpers.src(2, 0, 0, 0, 3), 16, 400, 0, 0);
            const plain = A8Font.dc();
            plain.instLocal.mod(A8Helpers.src(2, 0, 0, 0, 3), 16, 400, 0, 0);
            const ch = A8Helpers.loudChannel();
            ch.handleControlChange(91, 0);
            const vForced = new Voice();
            vForced.noteOn(0, 60, 30, A8Helpers.region(forced.finish(), 60, 30), 44100, ch);
            const vPlain = new Voice();
            vPlain.noteOn(0, 60, 30, A8Helpers.region(plain.finish(), 60, 30), 44100, ch);
            expect(vForced.reverbSend).toBeCloseTo(0.4, 9);
            expect(vPlain.reverbSend).toBe(0);
        });
    });
});
