import type { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { A4VolEnvHelpers } from 'test/core/audit/A4VolEnvHelpers';
import { describe, expect, it } from 'vitest';

/**
 * A held note of a looped DC sample on channel 0: its output is constant, so every step between two
 * samples comes from a change of the mixer.
 * @internal
 */
class HeldNote {
    readonly synth: Synthesizer;
    /** The output of the note before any change. */
    readonly level: number;
    /** The last rendered sample. */
    last: number;

    constructor() {
        this.synth = A4VolEnvHelpers.synth(A4VolEnvHelpers.dcBank([]), 44100);
        this.synth.setReverbType(-1);
        this.synth.setChorusType(-1);
        this.synth.noteOn(0, 60, 127);
        this.level = A4VolEnvHelpers.left(this.synth, 4096)[4095];
        this.last = this.level;
    }

    /** Renders 256 samples and returns the largest step between two of them, relative to {@link level}. */
    largestStep(): number {
        let step = 0;
        const left = A4VolEnvHelpers.left(this.synth, 256);
        for (let i = 0; i < left.length; i++) {
            step = Math.max(step, Math.abs(left[i] - this.last));
            this.last = left[i];
        }
        return step / this.level;
    }
}

/** A change glides over one block of 64 samples: 1/64 = 1.6 % of the level per sample. */
describe('mixer changes while a note sounds', () => {
    it('mute and unmute glide', () => {
        const note = new HeldNote();
        note.synth.setMute(0, true);
        expect(note.largestStep()).toBeLessThan(0.02);
        expect(note.last).toBe(0);
        expect(note.largestStep()).toBe(0);
        note.synth.setMute(0, false);
        expect(note.largestStep()).toBeLessThan(0.02);
        expect(note.last).toBeCloseTo(note.level, 6);
    });

    it('solo of another channel and its end glide', () => {
        const note = new HeldNote();
        note.synth.setSolo(1, true);
        expect(note.largestStep()).toBeLessThan(0.02);
        expect(note.last).toBe(0);
        note.synth.setSolo(1, false);
        expect(note.largestStep()).toBeLessThan(0.02);
        expect(note.last).toBeCloseTo(note.level, 6);
    });

    it('master volume glides down and up', () => {
        const note = new HeldNote();
        note.synth.setMasterVolume(0);
        expect(note.largestStep()).toBeLessThan(0.02);
        expect(note.last).toBe(0);
        note.synth.setMasterVolume(16383);
        expect(note.largestStep()).toBeLessThan(0.02);
        expect(note.last).toBeCloseTo(note.level, 6);
    });

    it('playback starts at the master volume set after a stop', () => {
        const note = new HeldNote();
        note.synth.resetForSeek();
        note.synth.setMasterVolume(0);
        note.synth.noteOn(0, 60, 127);
        expect(A4VolEnvHelpers.left(note.synth, 256).every(s => s === 0)).toBe(true);
    });

    it('a note started on a muted channel is silent from its first sample', () => {
        const synth = A4VolEnvHelpers.synth(A4VolEnvHelpers.dcBank([]), 44100);
        synth.setMute(0, true);
        synth.noteOn(0, 60, 127);
        expect(A4VolEnvHelpers.left(synth, 256).every(s => s === 0)).toBe(true);
    });
});
