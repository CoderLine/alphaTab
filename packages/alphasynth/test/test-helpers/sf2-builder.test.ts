import { Sf2Builder } from 'test/test-helpers/Sf2Builder';
import { describe, expect, it } from 'vitest';

/**
 * Location of one sub-chunk in serialised RIFF bytes; `offset` is −1 when absent.
 * @internal
 */
class RiffChunkRef {
    readonly offset: number;
    readonly size: number;

    constructor(offset: number, size: number) {
        this.offset = offset;
        this.size = size;
    }
}

/**
 * Minimal RIFF walker written independently of `Sf2Reader`, used only to
 * locate chunks in builder output. Expected sizes are hard-coded from the
 * SF2 2.04 record layouts (§4.4, §7.2–§7.10).
 * @internal
 */
class RiffProbe {
    static fourCC(b: Uint8Array, o: number): string {
        return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
    }

    static u16(b: Uint8Array, o: number): number {
        return b[o] | (b[o + 1] << 8);
    }

    static u32(b: Uint8Array, o: number): number {
        return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
    }

    /** Reads the WORD at byte `field` of each of `count` records of `stride` bytes starting at `o`. */
    static u16Column(b: Uint8Array, o: number, count: number, stride: number, field: number): Array<number> {
        const out: Array<number> = [];
        for (let i = 0; i < count; i++) {
            out.push(RiffProbe.u16(b, o + i * stride + field));
        }
        return out;
    }

    /** Returns the data offset of the first chunk `id` inside [start, end), or -1. */
    static find(b: Uint8Array, start: number, end: number, id: string): number {
        let o = start;
        while (o + 8 <= end) {
            const cid = RiffProbe.fourCC(b, o);
            const size = RiffProbe.u32(b, o + 4);
            if (cid === id) {
                return o + 8;
            }
            o += 8 + size + (size & 1);
        }
        return -1;
    }

    /** Locates sub-chunk `id` in LIST `listType` of a RIFF file. */
    static chunk(b: Uint8Array, listType: string, id: string): RiffChunkRef {
        let o = 12;
        while (o + 8 <= b.length) {
            const size = RiffProbe.u32(b, o + 4);
            if (RiffProbe.fourCC(b, o) === 'LIST' && RiffProbe.fourCC(b, o + 8) === listType) {
                const d = RiffProbe.find(b, o + 12, o + 8 + size, id);
                return d < 0 ? new RiffChunkRef(-1, 0) : new RiffChunkRef(d, RiffProbe.u32(b, d - 4));
            }
            o += 8 + size + (size & 1);
        }
        return new RiffChunkRef(-1, 0);
    }
}

