import { Sf2SoundBank } from '@coderline/alphasynth/core/soundfont/Sf2SoundBank';
import { Sf2Builder } from 'test/test-helpers/Sf2Builder';
import { describe, expect, it } from 'vitest';

/** @internal */
class HydraGapHelpers {
    static twoPresetBank(): Sf2Builder {
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(1000, 50) });
        const inst = b.addInstrument('Inst');
        inst.addZone().sampleId(s);
        b.addPreset('first', 0, 0).addZone().instrument(inst.index);
        b.addPreset('second', 1, 0).addZone().instrument(inst.index);
        return b;
    }

    /** Expects load to reject with an Error that is not an incidental TypeError/RangeError. */
    static expectStructuralReject(buffer: ArrayBuffer): void {
        let error: Error | null = null;
        try {
            Sf2SoundBank.load(buffer);
        } catch (e) {
            error = e as Error;
        }
        expect(error).not.toBeNull();
        expect(error instanceof TypeError).toBe(false);
        expect(error instanceof RangeError).toBe(false);
    }
}

describe('A1 gaps — hydra structural validation', () => {
    it('[SPEC-106] of two presets with identical wBank/wPreset the first one is active', () => {
        // SF2 §7.2 p.21: "the first occurring preset in the PHDR chunk is the active preset".
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(1000, 50) });
        const inst = b.addInstrument('Inst');
        inst.addZone().sampleId(s);
        b.addPreset('first', 5, 0).addZone().instrument(inst.index);
        b.addPreset('second', 5, 0).addZone().instrument(inst.index);
        expect(Sf2SoundBank.load(b.toArrayBuffer()).findPreset(0, 5)?.name).toBe('first');
    });

    it('[SPEC-109] a file without ifil is rejected', () => {
        // SF2 §5.1 p.16: "If the ifil sub-chunk is missing, or its size is not four bytes, the file should be rejected".
        HydraGapHelpers.expectStructuralReject(HydraGapHelpers.twoPresetBank().omitChunk('ifil').toArrayBuffer());
    });

    it('[SPEC-109] a file missing a mandatory hydra chunk is rejected', () => {
        // SF2 §7.2–§7.10: "If the PHDR [PBAG, …, SHDR] sub-chunk is missing … the file should be rejected as structurally unsound."
        for (const id of ['phdr', 'pbag', 'pgen', 'inst', 'igen', 'shdr']) {
            HydraGapHelpers.expectStructuralReject(HydraGapHelpers.twoPresetBank().omitChunk(id).toArrayBuffer());
        }
    });

    it('[SPEC-109] non-monotonic preset bag indices are rejected', () => {
        // SF2 §7.2 p.22: "If the preset bag indices are non-monotonic … the file is structurally defective and should be rejected".
        const bytes = HydraGapHelpers.twoPresetBank().toUint8Array();
        const phdr = Sf2Builder.findChunkData(bytes, 'phdr');
        const view = new DataView(bytes.buffer);
        view.setUint16(phdr + 24, 1, true); // preset 0 → bag 1
        view.setUint16(phdr + 38 + 24, 0, true); // preset 1 → bag 0
        HydraGapHelpers.expectStructuralReject(bytes.buffer as ArrayBuffer);
    });

    it('[SPEC-109] a sampleID equal to the terminal EOS index is rejected', () => {
        // SF2 §7.9 p.28: "If the sampleID generator value is equal to or greater than the terminal sampleID,
        // the file should be rejected as structurally unsound."
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(1000, 50) });
        b.addSimplePreset('ToEOS', 0, 0, s + 1);
        HydraGapHelpers.expectStructuralReject(b.toArrayBuffer());
    });

    it('[SPEC-109] a phdr chunk whose size is not a multiple of 38 is rejected', () => {
        // SF2 §7.2 p.22: "… or its size is not a multiple of 38 bytes, the file should be rejected as structurally unsound."
        const bytes = HydraGapHelpers.twoPresetBank().toUint8Array();
        const phdr = Sf2Builder.findChunkData(bytes, 'phdr');
        const view = new DataView(bytes.buffer);
        view.setUint32(phdr - 4, 3 * 38 - 2, true); // shrink ckSize; the 2 trailing bytes become an unknown pseudo-chunk
        HydraGapHelpers.expectStructuralReject(bytes.buffer as ArrayBuffer);
    });

    it('[SPEC-109] a preset with no zones is ignored rather than registered as a silent preset', () => {
        // SF2 §7.2 p.22: "All presets except the terminal preset must have at least one zone; any preset with no zones should be ignored."
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(1000, 50) });
        b.addInstrument('Inst').addZone().sampleId(s);
        b.addPreset('Empty', 7, 0);
        b.addPreset('Full', 0, 0).addZone().instrument(0);
        const bank = Sf2SoundBank.load(b.toArrayBuffer());
        expect(bank.findPreset(0, 7)).toBeNull();
        expect(bank.getAllPresets().length).toBe(1);
    });
});
