import type { IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import { Sf2SoundBank } from '@coderline/alphasynth/core/soundfont/Sf2SoundBank';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { Sf2Builder } from 'test/test-helpers/Sf2Builder';
import { describe, expect, it } from 'vitest';

/** @internal */
class ShdrGapHelpers {
    static regions(buffer: ArrayBuffer): Array<IRegion> {
        const out: Array<IRegion> = [];
        Sf2SoundBank.load(buffer).findPreset(0, 0)?.findRegions(60, 100, out);
        return out;
    }

    /** Renders key 60 with full reverb/chorus sends; returns [NaN count, NaN count in the last 0.25 s, zero crossings of the left channel]. */
    static render(buffer: ArrayBuffer, frames: number): Array<number> {
        const synth = new Synthesizer();
        synth.loadSoundBank(buffer);
        synth.controlChange(0, 91, 127);
        synth.controlChange(0, 93, 127);
        synth.noteOn(0, 60, 100);
        const out = new Float32Array(frames * 2);
        synth.synthesize(out);
        let nan = 0;
        let lateNan = 0;
        let zc = 0;
        for (let i = 0; i < out.length; i++) {
            if (Number.isNaN(out[i])) {
                nan++;
                if (i >= out.length - 22050) {
                    lateNan++;
                }
            }
        }
        for (let i = 2; i < out.length; i += 2) {
            if (out[i] >= 0 !== out[i - 2] >= 0) {
                zc++;
            }
        }
        return [nan, lateNan, zc];
    }
}

describe('A1 gaps — sample header (shdr) handling', () => {
    it('[SPEC-102] byOriginalPitch 128..255 resolves to root key 60', () => {
        // SF2 §7.10 p.29: "Whenever an illegal value or a value of 255 is encountered, the value 60 should be used."
        for (const pitch of [128, 200, 254, 255]) {
            const b = new Sf2Builder();
            const s = b.addSample({ data: Sf2Builder.sine(1000, 50), originalPitch: pitch });
            b.addSimplePreset('Unpitched', 0, 0, s);
            expect(ShdrGapHelpers.regions(b.toArrayBuffer())[0].rootKey).toBe(60);
        }
    });

    it('[SPEC-107] a sample with the ROM bit (bit 15) set does not sound', () => {
        // SF2 §7.10 p.29: bit 15 of sfSampleType is set if the sample is in ROM; §5.4 p.17: ROM accesses should not sound.
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.sine(1000, 50), sampleType: 0x8000 });
        b.addSimplePreset('RomBitOnly', 0, 0, s);
        expect(ShdrGapHelpers.regions(b.toArrayBuffer()).length).toBe(0);
    });
});
