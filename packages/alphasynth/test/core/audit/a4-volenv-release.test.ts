import { A4VolEnvHelpers } from 'test/core/audit/A4VolEnvHelpers';
import { describe, expect, it } from 'vitest';

describe('A4 gaps — volume envelope release and termination (SF2 2.04 §8.1.2 gen 38, §9.1.7)', () => {
    // §9.1.7 p.47-48: "When key-on occurs, a delay period begins during which the envelope value is zero
    // ... Whenever a key-off occurs, the envelope immediately enters a release phase during which the
    // value linearly ramps from the current value to zero." Key-off during the delay must stay silent.
    it('[SPEC-401] key-off during the delay phase produces no output (release from zero)', () => {
        const sr = 44100;
        const ref = A4VolEnvHelpers.refLevel(sr);
        const offs: Array<number> = [500, 2000, 8000];
        for (const off of offs) {
            const bank = A4VolEnvHelpers.dcBank([33, -2400, 38, -2400]);
            const out = A4VolEnvHelpers.renderNote(bank, sr, 60, off, 30000);
            expect(A4VolEnvHelpers.peak(out, 0, out.length) / ref).toBeLessThan(1e-5);
        }
    });

    // §9.1.7 p.48: "When 96 dB of attenuation is reached in the final gain amplifier, an abrupt jump to
    // zero gain (infinite dB of attenuation) occurs." FluidSynth ends such voices (fluid_rvoice.c:58-89
    // noise-floor check; sustain ≥ 1000 cB → env 0), SpessaSynth too (volume_envelope.ts:224-226,
    // canEndOnSilentSustain for sustain ≥ 900 cB).
    it('[SPEC-404] a held note whose decay passes 96 dB (sustain 1440 cB) goes silent and frees its voice', () => {
        const sr = 44100;
        const bank = A4VolEnvHelpers.dcBank([36, -2400, 37, 1440]);
        const s = A4VolEnvHelpers.synth(bank, sr);
        s.noteOn(0, 60, 127);
        const out = A4VolEnvHelpers.left(s, sr);
        // 96 dB of a 100 dB-per-0.25 s decay is reached at 0.24 s
        expect(A4VolEnvHelpers.peak(out, Math.round(0.3 * sr), sr)).toBe(0);
        expect(s.activeVoiceCount).toBe(0);
    });

    // §8.1.2 gen 38 p.35: release is "the time ... for a 100% change"; from −60 dB the remaining 40 dB
    // (FluidSynth: env 0.4 → 0 at 1/count, fluid_voice.c:1090-1094; SpessaSynth: × (960−600)/960,
    // volume_envelope.ts:206-207) take 0.4 / 0.375 of the release time.
    it('[SPEC-404] release from −60 dB with a 1 s release time ends the voice by 0.45 s', () => {
        const sr = 44100;
        const bank = A4VolEnvHelpers.dcBank([36, -12000, 37, 600, 38, 0]);
        const s = A4VolEnvHelpers.synth(bank, sr);
        s.noteOn(0, 60, 127);
        A4VolEnvHelpers.left(s, 4000);
        s.noteOff(0, 60);
        A4VolEnvHelpers.left(s, Math.round(0.45 * sr));
        expect(s.activeVoiceCount).toBe(0);
    });
});
