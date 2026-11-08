import type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import { SynthHelper } from '@coderline/alphasynth/core/core/SynthHelper';
import { Sf2SoundBank } from '@coderline/alphasynth/core/soundfont/Sf2SoundBank';
import { Channel } from '@coderline/alphasynth/core/synthesis/Channel';
import { ModulatorProcessor } from '@coderline/alphasynth/core/synthesis/ModulatorProcessor';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { Voice } from '@coderline/alphasynth/core/synthesis/Voice';
import { type AuditNoteOptions, AuditRender } from 'test/test-helpers/AuditRender';
import { Sf2Builder, type Sf2ZoneBuilder } from 'test/test-helpers/Sf2Builder';
import { describe, expect, it } from 'vitest';

/**
 * One preset → one instrument → one looped sample, all four zone layers exposed.
 * @internal
 */
class GapFont {
    readonly builder = new Sf2Builder();
    readonly instGlobal: Sf2ZoneBuilder;
    readonly instLocal: Sf2ZoneBuilder;
    readonly presetGlobal: Sf2ZoneBuilder;
    readonly presetLocal: Sf2ZoneBuilder;
    private readonly _sample: number;
    private readonly _instrument: number;

    constructor(data: Int16Array) {
        this._sample = this.builder.addSample({ data });
        const inst = this.builder.addInstrument('A8');
        const preset = this.builder.addPreset('A8', 0, 0);
        this._instrument = inst.index;
        this.instGlobal = inst.globalZone();
        this.instLocal = inst.addZone().gen(54, 1);
        this.presetGlobal = preset.globalZone();
        this.presetLocal = preset.addZone();
    }

    static dc(): GapFont {
        return new GapFont(Sf2Builder.constant(2000, 8000));
    }

    static sine(): GapFont {
        return new GapFont(Sf2Builder.sine(2016, 50));
    }

    buffer(): ArrayBuffer {
        this.instLocal.sampleId(this._sample);
        this.presetLocal.instrument(this._instrument);
        return this.builder.toArrayBuffer();
    }

    region(key = 60, vel = 127): IRegion {
        const out: Array<IRegion> = [];
        Sf2SoundBank.load(this.buffer()).findPreset(0, 0)?.findRegions(key, vel, out);
        return out[0];
    }
}

/**
 * Region, channel and render helpers for the modulator tests.
 * @internal
 */
class Gap {
    static readonly Amount = 12800; // 100 × 128: a source value v/128 maps to 100·v

    static src(index: number, cc: number, d: number, p: number, type: number): number {
        return type * 1024 + p * 512 + d * 256 + cc * 128 + index;
    }

    static single(srcOper: number, destOper: number, amount: number, amtSrcOper = 0, transOper = 0): IRegion {
        const f = GapFont.dc();
        f.instLocal.mod(srcOper, destOper, amount, amtSrcOper, transOper);
        return f.region();
    }

    static contrib(mods: Array<IModulator>, ch: Channel, key: number, vel: number, dest: number): number {
        const out = new Float64Array(64);
        ModulatorProcessor.evaluate(mods, mods.length, ch, key, vel, out);
        return out[dest];
    }

    static loud(): Channel {
        const ch = new Channel(0);
        ch.handleControlChange(7, 127);
        ch.handleControlChange(11, 127);
        return ch;
    }

    /** Interleaved stereo render of one voice. */
    static render(region: IRegion, ch: Channel, frames: number, key = 60, vel = 127): Float32Array {
        const v = new Voice();
        v.noteOn(0, key, vel, region, 44100, ch);
        const l = new Float32Array(frames);
        const r = new Float32Array(frames);
        const z = new Float32Array(frames);
        for (let o = 0; o < frames; o += 64) {
            v.processBlock(l, r, z, z, z, z, z, z, o, Math.min(64, frames - o) | 0);
        }
        const out = new Float32Array(frames * 2);
        for (let i = 0; i < frames; i++) {
            out[i * 2] = l[i];
            out[i * 2 + 1] = r[i];
        }
        return out;
    }

    /** Full-engine render of key 60 after setting RPN 0 = `sens` semitones and pitch bend `bend` (dry: CC91 = 0). */
    static renderSynth(font: GapFont, bend: number, sens: number, frames: number): Float32Array {
        const synth = new Synthesizer(44100);
        synth.loadSoundBank(font.buffer());
        synth.controlChange(0, 91, 0);
        synth.controlChange(0, 101, 0);
        synth.controlChange(0, 100, 0);
        synth.controlChange(0, 6, sens);
        synth.pitchBend(0, bend);
        synth.noteOn(0, 60, 127);
        const out = new Float32Array(frames * 2);
        synth.synthesize(out);
        return out;
    }

