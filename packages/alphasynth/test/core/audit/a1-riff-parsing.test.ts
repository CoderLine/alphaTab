import type { IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import { Sf2Reader } from '@coderline/alphasynth/core/soundfont/Sf2Reader';
import { Sf2SoundBank } from '@coderline/alphasynth/core/soundfont/Sf2SoundBank';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { Sf2Builder } from 'test/test-helpers/Sf2Builder';
import { describe, expect, it } from 'vitest';

/**
 * Shared helpers for the A1 RIFF/hydra parsing audit (SF2 2.04 §3–§7).
 * @internal
 */
class A1Helpers {
    /** All regions of preset bank/program matching key/velocity. */
    static regions(
        buffer: ArrayBuffer,
        bank: number,
        program: number,
        key: number = 60,
        vel: number = 100
    ): Array<IRegion> {
        const out: Array<IRegion> = [];
        const preset = Sf2SoundBank.load(buffer).findPreset(bank, program);
        if (preset !== null) {
            preset.findRegions(key, vel, out);
        }
        return out;
    }

    /** One-sample, one-preset bank (program 0, bank 0) around a 1000-point sine. */
    static simpleBank(): Sf2Builder {
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(1000, 50) });
        b.addSimplePreset('Sine', 0, 0, s);
        return b;
    }

    /**
     * One-preset bank with a generator in each of the four zone layers (instrument global 48 = 100,
     * instrument local 17 = 140, preset global 51 = −3, preset local 52 = 7), plus every operator of
     * `extraOpers` in each layer.
     */
    static layeredBank(extraOpers: Array<number>): ArrayBuffer {
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(1000, 50) });
        const inst = b.addInstrument('Layers');
        const preset = b.addPreset('Layers', 0, 0);
        const iGlobal = inst.globalZone().gen(48, 100);
        const iLocal = inst.addZone().gen(17, 140);
        const pGlobal = preset.globalZone().gen(51, -3);
        const pLocal = preset.addZone().gen(52, 7);
        for (const oper of extraOpers) {
            iGlobal.gen(oper, 1234);
            iLocal.gen(oper, -77);
            pGlobal.gen(oper, 55);
            pLocal.gen(oper, 5);
        }
        iLocal.sampleId(s);
        pLocal.instrument(inst.index);
        return b.toArrayBuffer();
    }

    /** Renders `frames` stereo frames of key 60 on channel 0 and returns the number of NaN output values. */
    static renderNaNs(buffer: ArrayBuffer, frames: number): number {
        const synth = new Synthesizer();
        synth.loadSoundBank(buffer);
        synth.noteOn(0, 60, 100);
        const out = new Float32Array(frames * 2);
        synth.synthesize(out);
        let n = 0;
        for (let i = 0; i < out.length; i++) {
            if (Number.isNaN(out[i])) {
                n++;
            }
        }
        return n;
    }
}

