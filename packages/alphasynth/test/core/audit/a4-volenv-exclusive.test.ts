import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { A4VolEnvHelpers } from 'test/core/audit/A4VolEnvHelpers';
import { describe, expect, it } from 'vitest';

describe('A4 gaps — exclusive class termination (SF2 2.04 §8.1.2 gen 57)', () => {
    // §8.1.2 gen 57 p.36: "when this note is initiated, any other sounding note with the same exclusive
    // class value should be rapidly terminated." Zones started by the same key-on are not "other notes";
    // FluidSynth skips the same note-on id (fluid_synth.c:5480-5485), SpessaSynth skips voices that have
    // not rendered yet (note_on.ts:244-257).
    it('[SPEC-402] two zones of one key-on sharing exclusive class 1 both sound', () => {
        const bank = A4VolEnvHelpers.layeredDcBank(
            [
                [57, 1, 17, -500],
                [57, 1, 17, 500]
            ],
            [0, 0],
            [127, 127]
        );
        const s = A4VolEnvHelpers.synth(bank, 44100);
        s.noteOn(0, 60, 127);
        const out = new Float32Array(8000);
        s.synthesize(out);
        expect(s.activeVoiceCount).toBe(2);
        expect(Math.abs(out[7000])).toBeGreaterThan(0.1 * SynthConstants.OutputGain);
        expect(Math.abs(out[7001])).toBeGreaterThan(0.1 * SynthConstants.OutputGain);
    });

    // "Rapidly terminated" — FluidSynth sets release to −2000 tc (0.315 s per 96 dB, fluid_voice.c:1404),
    // SpessaSynth −2320 tc (0.262 s, voice.ts:21). Both fade the old voice instead of cutting it.
    it('[SPEC-403] the terminated voice fades out (≤ 3 dB drop after 1 ms, −10…−25 dB after 50 ms) instead of a hard cut', () => {
        const sr = 44100;
        const bank = A4VolEnvHelpers.layeredDcBank(
            [
                [57, 1, 17, -500],
                [57, 1, 17, 500]
            ],
            [0, 62],
            [61, 127]
        );
        const s = A4VolEnvHelpers.synth(bank, sr);
        s.noteOn(0, 60, 127);
        const before = A4VolEnvHelpers.left(s, 4000);
        const pre = Math.abs(before[3999]);
        s.noteOn(0, 62, 127);
        const after = A4VolEnvHelpers.left(s, 4000);
        // FluidSynth: 96 dB / 0.315 s → −0.30 dB at 1 ms, −15.2 dB at 50 ms; SpessaSynth −0.37 / −18.3 dB.
        expect(A4VolEnvHelpers.db(after, pre, 44)).toBeGreaterThan(-3);
        const at50 = A4VolEnvHelpers.db(after, pre, Math.round(0.05 * sr));
        expect(at50).toBeLessThan(-10);
        expect(at50).toBeGreaterThan(-25);
    });
});