    /** Full-engine render of key 60 with one CC set before note-on (dry: CC91 = 0). */
    static renderSynthCc(font: GapFont, cc: number, value: number, frames: number): Float32Array {
        const synth = new Synthesizer(44100);
        synth.loadSoundBank(font.buffer());
        synth.controlChange(0, 91, 0);
        synth.controlChange(0, cc, value);
        synth.noteOn(0, 60, 127);
        const out = new Float32Array(frames * 2);
        synth.synthesize(out);
        return out;
    }

    static maxAbsDiff(a: Float32Array, b: Float32Array): number {
        let m = 0;
        for (let i = 0; i < a.length; i++) {
            m = Math.max(m, Math.abs(a[i] - b[i]));
        }
        return m;
    }

    /** Frequency (Hz) of the left channel from interpolated rising zero crossings after `skip` frames. */
    static frequency(stereo: Float32Array, skip: number): number {
        let first = -1;
        let last = -1;
        let n = 0;
        const frames = stereo.length / 2;
        for (let i = skip + 1; i < frames; i++) {
            const a = stereo[(i - 1) * 2];
            const b = stereo[i * 2];
            if (a < 0 && b >= 0) {
                const t = i - 1 + a / (a - b);
                if (first < 0) {
                    first = t;
                }
                last = t;
                n++;
            }
        }
        return ((n - 1) / (last - first)) * 44100;
    }

    static cents(f: number, ref: number): number {
        return 1200 * Math.log2(f / ref);
    }

    /** −(400/960)·log10((127−n)/127) — SF2 concave curve on the 0..127 table domain (FluidSynth fluid_concave.cpp). */
    static concave(n: number): number {
        return n <= 0 ? 0 : n >= 127 ? 1 : (-5 / 12) * Math.log10((127 - n) / 127);
    }

    static convex(n: number): number {
        return n <= 0 ? 0 : n >= 127 ? 1 : 1 + (5 / 12) * Math.log10(n / 127);
    }
}

/**
 * Level measurement for the render-level tests.
 * @internal
 */
class RenderSpec {
    /** RMS of `x[centre ± half)` in dB. */
    static levelDb(x: Float32Array, centre: number, half: number): number {
        return AuditRender.db(AuditRender.rms(x, centre - half, centre + half));
    }
}

