import type { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { A4VolEnvHelpers } from 'test/core/audit/A4VolEnvHelpers';
import { describe, expect, it } from 'vitest';

/**
 * The left output level and the active voices after 4000 frames of a looped DC sample with the default
 * 1 ms release, when every released voice has ended.
 * @internal
 */
class RepeatedKeyResult {
    public level: number = 0;
    public voices: number = 0;

    public static render(prepare: (s: Synthesizer) => void): RepeatedKeyResult {
        const s = A4VolEnvHelpers.synth(A4VolEnvHelpers.dcBank([]), 44100);
        s.setReverbType(-1);
        s.setChorusType(-1);
        prepare(s);
        const left = A4VolEnvHelpers.left(s, 4000);
        const result = new RepeatedKeyResult();
        result.level = left[3999];
        result.voices = s.activeVoiceCount;
        return result;
    }
}

describe('repeated keys (GS ASSIGN MODE LIMITED-MULTI, SC-8850 OM p.238)', () => {
    it('a note-on of a held key releases the earlier voice', () => {
        const once = RepeatedKeyResult.render(s => s.noteOn(0, 60, 127));
        const fiveTimes = RepeatedKeyResult.render(s => {
            for (let i = 0; i < 5; i++) {
                s.noteOn(0, 60, 127);
            }
        });
        expect(fiveTimes.voices).toBe(1);
        expect(fiveTimes.level).toBeCloseTo(once.level, 6);
    });

    it('a held sustain pedal keeps the earlier voice sounding', () => {
        const once = RepeatedKeyResult.render(s => {
            s.controlChange(0, 64, 127);
            s.noteOn(0, 60, 127);
        });
        const twice = RepeatedKeyResult.render(s => {
            s.controlChange(0, 64, 127);
            s.noteOn(0, 60, 127);
            s.noteOn(0, 60, 127);
        });
        expect(twice.voices).toBe(2);
        expect(twice.level).toBeCloseTo(2 * once.level, 6);
    });

    it('the same key on another channel and another key on the channel keep sounding', () => {
        const result = RepeatedKeyResult.render(s => {
            s.noteOn(0, 60, 127);
            s.noteOn(1, 60, 127);
            s.noteOn(0, 62, 127);
        });
        expect(result.voices).toBe(3);
    });
});
