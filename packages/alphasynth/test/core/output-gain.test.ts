import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { A4VolEnvHelpers } from 'test/core/audit/A4VolEnvHelpers';
import { describe, expect, it } from 'vitest';

describe('synthesizer output gain', () => {
    // A looped DC sample at half scale, played at velocity 127 with volume and expression 127 (0 cB),
    // centre pan (cos π/4 per side) and the effects off, so only the output stage scales it.
    function steadyLeft(masterVolume: number): number {
        const s = A4VolEnvHelpers.synth(A4VolEnvHelpers.dcBank([]), 44100);
        s.setReverbType(-1);
        s.setChorusType(-1);
        s.setMasterVolume(masterVolume);
        s.controlChange(0, 7, 127);
        s.noteOn(0, 60, 127);
        return A4VolEnvHelpers.left(s, 4000)[3999];
    }

    it('a voice at 0 cB plays its sample at the output gain at unity master volume', () => {
        expect(steadyLeft(16383)).toBeCloseTo(0.5 * Math.SQRT1_2 * SynthConstants.OutputGain, 3);
    });

    it('the master volume scales the output linearly on top of the output gain', () => {
        expect(steadyLeft(16383 * 3) / steadyLeft(16383)).toBeCloseTo(3, 6);
        expect(steadyLeft(8192) / steadyLeft(16383)).toBeCloseTo(8192 / 16383, 6);
    });
});