describe('SF2 modulator system (SF2 §8.2, §8.4, §9.5)', () => {
    it('[SPEC-800] negative-direction concave/convex sources index the curve at 127 − v for every v', () => {
        // FluidSynth fluid_mod.c:309/364: inv = (127 − v)/128, concave(128·inv) = concave[127 − v] exactly.
        const concaveNeg = Gap.single(Gap.src(2, 1, 1, 0, 1), 5, Gap.Amount);
        const convexNeg = Gap.single(Gap.src(2, 1, 1, 0, 2), 5, Gap.Amount);
        const ch = new Channel(0);
        const hardConcave = new Map<number, number>([
            [27, 0.2801833],
            [42, 0.200231],
            [100, 0.0432516]
        ]);
        for (const v of [27, 42, 100]) {
            ch.handleControlChange(2, v);
            const got = Gap.contrib(concaveNeg.modulators, ch, 60, 127, 5) / Gap.Amount;
            expect(got).toBeCloseTo(Gap.concave(127 - v), 9);
            expect(got).toBeCloseTo(hardConcave.get(v) ?? 0, 6);
            expect(Gap.contrib(convexNeg.modulators, ch, 60, 127, 5) / Gap.Amount).toBeCloseTo(Gap.convex(127 - v), 9);
        }
    });

    it('[SPEC-800] GM-default CC7 = 100 and velocity 100 each attenuate by 960·concave(27) = 41.5215 cB', () => {
        const r = GapFont.dc().region();
        const ch = Gap.loud();
        ch.handleControlChange(7, 100);
        expect(Gap.contrib(r.modulators, ch, 60, 127, 48)).toBeCloseTo(41.521488, 5);
        ch.handleControlChange(7, 127);
        expect(Gap.contrib(r.modulators, ch, 60, 100, 48)).toBeCloseTo(41.521488, 5);
        ch.handleControlChange(7, 100);
        expect(Gap.contrib(r.modulators, ch, 60, 100, 48)).toBeCloseTo(2 * 960 * Gap.concave(27), 5);
    });

    it('[SPEC-801] 7-bit sources map to v/128 (SF2 §9.5.3 Table 2) for linear unipolar/bipolar', () => {
        const pos = Gap.single(Gap.src(2, 1, 0, 0, 0), 5, Gap.Amount);
        const neg = Gap.single(Gap.src(2, 1, 1, 0, 0), 5, Gap.Amount);
        const bi = Gap.single(Gap.src(2, 1, 0, 1, 0), 5, Gap.Amount);
        const ch = new Channel(0);
        for (const v of [32, 64, 96]) {
            ch.handleControlChange(2, v);
            expect(Gap.contrib(pos.modulators, ch, 60, 127, 5)).toBeCloseTo((Gap.Amount * v) / 128, 6);
            expect(Gap.contrib(neg.modulators, ch, 60, 127, 5)).toBeCloseTo((Gap.Amount * (127 - v)) / 128, 6);
            expect(Gap.contrib(bi.modulators, ch, 60, 127, 5)).toBeCloseTo(Gap.Amount * ((2 * v) / 128 - 1), 6);
        }
        ch.handleControlChange(2, 32);
        expect(Gap.contrib(pos.modulators, ch, 60, 127, 5)).toBeCloseTo(3200, 6);
        expect(Gap.contrib(bi.modulators, ch, 60, 127, 5)).toBeCloseTo(-6400, 6);
    });

    it('[SPEC-801] bipolar concave/convex follow FluidSynth sign(x)·curve(128·|x|), x = 2v/128 − 1', () => {
        const cv = Gap.single(Gap.src(2, 1, 0, 1, 1), 5, Gap.Amount);
        const cx = Gap.single(Gap.src(2, 1, 0, 1, 2), 5, Gap.Amount);
        const ch = new Channel(0);
        const hard = new Map<number, number>([
            [32, -0.1268597],
            [96, 0.1268597],
            [100, 0.1514338]
        ]);
        for (const v of [32, 96, 100]) {
            ch.handleControlChange(2, v);
            const expCv = v >= 64 ? Gap.concave(2 * v - 128) : -Gap.concave(128 - 2 * v);
            const expCx = v >= 64 ? Gap.convex(2 * v - 128) : -Gap.convex(128 - 2 * v);
            expect(Gap.contrib(cv.modulators, ch, 60, 127, 5) / Gap.Amount).toBeCloseTo(expCv, 9);
            expect(Gap.contrib(cv.modulators, ch, 60, 127, 5) / Gap.Amount).toBeCloseTo(hard.get(v) ?? 0, 6);
            expect(Gap.contrib(cx.modulators, ch, 60, 127, 5) / Gap.Amount).toBeCloseTo(expCx, 9);
        }
    });

    it('[SPEC-801] default modulators: CC10 = 64 is centre pan; velocity→filter and pressure use /128', () => {
        const r = GapFont.dc().region();
        const ch = Gap.loud();
        expect(Gap.contrib(r.modulators, ch, 60, 127, 17)).toBeCloseTo(0, 9); // §8.4.6, Table 2
        const stereo = Gap.render(r, ch, 2048);
        expect(stereo[4000]).toBeCloseTo(stereo[4001], 6);
        // §8.4.2: −2400 × (127 − v)/128
        expect(Gap.contrib(r.modulators, ch, 60, 32, 8)).toBeCloseTo(-1781.25, 6);
        expect(Gap.contrib(r.modulators, ch, 60, 64, 8)).toBeCloseTo(-1181.25, 6);
        expect(Gap.contrib(r.modulators, ch, 60, 96, 8)).toBeCloseTo(-581.25, 6);
        // §8.4.3: 50 × p/128
        ch.applyChannelPressure(64);
        expect(Gap.contrib(r.modulators, ch, 60, 127, 6)).toBeCloseTo(25, 9);
    });

    it('[SPEC-802] modulators with reserved/illegal source enumerations are ignored entirely', () => {
        const ch = new Channel(0);
        // §8.2.1 p.39: reserved general-controller indices.
        for (const idx of [1, 4, 5, 11, 126]) {
            expect(Gap.contrib(Gap.single(Gap.src(idx, 0, 1, 0, 0), 5, 300).modulators, ch, 60, 127, 5)).toBe(0);
        }
        // §8.2.1 p.40: illegal CC indices.
        for (const cc of [0, 6, 32, 38, 98, 101, 120, 127]) {
            expect(Gap.contrib(Gap.single(Gap.src(cc, 1, 1, 0, 0), 5, 300).modulators, ch, 60, 127, 5)).toBe(0);
        }
        // §8.2.4 p.40: undefined source types (4 and 32).
        ch.handleControlChange(2, 127);
        expect(Gap.contrib(Gap.single(Gap.src(2, 1, 0, 0, 4), 5, 300).modulators, ch, 60, 127, 5)).toBe(0);
        expect(Gap.contrib(Gap.single(Gap.src(2, 1, 0, 0, 32), 5, 300).modulators, ch, 60, 127, 5)).toBe(0);
        // §7.8 p.26: 'link' (index 127) as amount source, or as an unlinked primary source.
        expect(Gap.contrib(Gap.single(Gap.src(2, 1, 0, 0, 3), 5, 300, 0x017f).modulators, ch, 60, 127, 5)).toBe(0);
        expect(Gap.contrib(Gap.single(0x017f, 5, 300).modulators, ch, 60, 127, 5)).toBe(0);
    });

    it('[SPEC-803] a local preset modulator identical to a global preset modulator replaces it', () => {
        const f = GapFont.dc();
        f.presetGlobal.mod(Gap.src(2, 1, 0, 0, 3), 5, 300);
        f.presetLocal.mod(Gap.src(2, 1, 0, 0, 3), 5, 100);
        const ch = new Channel(0);
        ch.handleControlChange(2, 100);
        expect(Gap.contrib(f.region().modulators, ch, 60, 127, 5)).toBe(100);
    });

    it('[SPEC-803] of two identical modulators in one preset zone only the later one applies', () => {
        const f = GapFont.dc();
        f.presetLocal.mod(Gap.src(2, 1, 0, 0, 3), 5, 300);
        f.presetLocal.mod(Gap.src(2, 1, 0, 0, 3), 5, 100);
        const ch = new Channel(0);
        ch.handleControlChange(2, 100);
        expect(Gap.contrib(f.region().modulators, ch, 60, 127, 5)).toBe(100);
    });

    it('[SPEC-804] modulators targeting volume-envelope generators take effect (attack, sustain)', () => {
        const attMod = GapFont.dc();
        attMod.instLocal.gen(34, -12000).mod(0, 34, 7200);
        const attRef = GapFont.dc();
        attRef.instLocal.gen(34, -4800);
        expect(
            Gap.maxAbsDiff(Gap.render(attMod.region(), Gap.loud(), 4096), Gap.render(attRef.region(), Gap.loud(), 4096))
        ).toBeLessThan(1e-6);

        const susMod = GapFont.dc();
        susMod.instLocal.mod(0, 37, 480);
        const susRef = GapFont.dc();
        susRef.instLocal.gen(37, 480);
        expect(
            Gap.maxAbsDiff(Gap.render(susMod.region(), Gap.loud(), 4096), Gap.render(susRef.region(), Gap.loud(), 4096))
        ).toBeLessThan(1e-6);
    });

    it('[SPEC-805] pitch-wheel-sourced modulators apply to non-pitch destinations', () => {
        const r = Gap.single(0x020e, 8, 1000);
        const ch = new Channel(0);
        const bends = [4096, 8192, 12288];
        const exp = [-500, 0, 500]; // 1000 × (2·b/16384 − 1); velocity 127 → default vel→Fc = 0
        for (let i = 0; i < bends.length; i++) {
            ch.setPitchBend(bends[i]);
            expect(Gap.contrib(r.modulators, ch, 60, 127, 8)).toBeCloseTo(exp[i], 6);
        }
    });

    it('[SPEC-805] pitch wheel sensitivity (source 16) maps RPN 0 semitones s to s/128', () => {
        const r = Gap.single(0, 5, 1280, 0x0010);
        const ch = new Channel(0);
        for (const sens of [2, 7, 12]) {
            ch.handleControlChange(101, 0);
            ch.handleControlChange(100, 0);
            ch.handleControlChange(6, sens);
            expect(Gap.contrib(r.modulators, ch, 60, 127, 5)).toBeCloseTo(10 * sens, 6);
        }
    });

    it('[SPEC-805] default pitch-wheel modulator evaluates to 12700 × bend × sens/128 cents on fineTune', () => {
        const r = GapFont.dc().region();
        // [bend, RPN 0 semitones, expected cents]; spec maps 16383 → 8191/8192 (198.4133), FluidSynth keeps
        // 16383/16384 (198.4254, fluid_mod.c:383) — the tolerance admits both.
        const cases = [
            [16383, 2, 198.42],
            [12288, 2, 99.21875],
            [4096, 12, -595.3125]
        ];
        for (const c of cases) {
            const ch = new Channel(0);
            ch.handleControlChange(101, 0);
            ch.handleControlChange(100, 0);
            ch.handleControlChange(6, c[1]);
            ch.setPitchBend(c[0]);
            expect(Math.abs(Gap.contrib(r.modulators, ch, 60, 127, 52) - c[2])).toBeLessThan(0.02);
        }
    });

    it('[SPEC-805] an instrument modulator identical to the default pitch-wheel modulator with amount 0 disables bend', () => {
        const ref = Gap.frequency(Gap.renderSynth(GapFont.sine(), 8192, 2, 44100), 2048);
        const off = GapFont.sine();
        off.instLocal.mod(0x020e, 52, 0, 0x0010);
        const f = Gap.frequency(Gap.renderSynth(off, 16383, 2, 44100), 2048);
        expect(Math.abs(Gap.cents(f, ref))).toBeLessThan(0.1);
        // Control: without the override the same bend moves the pitch by ≈ +2 semitones.
        const bent = Gap.frequency(Gap.renderSynth(GapFont.sine(), 16383, 2, 44100), 2048);
        expect(Gap.cents(bent, ref)).toBeGreaterThan(190);
    });

    it('[SPEC-806] the key-number source sees the gen 46 (keynum) override', () => {
        const f = GapFont.dc();
        f.instLocal.gen(46, 100).mod(Gap.src(3, 0, 0, 0, 3), 16, 400);
        const ch = Gap.loud();
        ch.handleControlChange(91, 0);
        const v = new Voice();
        v.noteOn(0, 30, 127, f.region(30, 127), 44100, ch);
        expect(v.reverbSend).toBeCloseTo(0.4, 9); // forced key 100 ≥ 64 switches the source on
    });

    it('[SPEC-807] linked modulators (destination bit 15) feed the linked modulator source', () => {
        // §9.5.4 p.58: mod0.dest = 0x8000 | 1 routes mod0's output into mod1, whose source is 'link' (127).
        const f = GapFont.dc();
        f.instLocal.mod(Gap.src(2, 1, 0, 0, 3), 0x8001, 1000);
        f.instLocal.mod(0x007f, 5, 1000);
        const r = f.region();
        const ch = new Channel(0);
        ch.handleControlChange(2, 0);
        const off = Gap.contrib(r.modulators, ch, 60, 127, 5);
        ch.handleControlChange(2, 127);
        const on = Gap.contrib(r.modulators, ch, 60, 127, 5);
        expect(on).not.toBe(off);
    });

    it('[SPEC-808] modulated vibrato-LFO pitch depth is clamped to ±12000 cents (FluidSynth fluid_voice.c:881)', () => {
        const modded = GapFont.sine();
        modded.instLocal.gen(6, 12000).gen(24, 2000).mod(0, 6, 6000);
        const ref = GapFont.sine();
        ref.instLocal.gen(6, 12000).gen(24, 2000);
        expect(
            Gap.maxAbsDiff(Gap.render(modded.region(), Gap.loud(), 4096), Gap.render(ref.region(), Gap.loud(), 4096))
        ).toBe(0);
    });
    it('[SPEC-810] fractional cents from modulators/bend reach the oscillator (no flooring to whole cents)', () => {
        // 2^(c/1200), re-typed
        expect(SynthHelper.centsToMultiplier(0.5)).toBeCloseTo(1.000288853, 8);
        expect(SynthHelper.centsToMultiplier(99.7)).toBeCloseTo(1.0592795193, 8);
        expect(SynthHelper.centsToMultiplier(-0.5)).toBeCloseTo(0.9997112304, 8);
        // Render: a CC1 → fineTune modulator with a fractional output must shift pitch by exactly that amount.
        const ref = Gap.frequency(Gap.renderSynth(GapFont.sine(), 8192, 2, 44100), 2048);
        const r = Gap.single(Gap.src(1, 1, 0, 0, 0), 52, 99);
        const ch = new Channel(0);
        ch.handleControlChange(1, 64);
        const want = Gap.contrib(r.modulators, ch, 60, 127, 52); // ≈ 49.5–49.9 cents depending on SPEC-801
        const g = GapFont.sine();
        // Default modulator #4 (CC1 → vibrato depth) is switched off: its LFO would add measurement noise.
        g.instLocal.mod(Gap.src(1, 1, 0, 0, 0), 6, 0);
        g.instLocal.mod(Gap.src(1, 1, 0, 0, 0), 52, 99);
        const got = Gap.cents(Gap.frequency(Gap.renderSynthCc(g, 1, 64, 44100), 2048), ref);
        expect(Math.abs(got - want)).toBeLessThan(0.05);
    });

    it('[SPEC-1400] CC10 default pan modulator spans the full pan range over CC 0..127 (README test #22B/D: CC10 values 0..127 equal internal pan -50%..+50%)', () => {
        // Equal-power pan of an internal pan p in [-0.5, 0.5]: R/L = tan((p + 0.5) * 90 deg).
        // CC10 value v maps to p = 0.5 * (v / 64 - 1): v = 32, 48, 96 -> p = -25 %, -12.5 %, +25 %.
        const bank = AuditRender.buildBank({ sampleRate: 44100 });
        const cases: Array<Array<number>> = [
            [32, Math.tan((22.5 * Math.PI) / 180)],
            [48, Math.tan((33.75 * Math.PI) / 180)],
            [96, Math.tan((67.5 * Math.PI) / 180)]
        ];
        for (const c of cases) {
            const r = AuditRender.renderNote(bank, { key: 69, holdSeconds: 0.5, releaseSeconds: 0.1, ccs: [10, c[0]] });
            const ratio = AuditRender.rms(r.right, 4000, 20000) / AuditRender.rms(r.left, 4000, 20000);
            expect(ratio / c[1]).toBeGreaterThan(0.94);
            expect(ratio / c[1]).toBeLessThan(1.06);
        }
    });

    it('[SPEC-1402] a positive modLfoToVolume excursion raises the volume by the full depth when attenuation headroom exists (README test #5B)', () => {
        // gen 13 = 60 cB (6 dB), gen 22 = -1248 (4 Hz), gen 48 = 400 cB (instrument attenuation 16 dB x 0.4 = 6.4 dB > depth).
        // SF2 2.04 §8.1.3 gen 13: a positive number means a positive LFO excursion increases volume. The LFO
        // starts at 0 and peaks at +1 after a quarter period (62.5 ms), troughs at -1 after 187.5 ms.
        const refBank = AuditRender.buildBank({ sampleRate: 44100, gens: [22, -1248, 48, 400] });
        const lfoBank = AuditRender.buildBank({ sampleRate: 44100, gens: [13, 60, 22, -1248, 48, 400] });
        const opt: AuditNoteOptions = { key: 69, holdSeconds: 0.5, releaseSeconds: 0.05 };
        const ref = AuditRender.renderNote(refBank, opt);
        const lfo = AuditRender.renderNote(lfoBank, opt);
        const peak = Math.round(0.0625 * 44100);
        const trough = Math.round(0.1875 * 44100);
        const up = RenderSpec.levelDb(lfo.left, peak, 220) - RenderSpec.levelDb(ref.left, peak, 220);
        const down = RenderSpec.levelDb(lfo.left, trough, 220) - RenderSpec.levelDb(ref.left, trough, 220);
        expect(up).toBeGreaterThan(5);
        expect(up).toBeLessThan(7);
        expect(down).toBeLessThan(-5);
        expect(down).toBeGreaterThan(-7);
    });
});

