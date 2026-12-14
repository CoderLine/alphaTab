import type { IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import { Sf2SoundBank } from '@coderline/alphasynth/core/soundfont/Sf2SoundBank';
import { Sf2Builder } from 'test/test-helpers/Sf2Builder';
import { describe, expect, it } from 'vitest';

/** @internal */
class ZoneGapHelpers {
    static regions(buffer: ArrayBuffer, key: number, vel: number): Array<IRegion> {
        const out: Array<IRegion> = [];
        Sf2SoundBank.load(buffer).findPreset(0, 0)?.findRegions(key, vel, out);
        return out;
    }
}

describe('A1 gaps — zone generator ordering and global zones (§7.3–§7.9)', () => {
    it('[SPEC-103] a keyRange that is not the first generator is ignored', () => {
        // SF2 §7.9 p.28: "If a key range generator is present and not the first generator, it should be ignored."
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(1000, 50) });
        b.addSimplePreset('LateKeyRange', 0, 0, s).gen(17, 100).genRange(43, 10, 20);
        const r = ZoneGapHelpers.regions(b.toArrayBuffer(), 60, 100);
        expect(r.length).toBe(1);
        expect([r[0].keyLo, r[0].keyHi]).toEqual([0, 127]);
    });

    it('[SPEC-103] a velRange preceded by a generator other than keyRange is ignored', () => {
        // SF2 §7.9 p.28: "If a velocity range generator is present, and is preceded by a generator other
        // than a key range generator, it should be ignored."
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(1000, 50) });
        b.addSimplePreset('LateVelRange', 0, 0, s).gen(48, 20).genRange(44, 30, 40);
        const r = ZoneGapHelpers.regions(b.toArrayBuffer(), 60, 100);
        expect(r.length).toBe(1);
        expect([r[0].velLo, r[0].velHi]).toEqual([0, 127]);
    });

    it('[SPEC-103] generators after sampleID / Instrument are ignored', () => {
        // SF2 §7.9 p.27 / §7.5 p.24: "If any generators follow a sampleID [Instrument] generator, they will be ignored."
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(1000, 50) });
        b.addInstrument('Trailing').addZone().gen(17, -150).gen(53, s).gen(17, 300).gen(48, 90);
        b.addPreset('Trailing', 0, 0).addZone().gen(41, 0).gen(51, 12);
        const r = ZoneGapHelpers.regions(b.toArrayBuffer(), 60, 100);
        expect(r.length).toBe(1);
        expect(r[0].generators[17]).toBe(-150);
        expect(r[0].generators[48]).toBe(0);
        expect(r[0].generators[51]).toBe(0);
    });

    it('[SPEC-104] an instrument zone without sampleID that is not first is ignored, not used as global', () => {
        // SF2 §7.7 p.26: "If a zone other than the first zone lacks a sampleID generator as its last generator,
        // that zone should be ignored."
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(1000, 50) });
        const inst = b.addInstrument('LateGlobal');
        inst.addZone().sampleId(s);
        inst.addZone().gen(48, 200).gen(17, 250);
        b.addPreset('LateGlobal', 0, 0).addZone().instrument(inst.index);
        const r = ZoneGapHelpers.regions(b.toArrayBuffer(), 60, 100);
        expect(r.length).toBe(1);
        expect(r[0].generators[48]).toBe(0);
        expect(r[0].generators[17]).toBe(0);
    });

    it('[SPEC-104] a preset zone without Instrument that is not first is ignored, not used as global', () => {
        // SF2 §7.3 p.22: "If a zone other than the first zone lacks an Instrument generator as its last
        // generator, that zone should be ignored."
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(1000, 50) });
        const inst = b.addInstrument('Inst');
        inst.addZone().sampleId(s);
        const p = b.addPreset('LateGlobal', 0, 0);
        p.addZone().instrument(inst.index);
        p.addZone().gen(48, 200).gen(51, 7);
        const r = ZoneGapHelpers.regions(b.toArrayBuffer(), 60, 100);
        expect(r.length).toBe(1);
        expect(r[0].generators[48]).toBe(0);
        expect(r[0].generators[51]).toBe(0);
    });
});
