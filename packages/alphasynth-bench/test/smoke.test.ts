import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { describe, expect, it } from 'vitest';

describe('bench workspace', () => {
    it('resolves alphasynth source and constructs a Synthesizer', () => {
        const synth = new Synthesizer(44100);
        expect(synth).toBeInstanceOf(Synthesizer);
    });
});