describe('Modulator system details', () => {
    it('SynthHelper.centsToMultiplier is 2^(c/1200) for fractional, negative and multi-octave cents', () => {
        const cases = [
            [0.5, 1.000288853],
            [99.7, 1.0592795193],
            [-0.5, 0.9997112304],
            [600.25, 1.4144177976],
            [-600.25, 0.7070046783],
            [2400.75, 4.0017332434],
            [-1199.5, 0.5001444266]
        ];
        for (const c of cases) {
            expect(SynthHelper.centsToMultiplier(c[0])).toBeCloseTo(c[1], 6);
            expect(SynthHelper.centsToMultiplier(c[0])).toBeCloseTo(Math.pow(2, c[0] / 1200), 12);
        }
        for (const whole of [-3001, -1, 0, 1, 700, 1199, 1200, 4321]) {
            expect(SynthHelper.centsToMultiplier(whole)).toBeCloseTo(Math.pow(2, whole / 1200), 12);
        }
    });

    it('source validation accepts CC LSBs 33..63 and rejects illegal CCs, reserved enumerations and unknown curve types', () => {
        for (const cc of [1, 7, 33, 63, 64, 91, 119]) {
            expect(ModulatorProcessor.isValidSource(Gap.src(cc, 1, 0, 0, 0), false)).toBe(true);
        }
        for (const cc of [0, 6, 32, 38, 98, 99, 100, 101, 120, 127]) {
            expect(ModulatorProcessor.isValidSource(Gap.src(cc, 1, 0, 0, 0), false)).toBe(false);
        }
        for (const gc of [0, 2, 3, 10, 13, 14, 16]) {
            expect(ModulatorProcessor.isValidSource(Gap.src(gc, 0, 0, 0, 0), false)).toBe(true);
        }
        for (const gc of [1, 4, 5, 11, 15, 126]) {
            expect(ModulatorProcessor.isValidSource(Gap.src(gc, 0, 0, 0, 0), false)).toBe(false);
        }
        expect(ModulatorProcessor.isValidSource(0x7f, false)).toBe(false);
        expect(ModulatorProcessor.isValidSource(0x7f, true)).toBe(true);
        expect(ModulatorProcessor.isValidSource(Gap.src(2, 0, 0, 0, 4), false)).toBe(false);
        expect(ModulatorProcessor.isValidSource(Gap.src(2, 0, 0, 0, 3), false)).toBe(true);
    });

    it('a chain is evaluated feeder first regardless of its order in the zone: 128 × (64/128) → source 64/128 → ×1000 = 500', () => {
        const f = GapFont.dc();
        f.instLocal.mod(0x007f, 5, 1000); // receiver listed before its feeder
        f.instLocal.mod(Gap.src(2, 1, 0, 0, 0), 0x8000, 128);
        const ch = new Channel(0);
        ch.handleControlChange(2, 64);
        expect(Gap.contrib(f.region().modulators, ch, 60, 127, 5)).toBeCloseTo(500, 6);
        ch.handleControlChange(2, 32);
        expect(Gap.contrib(f.region().modulators, ch, 60, 127, 5)).toBeCloseTo(250, 6);
        ch.handleControlChange(2, 96);
        expect(Gap.contrib(f.region().modulators, ch, 60, 127, 5)).toBeCloseTo(750, 6);
    });

    it('chains with a cycle, an out-of-range target, a non-receiver target or no feeder contribute nothing', () => {
        const cases = [
            // cycle: both receivers feed each other
            [
                [0x007f, 0x8001, 1000],
                [0x007f, 0x8000, 1000]
            ],
            // target index beyond the zone's modulator list
            [
                [Gap.src(2, 1, 0, 0, 0), 0x8005, 1000],
                [0x007f, 5, 1000]
            ],
            // target does not take the link as its source
            [
                [Gap.src(2, 1, 0, 0, 0), 0x8001, 1000],
                [Gap.src(2, 1, 0, 0, 0), 6, 1000]
            ],
            // receiver nobody feeds
            [[0x007f, 5, 1000]]
        ];
        for (const c of cases) {
            const f = GapFont.dc();
            for (const m of c) {
                f.instLocal.mod(m[0], m[1], m[2]);
            }
            const ch = new Channel(0);
            ch.handleControlChange(2, 100);
            const region = f.region();
            expect(Gap.contrib(region.modulators, ch, 60, 127, 5)).toBe(0);
        }
    });

    it('a modulator with a link destination does not touch generators even when fed from elsewhere', () => {
        const f = GapFont.dc();
        f.instLocal.mod(Gap.src(2, 1, 0, 0, 0), 0x8003, 128);
        const ch = new Channel(0);
        ch.handleControlChange(2, 100);
        const out = new Float64Array(64);
        const r = f.region();
        ModulatorProcessor.evaluate(r.modulators, r.modulators.length, ch, 60, 127, out);
        for (let i = 0; i < 61; i++) {
            expect(out[i]).toBe(Gap.contrib(GapFont.dc().region().modulators, ch, 60, 127, i));
        }
    });

    it('CC10 pan: R/L amplitude ratio at CC 32 is tan(22.5°) = 0.414214 and at CC 96 tan(67.5°) = 2.414214 (amount 500)', () => {
        const r = GapFont.dc().region();
        const ratio = (cc: number): number => {
            const ch = Gap.loud();
            ch.handleControlChange(10, cc);
            const out = Gap.render(r, ch, 2048);
            return out[4001] / out[4000];
        };
        expect(ratio(32)).toBeCloseTo(0.414214, 3);
        expect(ratio(96)).toBeCloseTo(2.414214, 2);
        expect(ratio(64)).toBeCloseTo(1, 6);
    });

    it('the pitch wheel moves the pitch by 12700 × bend × sensitivity/128 cents (hard-coded 198.4254, 99.2188, −198.4375)', () => {
        const ref = Gap.frequency(Gap.renderSynth(GapFont.sine(), 8192, 2, 44100), 2048);
        const cases = [
            [16383, 2, 198.425],
            [12288, 2, 99.21875],
            [0, 2, -198.4375],
            [4096, 12, -595.3125]
        ];
        for (const c of cases) {
            const f = Gap.frequency(Gap.renderSynth(GapFont.sine(), c[0], c[1], 44100), 2048);
            expect(Gap.cents(f, ref)).toBeCloseTo(c[2], 1);
        }
    });

    it('the pitch wheel applies to a note that is already sounding, and per-note bend adds on top', () => {
        const synth = new Synthesizer(44100);
        synth.loadSoundBank(GapFont.sine().buffer());
        synth.controlChange(0, 91, 0);
        synth.noteOn(0, 60, 127);
        const first = new Float32Array(44100 * 2);
        synth.synthesize(first);
        synth.pitchBend(0, 16383);
        const bent = new Float32Array(44100 * 2);
        synth.synthesize(bent);
        synth.noteBend(0, 60, 8192 + 4096);
        const both = new Float32Array(44100 * 2);
        synth.synthesize(both);
        const ref = Gap.frequency(first, 2048);
        expect(Gap.cents(Gap.frequency(bent, 4096), ref)).toBeCloseTo(198.425, 1);
        expect(Gap.cents(Gap.frequency(both, 4096), ref)).toBeCloseTo(298.425, 1);
    });

    it('modLfoToVolume boosts by the attenuation headroom only: peak +4.0 dB, trough −12 dB re the unmodulated render', () => {
        // instrument attenuation 100 → 40 cB headroom, depth 120 cB, 4 Hz LFO (peak at 62.5 ms, trough at 187.5 ms)
        const ref = GapFont.dc();
        ref.instLocal.gen(48, 100).gen(22, -1248).gen(21, -32768);
        const lfo = GapFont.dc();
        lfo.instLocal.gen(48, 100).gen(22, -1248).gen(13, 120).gen(21, -32768);
        const a = Gap.render(ref.region(), Gap.loud(), 12000);
        const b = Gap.render(lfo.region(), Gap.loud(), 12000);
        const db = (frame: number): number => 20 * Math.log10(b[frame * 2] / a[frame * 2]);
        const hz = 8.176 * Math.pow(2, -1248 / 1200);
        const frameAt = (phase: number): number => Math.round((phase * 44100) / hz);
        expect(db(frameAt(0.25))).toBeCloseTo(4.0, 1);
        expect(db(frameAt(0.75))).toBeCloseTo(-12.0, 1);
        // LFO value 0.25 at phase 1/16: 0.25 × 120 cB = 30 cB = 3.0 dB, below the 4 dB headroom
        expect(db(frameAt(1 / 16))).toBeCloseTo(3.0, 1);
    });

    it('modulators on LFO frequency, key scaling, sample start and the filter range behave as the equivalent generator', () => {
        const render = (build: (z: Sf2ZoneBuilder) => void, font: GapFont): Float32Array => {
            build(font.instLocal);
            return Gap.render(font.region(), Gap.loud(), 6000);
        };
        // LFO frequency and depth: generator vs constant modulator
        const lfoGen = render(z => z.gen(13, 90).gen(22, -1248), GapFont.dc());
        const lfoMod = render(z => z.gen(13, 90).mod(0, 22, -1248), GapFont.dc());
        expect(Gap.maxAbsDiff(lfoGen, lfoMod)).toBeLessThan(1e-7);
        // key scaling of the volume-envelope decay (gen 40 = 50 cents/key at key 60 → no shift at root; use key 84)
        const decayGen = (key: number, mod: boolean): Float32Array => {
            const f = GapFont.dc();
            f.instLocal.gen(36, 0).gen(37, 600);
            if (mod) {
                f.instLocal.mod(0, 40, 100);
            } else {
                f.instLocal.gen(40, 100);
            }
            return Gap.render(f.region(key), Gap.loud(), 8000, key);
        };
        expect(Gap.maxAbsDiff(decayGen(84, false), decayGen(84, true))).toBeLessThan(1e-7);
        // sample start offset on a ramp
        const ramp = new Int16Array(4000);
        for (let i = 0; i < ramp.length; i++) {
            ramp[i] = 6 * i;
        }
        const startGen = render(z => z.gen(0, 150), new GapFont(ramp));
        const startMod = render(z => z.mod(0, 0, 150), new GapFont(ramp));
        const startNone = render(() => undefined, new GapFont(ramp));
        expect(Gap.maxAbsDiff(startGen, startMod)).toBeLessThan(1e-7);
        expect(Gap.maxAbsDiff(startGen, startNone)).toBeGreaterThan(1e-3);
        // a cutoff pushed past 13500 by a modulator is clamped to the generator range
        const open = render(() => undefined, GapFont.sine());
        const over = render(z => z.mod(0, 8, 4000), GapFont.sine());
        expect(Gap.maxAbsDiff(open, over)).toBe(0);
    });
});