describe('Sf2BuilderTests', () => {
    function twoPresetBank(): Uint8Array {
        const b = new Sf2Builder().setName('Test');
        const s0 = b.addSample({ name: 'A', data: new Int16Array([1, -2, 3]), loopStart: 1, loopEnd: 2 });
        const s1 = b.addSample({
            name: 'B',
            data: new Int16Array([100, 200]),
            sampleRate: 22050,
            originalPitch: 72,
            pitchCorrection: -5,
            sampleType: 4,
            sampleLink: 0
        });
        const inst = b.addInstrument('Inst');
        inst.globalZone().gen(48, 100).mod(0x0502, 48, 960);
        inst.addZone().keyRange(0, 63).sampleId(s0);
        inst.addZone().keyRange(64, 127).velRange(10, 20).gen(17, -250).sampleId(s1);
        b.addPreset('P0', 5, 0).addZone().instrument(inst.index);
        const p1 = b.addPreset('P1', 0, 128);
        p1.globalZone().gen(51, -12);
        p1.addZone().instrument(inst.index);
        return b.toUint8Array();
    }

    it('writes a RIFF/sfbk container whose size matches the file length', () => {
        const bytes = twoPresetBank();
        expect(RiffProbe.fourCC(bytes, 0)).toBe('RIFF');
        expect(RiffProbe.u32(bytes, 4)).toBe(bytes.length - 8);
        expect(RiffProbe.fourCC(bytes, 8)).toBe('sfbk');
        // SF2 §4.1 level 0 order: INFO, sdta, pdta
        expect(RiffProbe.fourCC(bytes, 20)).toBe('INFO');
        expect(bytes.length % 2).toBe(0);
    });

    it('writes ifil=2.04, isng=EMU8000 and INAM as even-length ZSTRs', () => {
        const bytes = twoPresetBank();
        const ifilRef = RiffProbe.chunk(bytes, 'INFO', 'ifil');
        const ifil = ifilRef.offset;
        const ifilSize = ifilRef.size;
        expect(ifilSize).toBe(4);
        expect(RiffProbe.u16(bytes, ifil)).toBe(2);
        expect(RiffProbe.u16(bytes, ifil + 2)).toBe(4);
        const isngSize = RiffProbe.chunk(bytes, 'INFO', 'isng').size;
        expect(isngSize).toBe(8); // "EMU8000" + 1 zero (SF2 §5.2)
        const inamRef = RiffProbe.chunk(bytes, 'INFO', 'INAM');
        const inam = inamRef.offset;
        const inamSize = inamRef.size;
        expect(inamSize).toBe(6); // "Test" + 2 zeros
        expect(RiffProbe.fourCC(bytes, inam)).toBe('Test');
        expect(bytes[inam + 4]).toBe(0);
    });

    it('lays out smpl with 46 zero points after each sample (SF2 §6.1)', () => {
        const bytes = twoPresetBank();
        const smplRef = RiffProbe.chunk(bytes, 'sdta', 'smpl');
        const smpl = smplRef.offset;
        const size = smplRef.size;
        expect(size).toBe((3 + 46 + 2 + 46) * 2);
        expect(RiffProbe.u16(bytes, smpl + 2)).toBe(0xfffe); // -2 little-endian
        expect(RiffProbe.u16(bytes, smpl + 49 * 2)).toBe(100);
        expect(RiffProbe.chunk(bytes, 'sdta', 'sm24').offset).toBe(-1);
    });

    it('writes hydra chunks with spec record sizes and terminal records', () => {
        const bytes = twoPresetBank();
        // 2 presets + EOP; 3 preset zones + terminal; 0 mods + terminal; 3 gens + terminal
        expect(RiffProbe.chunk(bytes, 'pdta', 'phdr').size).toBe(3 * 38);
        expect(RiffProbe.chunk(bytes, 'pdta', 'pbag').size).toBe(4 * 4);
        expect(RiffProbe.chunk(bytes, 'pdta', 'pmod').size).toBe(1 * 10);
        expect(RiffProbe.chunk(bytes, 'pdta', 'pgen').size).toBe(4 * 4);
        // 1 instrument + EOI; 3 zones + terminal; 1 mod + terminal; 1+2+4 gens + terminal
        expect(RiffProbe.chunk(bytes, 'pdta', 'inst').size).toBe(2 * 22);
        expect(RiffProbe.chunk(bytes, 'pdta', 'ibag').size).toBe(4 * 4);
        expect(RiffProbe.chunk(bytes, 'pdta', 'imod').size).toBe(2 * 10);
        expect(RiffProbe.chunk(bytes, 'pdta', 'igen').size).toBe(8 * 4);
        // 2 samples + EOS
        expect(RiffProbe.chunk(bytes, 'pdta', 'shdr').size).toBe(3 * 46);
    });

    it('encodes phdr fields at the §7.2 offsets including the EOP terminal bag index', () => {
        const bytes = twoPresetBank();
        const phdr = RiffProbe.chunk(bytes, 'pdta', 'phdr').offset;
        expect(RiffProbe.fourCC(bytes, phdr)).toBe('P0\0\0');
        expect(RiffProbe.u16(bytes, phdr + 20)).toBe(5); // wPreset
        expect(RiffProbe.u16(bytes, phdr + 22)).toBe(0); // wBank
        expect(RiffProbe.u16(bytes, phdr + 24)).toBe(0); // wPresetBagNdx
        expect(RiffProbe.u16(bytes, phdr + 38 + 22)).toBe(128);
        expect(RiffProbe.u16(bytes, phdr + 38 + 24)).toBe(1);
        expect(RiffProbe.fourCC(bytes, phdr + 76)).toBe('EOP\0');
        expect(RiffProbe.u16(bytes, phdr + 76 + 24)).toBe(3);
    });

    it('serialises keyRange first, velRange second and sampleID last in igen (§7.9)', () => {
        const bytes = twoPresetBank();
        const igen = RiffProbe.chunk(bytes, 'pdta', 'igen').offset;
        const opers: Array<number> = [];
        for (let i = 0; i < 8; i++) {
            opers.push(RiffProbe.u16(bytes, igen + i * 4));
        }
        expect(opers).toEqual([48, 43, 53, 43, 44, 17, 53, 0]);
        // keyRange 64..127 → lo byte 64, hi byte 127
        expect(bytes[igen + 3 * 4 + 2]).toBe(64);
        expect(bytes[igen + 3 * 4 + 3]).toBe(127);
        // pan -250 as two's-complement SHORT
        expect(RiffProbe.u16(bytes, igen + 5 * 4 + 2)).toBe(0x10000 - 250);
        expect(RiffProbe.u16(bytes, igen + 6 * 4 + 2)).toBe(1);
    });

    it('encodes ibag/imod indices and the modulator record at §7.8 offsets', () => {
        const bytes = twoPresetBank();
        const ibag = RiffProbe.chunk(bytes, 'pdta', 'ibag').offset;
        const bags: Array<number> = [];
        for (let i = 0; i < 4; i++) {
            bags.push(RiffProbe.u16(bytes, ibag + i * 4), RiffProbe.u16(bytes, ibag + i * 4 + 2));
        }
        expect(bags).toEqual([0, 0, 1, 1, 3, 1, 7, 1]);
        const imod = RiffProbe.chunk(bytes, 'pdta', 'imod').offset;
        expect(RiffProbe.u16(bytes, imod)).toBe(0x0502);
        expect(RiffProbe.u16(bytes, imod + 2)).toBe(48);
        expect(RiffProbe.u16(bytes, imod + 4)).toBe(960);
        expect(RiffProbe.u16(bytes, imod + 10)).toBe(0); // terminal record
        const inst = RiffProbe.chunk(bytes, 'pdta', 'inst').offset;
        expect(RiffProbe.fourCC(bytes, inst + 22)).toBe('EOI\0');
        expect(RiffProbe.u16(bytes, inst + 22 + 20)).toBe(3);
    });

    it('encodes shdr fields at the §7.10 offsets with absolute pool indices', () => {
        const bytes = twoPresetBank();
        const shdr = RiffProbe.chunk(bytes, 'pdta', 'shdr').offset;
        expect(RiffProbe.u32(bytes, shdr + 20)).toBe(0); // dwStart
        expect(RiffProbe.u32(bytes, shdr + 24)).toBe(3); // dwEnd
        expect(RiffProbe.u32(bytes, shdr + 28)).toBe(1); // dwStartloop
        expect(RiffProbe.u32(bytes, shdr + 32)).toBe(2); // dwEndloop
        expect(RiffProbe.u32(bytes, shdr + 36)).toBe(44100);
        const b = shdr + 46;
        expect(RiffProbe.u32(bytes, b + 20)).toBe(49);
        expect(RiffProbe.u32(bytes, b + 24)).toBe(51);
        expect(RiffProbe.u32(bytes, b + 36)).toBe(22050);
        expect(bytes[b + 40]).toBe(72); // byOriginalPitch
        expect(bytes[b + 41]).toBe(0x100 - 5); // chPitchCorrection -5
        expect(RiffProbe.u16(bytes, b + 44)).toBe(4); // sfSampleType left
        expect(RiffProbe.fourCC(bytes, shdr + 92)).toBe('EOS\0');
        for (let i = 20; i < 46; i++) {
            expect(bytes[shdr + 92 + i]).toBe(0);
        }
    });

    it('writes sm24 with ckSize = points rounded up to even (§6.2)', () => {
        const b = new Sf2Builder();
        b.addSample({ data: new Int16Array([1, 2, 3]), sm24: new Uint8Array([0x11, 0x22, 0x33]), padding: 0 });
        const bytes = b.toUint8Array();
        const sm24Ref = RiffProbe.chunk(bytes, 'sdta', 'sm24');
        const sm24 = sm24Ref.offset;
        const size = sm24Ref.size;
        expect(size).toBe(4);
        expect(Array.from(bytes.subarray(sm24, sm24 + 4))).toEqual([0x11, 0x22, 0x33, 0]);
    });

    it('pads odd-sized extra chunks with a zero byte and keeps following chunks aligned', () => {
        const b = new Sf2Builder();
        b.addExtraChunk('INFO', 'ICMT', new Uint8Array([0x41, 0x42, 0x43]));
        const bytes = b.toUint8Array();
        const icmtRef = RiffProbe.chunk(bytes, 'INFO', 'ICMT');
        const icmt = icmtRef.offset;
        const size = icmtRef.size;
        expect(size).toBe(3);
        expect(bytes[icmt + 3]).toBe(0);
        expect(RiffProbe.fourCC(bytes, icmt + 4)).toBe('LIST');
    });

    it('writes atStart extra chunks before the regular chunks of their LIST', () => {
        const b = new Sf2Builder();
        b.addExtraChunk('pdta', 'odd1', new Uint8Array([7]), true);
        const bytes = b.toUint8Array();
        const oddRef = RiffProbe.chunk(bytes, 'pdta', 'odd1');
        const odd = oddRef.offset;
        const size = oddRef.size;
        expect(size).toBe(1);
        expect(RiffProbe.fourCC(bytes, odd - 12)).toBe('pdta');
        expect(RiffProbe.fourCC(bytes, odd + 2)).toBe('phdr');
    });

    it('omits chunks, reorders pdta and overrides sample headers on request', () => {
        const b = new Sf2Builder().omitChunk('ifil').setPdtaOrder(['shdr', 'phdr']);
        b.addSample({ data: new Int16Array(4), headerEnd: 999 });
        const bytes = b.toUint8Array();
        expect(RiffProbe.chunk(bytes, 'INFO', 'ifil').offset).toBe(-1);
        const shdr = RiffProbe.chunk(bytes, 'pdta', 'shdr').offset;
        const phdr = RiffProbe.chunk(bytes, 'pdta', 'phdr').offset;
        expect(shdr).toBeLessThan(phdr);
        expect(RiffProbe.chunk(bytes, 'pdta', 'pbag').offset).toBe(-1);
        expect(RiffProbe.u32(bytes, shdr + 24)).toBe(999);
    });

    it('addSimplePreset links preset zone → instrument → sample', () => {
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(64, 16) });
        b.addSimplePreset('Sine', 3, 0, s).gen(54, 1);
        const bytes = b.toUint8Array();
        const pgen = RiffProbe.chunk(bytes, 'pdta', 'pgen').offset;
        expect(RiffProbe.u16(bytes, pgen)).toBe(41);
        expect(RiffProbe.u16(bytes, pgen + 2)).toBe(0);
        const igen = RiffProbe.chunk(bytes, 'pdta', 'igen').offset;
        expect([RiffProbe.u16(bytes, igen), RiffProbe.u16(bytes, igen + 4)]).toEqual([54, 53]);
        expect(Sf2Builder.sine(64, 16)[4]).toBe(16384);
    });

    it('defaults loops to 8 guard points inside the sample and 46 zero points after it (§6.1, §7.10)', () => {
        const b = new Sf2Builder();
        b.addSample({ data: Sf2Builder.constant(100, 1000) });
        b.addSample({ data: Sf2Builder.constant(64, -1000) });
        b.addSample({ data: Sf2Builder.constant(64, 500), loopStart: 0, loopEnd: 64 });
        const bytes = b.toUint8Array();
        const shdr = RiffProbe.chunk(bytes, 'pdta', 'shdr').offset;
        const fields = (i: number): Array<number> => [
            RiffProbe.u32(bytes, shdr + i * 46 + 20),
            RiffProbe.u32(bytes, shdr + i * 46 + 24),
            RiffProbe.u32(bytes, shdr + i * 46 + 28),
            RiffProbe.u32(bytes, shdr + i * 46 + 32)
        ];
        expect(fields(0)).toEqual([0, 100, 8, 92]);
        expect(fields(1)).toEqual([146, 210, 154, 202]);
        expect(fields(2)).toEqual([256, 320, 256, 320]); // explicit overrides still allowed
        for (const i of [0, 1]) {
            const f = fields(i);
            // §7.10 p.28–29: dwStart < dwStartloop-7, dwStartloop < dwEndloop-31, dwEndloop < dwEnd-7
            expect(f[0]).toBeLessThan(f[2] - 7);
            expect(f[2]).toBeLessThan(f[3] - 31);
            expect(f[3]).toBeLessThan(f[1] - 7);
        }
        const smpl = RiffProbe.chunk(bytes, 'sdta', 'smpl').offset;
        const guard: Array<number> = [];
        for (let p = 100; p < 146; p++) {
            guard.push(RiffProbe.u16(bytes, smpl + p * 2));
        }
        expect(guard).toEqual(new Array<number>(46).fill(0));
        expect(RiffProbe.u16(bytes, smpl + 99 * 2)).toBe(1000);
        expect(RiffProbe.u16(bytes, smpl + 146 * 2)).toBe(0x10000 - 1000);
    });

    it('addStereoPair writes left=4/right=2 sample types linked to each other (§7.10 p.29)', () => {
        const b = new Sf2Builder();
        b.addSample({ data: Sf2Builder.sine(64, 16) });
        const pair = b.addStereoPair(
            { name: 'L', data: Sf2Builder.sine(64, 16) },
            { name: 'R', data: Sf2Builder.sine(64, 16) }
        );
        const broken = b.addStereoPair(
            { name: 'L2', data: Sf2Builder.sine(64, 16), sampleLink: 7 },
            { name: 'R2', data: Sf2Builder.sine(64, 16), sampleType: 1 }
        );
        const zones = b.addStereoPreset('Stereo', 0, 0, pair);
        zones.left.gen(17, -500);
        zones.right.gen(17, 500);
        expect([pair.leftIndex, pair.rightIndex, broken.leftIndex, broken.rightIndex]).toEqual([1, 2, 3, 4]);
        const bytes = b.toUint8Array();
        const shdr = RiffProbe.chunk(bytes, 'pdta', 'shdr').offset;
        // wSampleLink at +42, sfSampleType at +44 of each 46-byte record
        expect(RiffProbe.u16Column(bytes, shdr, 6, 46, 44)).toEqual([1, 4, 2, 4, 1, 0]);
        expect(RiffProbe.u16Column(bytes, shdr, 6, 46, 42)).toEqual([0, 2, 1, 7, 3, 0]);
        const igen = RiffProbe.chunk(bytes, 'pdta', 'igen').offset;
        expect(RiffProbe.u16Column(bytes, igen, 5, 4, 0)).toEqual([17, 53, 17, 53, 0]);
        expect(RiffProbe.u16Column(bytes, igen, 5, 4, 2)).toEqual([0x10000 - 500, 1, 500, 2, 0]);
        const inst = RiffProbe.chunk(bytes, 'pdta', 'inst').offset;
        expect(RiffProbe.u16Column(bytes, inst, 2, 22, 20)).toEqual([0, 2]);
    });

    it('writes wInstBagNdx/wPresetBagNdx and bag gen/mod indices across several headers (§7.2, §7.3, §7.6, §7.7)', () => {
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(64, 16) });
        const i0 = b.addInstrument('I0');
        i0.globalZone().gen(48, 10).mod(0x0502, 48, 960);
        i0.addZone().sampleId(s);
        i0.addZone().keyRange(0, 60).sampleId(s);
        const i1 = b.addInstrument('I1');
        i1.addZone().sampleId(s);
        const i2 = b.addInstrument('I2');
        i2.globalZone().gen(51, 3).mod(0x0502, 48, 100);
        i2.addZone().sampleId(s).mod(0x0002, 48, 50).mod(0x0003, 48, 25);
        b.addPreset('P0', 0, 0).addZone().instrument(i0.index);
        const p1 = b.addPreset('P1', 1, 0);
        p1.globalZone().gen(51, -1);
        p1.addZone().instrument(i1.index);
        p1.addZone().instrument(i2.index);
        b.addPreset('P2', 2, 0).addZone().keyRange(10, 20).instrument(i2.index).mod(0x0002, 48, 10);
        const bytes = b.toUint8Array();

        const inst = RiffProbe.chunk(bytes, 'pdta', 'inst').offset;
        expect(RiffProbe.u16Column(bytes, inst, 4, 22, 20)).toEqual([0, 3, 4, 6]); // last = EOI
        expect(RiffProbe.fourCC(bytes, inst + 3 * 22)).toBe('EOI\0');
        const ibag = RiffProbe.chunk(bytes, 'pdta', 'ibag').offset;
        expect(RiffProbe.u16Column(bytes, ibag, 7, 4, 0)).toEqual([0, 1, 2, 4, 5, 6, 7]);
        expect(RiffProbe.u16Column(bytes, ibag, 7, 4, 2)).toEqual([0, 1, 1, 1, 1, 2, 4]);
        expect(RiffProbe.chunk(bytes, 'pdta', 'igen').size).toBe(8 * 4);
        expect(RiffProbe.chunk(bytes, 'pdta', 'imod').size).toBe(5 * 10);

        const phdr = RiffProbe.chunk(bytes, 'pdta', 'phdr').offset;
        expect(RiffProbe.u16Column(bytes, phdr, 4, 38, 24)).toEqual([0, 1, 4, 5]); // last = EOP
        expect(RiffProbe.fourCC(bytes, phdr + 3 * 38)).toBe('EOP\0');
        const pbag = RiffProbe.chunk(bytes, 'pdta', 'pbag').offset;
        expect(RiffProbe.u16Column(bytes, pbag, 6, 4, 0)).toEqual([0, 1, 2, 3, 4, 6]);
        expect(RiffProbe.u16Column(bytes, pbag, 6, 4, 2)).toEqual([0, 0, 0, 0, 0, 1]);
        expect(RiffProbe.chunk(bytes, 'pdta', 'pgen').size).toBe(7 * 4);
        expect(RiffProbe.chunk(bytes, 'pdta', 'pmod').size).toBe(2 * 10);
    });
});