describe('A1 audit — SF2 RIFF structure and hydra parsing', () => {
    describe('RIFF structure (§3.1, §4)', () => {
        it('REQ-A1-01: reads chunks after an odd-sized chunk via its pad byte', () => {
            // §3.1 p.11: ckDATA is followed by a pad byte if ckSize is odd.
            const b = A1Helpers.simpleBank().setName('Aligned');
            b.addExtraChunk('INFO', 'ICMT', new Uint8Array([0x41, 0x42, 0x43]), true);
            b.addExtraChunk('sdta', 'zzzz', new Uint8Array([0x01]), true);
            b.addExtraChunk('pdta', 'yyyy', new Uint8Array([0x01, 0x02, 0x03, 0x04, 0x05]), true);
            const raw = Sf2Reader.parse(b.toArrayBuffer());
            expect(raw.name).toBe('Aligned');
            expect(raw.smplData.length).toBe(1046);
            expect(raw.smplData[13]).toBe(Math.round(16384 * Math.sin((2 * Math.PI * 13) / 50)));
            expect(raw.presetHeaders.length).toBe(2);
            expect(raw.sampleHeaders.length).toBe(2);
        });

        it('REQ-A1-02: ignores unknown sub-chunks in INFO, sdta and pdta', () => {
            // §3.2 p.12: implementations must ignore unknown INFO sub-chunks.
            const b = A1Helpers.simpleBank();
            b.addExtraChunk('INFO', 'IXYZ', new Uint8Array(6));
            b.addExtraChunk('pdta', 'phd2', new Uint8Array(38));
            const r = A1Helpers.regions(b.toArrayBuffer(), 0, 0);
            expect(r.length).toBe(1);
            expect(r[0].sampleEnd).toBe(1000);
        });

        it('REQ-A1-03: tolerates pdta sub-chunks in non-canonical order', () => {
            const order: Array<string> = ['shdr', 'igen', 'imod', 'ibag', 'inst', 'pgen', 'pmod', 'pbag', 'phdr'];
            const b = A1Helpers.simpleBank().setPdtaOrder(order);
            const r = A1Helpers.regions(b.toArrayBuffer(), 0, 0);
            expect(r.length).toBe(1);
            expect(r[0].sampleEnd).toBe(1000);
        });

        it('REQ-A1-04: rejects a non-RIFF or non-sfbk buffer', () => {
            const bytes = A1Helpers.simpleBank().toUint8Array();
            const notRiff = bytes.slice();
            notRiff[0] = 0x58;
            expect(() => Sf2Reader.parse(notRiff.buffer as ArrayBuffer)).toThrow();
            const notSfbk = bytes.slice();
            notSfbk[8] = 0x57; // "Wfbk"
            expect(() => Sf2Reader.parse(notSfbk.buffer as ArrayBuffer)).toThrow();
        });

        it('REQ-A1-05: every truncation of a valid file throws instead of hanging or loading', () => {
            // §3.3 p.12: a file with detectable data loss is structurally unsound and should be rejected.
            const full = A1Helpers.simpleBank().toUint8Array();
            let loaded = 0;
            for (let n = 0; n < full.length; n += 3) {
                const truncated = full.slice(0, n).buffer as ArrayBuffer;
                let threw = false;
                try {
                    Sf2SoundBank.load(truncated);
                } catch (e) {
                    threw = e instanceof Error;
                }
                if (!threw) {
                    loaded++;
                }
            }
            expect(loaded).toBe(0);
        });
    });

    describe('INFO list (§5)', () => {
        it('REQ-A1-07: reads INAM; ignores missing isng and optional INFO chunks', () => {
            const b = A1Helpers.simpleBank().setName('General MIDI').omitChunk('isng');
            b.setInfo('ICOP', 'Copyright (c) 1997')
                .setInfo('ISFT', 'Tool:')
                .setInfo('irom', '1MGM')
                .setRomVersion(1, 36);
            const bank = Sf2SoundBank.load(b.toArrayBuffer());
            expect(bank.name).toBe('General MIDI');
            expect(bank.getAllPresets().length).toBe(1);
        });

        it('REQ-A1-08: a missing INAM leaves the name empty and still loads the bank', () => {
            // §5.3 p.17: a missing INAM field should be ignored.
            const bank = Sf2SoundBank.load(A1Helpers.simpleBank().omitChunk('INAM').toArrayBuffer());
            expect(bank.name).toBe('');
            expect(bank.getAllPresets().length).toBe(1);
        });
    });

    describe('sdta list (§6)', () => {
        it('REQ-A1-10: decodes smpl as signed 16-bit little-endian words', () => {
            // §6.1 p.20: sixteen bit, signed, little endian.
            const b = new Sf2Builder();
            b.addSample({ data: new Int16Array([-32768, -2, 0, 12345, 32767, -12345]), padding: 0 });
            const raw = Sf2Reader.parse(b.toArrayBuffer());
            expect(Array.from(raw.smplData)).toEqual([-32768, -2, 0, 12345, 32767, -12345]);
        });

        it('REQ-A1-12: sm24 is ignored when ifil < 2.04 or its size does not match smpl', () => {
            // §6.2 p.20: in these cases "the synthesizer should render only those samples contained within the smpl sub-chunk".
            const low = new Uint8Array([0x00, 0x80, 0x40, 0xc0]);
            const oldVersion = new Sf2Builder().setVersion(2, 1);
            oldVersion.addSimplePreset(
                'v201',
                0,
                0,
                oldVersion.addSample({ data: new Int16Array([1, 1, 1, 1]), sm24: low })
            );
            const badSize = new Sf2Builder().setSm24ChunkSize(6);
            badSize.addSimplePreset('size', 0, 0, badSize.addSample({ data: new Int16Array([1, 1, 1, 1]), sm24: low }));
            for (const b of [oldVersion, badSize]) {
                const d = A1Helpers.regions(b.toArrayBuffer(), 0, 0)[0].sampleData;
                expect([
                    d.getSample(1) / d.getSample(0),
                    d.getSample(2) / d.getSample(0),
                    d.getSample(3) / d.getSample(0)
                ]).toEqual([1, 1, 1]);
            }
        });

        it('REQ-A1-11: a version 3 pool starting with Ogg and no per-sample flags is flagged as SF3', () => {
            const b = A1Helpers.simpleBank().setVersion(3, 0);
            b.setSmplOverride(new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0]));
            const raw = Sf2Reader.parse(b.toArrayBuffer());
            expect(raw.isSf3).toBe(true);
            expect(raw.smplRaw.length).toBe(8);
        });
    });

    describe('pdta hydra records (§7.2–§7.10)', () => {
        it('REQ-A1-13: phdr/pbag/inst/ibag/pgen/igen/imod/shdr fields decode at their spec offsets', () => {
            const b = new Sf2Builder();
            const s = b.addSample({
                name: 'Sample-20-chars-long',
                data: Sf2Builder.sine(200, 40),
                sampleRate: 22050,
                originalPitch: 72,
                pitchCorrection: -37,
                loopStart: 50,
                loopEnd: 150
            });
            const inst = b.addInstrument('Inst');
            inst.globalZone().gen(51, -7).mod(0x0502, 48, -960, 0x0081, 2);
            inst.addZone().keyRange(10, 70).velRange(5, 90).gen(17, -250).sampleId(s);
            b.addPreset('Percussion', 3, 128).addZone().keyRange(20, 80).instrument(inst.index);
            const raw = Sf2Reader.parse(b.toArrayBuffer());

            expect(raw.presetHeaders[0].name).toBe('Percussion');
            expect(raw.presetHeaders[0].preset).toBe(3);
            expect(raw.presetHeaders[0].bank).toBe(128);
            expect(raw.presetHeaders[1].name).toBe('EOP');
            expect(raw.presetHeaders[1].bagIndex).toBe(1);
            expect(raw.presetBags.length).toBe(2);
            expect(raw.presetGens.length).toBe(3);
            expect(raw.presetGens[0].amountLo).toBe(20);
            expect(raw.presetGens[0].amountHi).toBe(80);

            expect(raw.instHeaders[1].name).toBe('EOI');
            expect(raw.instHeaders[1].bagIndex).toBe(2);
            expect(raw.instBags[1].genIndex).toBe(1);
            expect(raw.instBags[1].modIndex).toBe(1);
            expect(raw.instBags[2].genIndex).toBe(5);
            expect(raw.instGens[0].amount).toBe(-7);
            expect(raw.instGens[1].amountLo).toBe(10);
            expect(raw.instGens[1].amountHi).toBe(70);
            expect(raw.instGens[2].amountLo).toBe(5);
            expect(raw.instGens[2].amountHi).toBe(90);
            expect(raw.instGens[3].amount).toBe(-250);
            expect(raw.instMods[0].srcOper).toBe(0x0502);
            expect(raw.instMods[0].amount).toBe(-960);
            expect(raw.instMods[0].amtSrcOper).toBe(0x0081);
            expect(raw.instMods[0].transOper).toBe(2);
            expect(raw.instMods.length).toBe(2);

            const sh = raw.sampleHeaders[0];
            expect(sh.name).toBe('Sample-20-chars-long');
            expect([sh.start, sh.end, sh.startLoop, sh.endLoop]).toEqual([0, 200, 50, 150]);
            expect(sh.sampleRate).toBe(22050);
            expect(sh.originalPitch).toBe(72);
            expect(sh.pitchCorrection).toBe(-37);
            expect(raw.sampleHeaders[1].name).toBe('EOS');
        });

        it('REQ-A1-14: chPitchCorrection is a signed byte at interior values', () => {
            // §7.10 p.29: CHAR chPitchCorrection, e.g. -4 for a sound 4 cents sharp.
            const values: Array<number> = [-99, -50, -4, 7, 63, 99];
            const b = new Sf2Builder();
            for (const v of values) {
                b.addSample({ data: Sf2Builder.sine(64, 16), pitchCorrection: v });
            }
            const raw = Sf2Reader.parse(b.toArrayBuffer());
            const parsed: Array<number> = [];
            for (let i = 0; i < values.length; i++) {
                parsed.push(raw.sampleHeaders[i].pitchCorrection);
            }
            expect(parsed).toEqual(values);
        });

        it('REQ-A1-15: the terminal EOP/EOI records are never resolved as preset/instrument', () => {
            // §7.2 p.22 / §7.6 p.25: terminal records should never be accessed.
            const b = new Sf2Builder();
            const s = b.addSample({ data: Sf2Builder.sine(1000, 50) });
            b.addInstrument('Inst').addZone().sampleId(s);
            b.addPreset('Good', 0, 0).addZone().instrument(0);
            b.addPreset('ToEOI', 1, 0).addZone().instrument(1);
            const bank = Sf2SoundBank.load(b.toArrayBuffer());
            expect(bank.getAllPresets().length).toBe(2);
            expect(A1Helpers.regions(b.toArrayBuffer(), 0, 1).length).toBe(0);
            expect(A1Helpers.regions(b.toArrayBuffer(), 0, 0).length).toBe(1);
        });

        it('REQ-A1-16: a repeated generator in one zone keeps the last occurrence', () => {
            // §7.9 p.27: if a second generator with the same sfGenOper is encountered, the first is ignored.
            const b = new Sf2Builder();
            const s = b.addSample({ data: Sf2Builder.sine(1000, 50) });
            b.addSimplePreset('Dup', 0, 0, s).gen(17, 120).gen(48, 30).gen(17, -310);
            const r = A1Helpers.regions(b.toArrayBuffer(), 0, 0);
            expect(r[0].generators[17]).toBe(-310);
            expect(r[0].generators[48]).toBe(30);
        });

        it('REQ-A1-17: unknown generator operators (≥ 61) are ignored', () => {
            // §7.5 p.24: unknown or undefined sfGenOper values are ignored.
            const b = new Sf2Builder();
            const s = b.addSample({ data: Sf2Builder.sine(1000, 50) });
            b.addSimplePreset('Unknown', 0, 0, s).gen(61, 1234).gen(99, -77).gen(0xffff, 5).gen(17, 140);
            const r = A1Helpers.regions(b.toArrayBuffer(), 0, 0);
            expect(r.length).toBe(1);
            expect(r[0].generators.length).toBe(61);
            expect(r[0].generators[17]).toBe(140);
        });

        it('REQ-A1-17: generator 58 (overridingRootKey), the highest used operator, is honoured', () => {
            // §8.1.3 p.37 gen 58: −1 or absent → shdr byOriginalPitch; 0–127 → that key plays at the sample rate.
            const b = new Sf2Builder();
            const s = b.addSample({ data: Sf2Builder.sine(1000, 50), originalPitch: 60 });
            const inst = b.addInstrument('Root');
            inst.globalZone().gen(58, 72);
            inst.addZone().keyRange(0, 31).gen(58, 45).sampleId(s);
            inst.addZone().keyRange(32, 63).sampleId(s);
            inst.addZone().keyRange(64, 95).gen(58, -1).sampleId(s);
            inst.addZone().keyRange(96, 127).gen(58, 100).sampleId(s);
            b.addPreset('Root', 0, 0).addZone().instrument(inst.index);
            const buffer = b.toArrayBuffer();
            const roots: Array<number> = [];
            for (const key of [10, 40, 80, 110]) {
                roots.push(A1Helpers.regions(buffer, 0, 0, key)[0].rootKey);
            }
            expect(roots).toEqual([45, 72, 60, 100]);
        });

        it('REQ-A1-17: unknown operators (61, 62, 99, 100, 0x7fff, 0xffff) in all four zone layers leave every generator untouched', () => {
            // §7.5 p.24 / §7.9 p.27: undefined sfGenOper values are ignored. In C#/Kotlin an unguarded write
            // to the 61-entry generator array throws; in JS it is a silent typed-array no-op.
            const r = A1Helpers.regions(A1Helpers.layeredBank([61, 62, 99, 100, 0x7fff, 0xffff]), 0, 0);
            const clean = A1Helpers.regions(A1Helpers.layeredBank([]), 0, 0);
            expect(r.length).toBe(1);
            const g = r[0].generators;
            expect(g.length).toBe(61);
            // Explicit values, then SF2 §8.1.3 defaults for initialFilterFc, scaleTuning, overridingRootKey, 59, 60.
            expect([g[48], g[17], g[51], g[52]]).toEqual([100, 140, -3, 7]);
            expect([g[8], g[56], g[58], g[59], g[60]]).toEqual([13500, 100, -1, 0, 0]);
            expect(Array.from(g)).toEqual(Array.from(clean[0].generators));
            expect(r[0].rootKey).toBe(60);
        });

        it('REQ-A1-18: modulators with unknown sources/destinations do not break loading or rendering', () => {
            const b = new Sf2Builder();
            const s = b.addSample({ data: Sf2Builder.sine(1000, 50) });
            b.addSimplePreset('UnknownMods', 0, 0, s)
                .gen(54, 1)
                .mod(0x007f, 99, 100)
                .mod(0xffff, 48, 100)
                .mod(0x0002, 0x8005, 100);
            expect(A1Helpers.regions(b.toArrayBuffer(), 0, 0).length).toBe(1);
            expect(A1Helpers.renderNaNs(b.toArrayBuffer(), 2048)).toBe(0);
        });

        it('REQ-A1-19: RAM mono samples resolve to absolute pool indices', () => {
            // §7.10 p.28: dwStart/dwEnd/loop indices count sample points from the start of the sample data field.
            const b = new Sf2Builder();
            b.addSample({ data: Sf2Builder.sine(300, 30) });
            const s1 = b.addSample({ data: Sf2Builder.sine(500, 25), loopStart: 100, loopEnd: 400 });
            b.addSimplePreset('Second', 0, 0, s1);
            const r = A1Helpers.regions(b.toArrayBuffer(), 0, 0);
            expect([r[0].sampleStart, r[0].sampleEnd, r[0].loopStart, r[0].loopEnd]).toEqual([346, 846, 446, 746]);
            // Point 5 of the second sample, which starts at 346.
            expect(r[0].sampleData.getSample(351)).toBe(Math.round(16384 * Math.sin((2 * Math.PI * 5) / 25)));
        });

        it('REQ-A1-20: ROM samples (0x8001, 0x8002, 0x8004) do not sound', () => {
            // §5.4 p.17: accesses to ROM instruments should be terminated and not sound.
            for (const t of [0x8001, 0x8002, 0x8004]) {
                const b = new Sf2Builder();
                const s = b.addSample({ data: Sf2Builder.sine(1000, 50), sampleType: t });
                b.addSimplePreset('Rom', 0, 0, s);
                expect(A1Helpers.regions(b.toArrayBuffer(), 0, 0).length).toBe(0);
            }
        });

        it('REQ-A1-21: samples violating the loop-size constraints may stay silent but never emit NaN', () => {
            // §7.10 p.29: if loop constraints are not met the sound may optionally not be played.
            const b = new Sf2Builder();
            const s = b.addSample({ data: Sf2Builder.sine(1000, 50), loopStart: 600, loopEnd: 300 });
            b.addSimplePreset('Inverted', 0, 0, s).gen(54, 1);
            expect(A1Helpers.renderNaNs(b.toArrayBuffer(), 4096)).toBe(0);
        });
    });
});
