import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { AuditRender } from 'test/test-helpers/AuditRender';
import { describe, expect, it } from 'vitest';

/**
 * Renders notes through a real `Synthesizer` and measures pitch with analysis code independent of the engine.
 * The bank plays a 440 Hz sine at key 69 with default ±2 semitone bend range.
 *
 * @internal
 */
class NoteBendHelpers {
    static readonly SampleRate: number = 44100;

    static createSynth(): Synthesizer {
        const synth = new Synthesizer(NoteBendHelpers.SampleRate);
        synth.loadSoundBank(AuditRender.buildBank({}));
        return synth;
    }

    static render(synth: Synthesizer, frames: number): Float32Array {
        const mono = new Float32Array(frames);
        const out = new Float32Array(AuditRender.BlockFrames * 2);
        for (let pos = 0; pos < frames; pos += AuditRender.BlockFrames) {
            synth.synthesize(out);
            const n = Math.min(AuditRender.BlockFrames, frames - pos);
            for (let i = 0; i < n; i++) {
                mono[pos + i] = out[i * 2];
            }
        }
        return mono;
    }

    /** Equal-tempered frequency of `cents` above `hz`, typed independently of the engine tables. */
    static shifted(hz: number, cents: number): number {
        return hz * Math.pow(2, cents / 1200);
    }

    static hz(x: Float32Array): number {
        return AuditRender.zeroCrossingHz(x, NoteBendHelpers.SampleRate, 4000);
    }
}

describe('per-note pitch bend', () => {
    it('bends a single 440 Hz note +200 cents to 493.88 Hz', () => {
        const synth = NoteBendHelpers.createSynth();
        synth.noteBend(0, 69, 16384);
        synth.noteOn(0, 69, 127);
        const hz = NoteBendHelpers.hz(NoteBendHelpers.render(synth, 22050));
        expect(hz).toBeGreaterThan(493.88 * 0.99);
        expect(hz).toBeLessThan(493.88 * 1.01);
        expect(NoteBendHelpers.shifted(440, 200)).toBeCloseTo(493.883, 3);
    });

    it('bends a sounding note by half the range (+100 cents = 466.16 Hz) and back', () => {
        const synth = NoteBendHelpers.createSynth();
        synth.noteOn(0, 69, 127);
        const before = NoteBendHelpers.hz(NoteBendHelpers.render(synth, 22050));
        synth.noteBend(0, 69, 12288);
        const bent = NoteBendHelpers.hz(NoteBendHelpers.render(synth, 22050));
        synth.noteBend(0, 69, 8192);
        const after = NoteBendHelpers.hz(NoteBendHelpers.render(synth, 22050));
        expect(before).toBeGreaterThan(440 * 0.99);
        expect(before).toBeLessThan(440 * 1.01);
        expect(bent).toBeGreaterThan(466.16 * 0.99);
        expect(bent).toBeLessThan(466.16 * 1.01);
        expect(after).toBeGreaterThan(440 * 0.99);
        expect(after).toBeLessThan(440 * 1.01);
    });

    it('bends only the addressed key when two notes sound on one channel', () => {
        const synth = NoteBendHelpers.createSynth();
        synth.noteOn(0, 69, 127);
        synth.noteOn(0, 76, 127);
        synth.noteBend(0, 69, 16384);
        const x = NoteBendHelpers.render(synth, 22050);
        const from = 4000;
        const to = 22050;
        const sr = NoteBendHelpers.SampleRate;
        const bentKey = AuditRender.dftMagnitude(x, sr, 493.88, from, to);
        const bentKeyOld = AuditRender.dftMagnitude(x, sr, 440, from, to);
        const otherKey = AuditRender.dftMagnitude(x, sr, 659.26, from, to);
        const otherKeyBent = AuditRender.dftMagnitude(x, sr, NoteBendHelpers.shifted(659.26, 200), from, to);
        expect(bentKey).toBeGreaterThan(10 * bentKeyOld);
        expect(otherKey).toBeGreaterThan(10 * otherKeyBent);

        const ref = NoteBendHelpers.createSynth();
        ref.noteOn(0, 76, 127);
        const refMagnitude = AuditRender.dftMagnitude(NoteBendHelpers.render(ref, 22050), sr, 659.26, from, to);
        expect(otherKey).toBeGreaterThan(refMagnitude * 0.9);
        expect(otherKey).toBeLessThan(refMagnitude * 1.1);
    });

    it('adds to the channel pitch bend', () => {
        const synth = NoteBendHelpers.createSynth();
        synth.pitchBend(0, 12288);
        synth.noteOn(0, 69, 127);
        synth.noteBend(0, 69, 12288);
        const hz = NoteBendHelpers.hz(NoteBendHelpers.render(synth, 22050));
        expect(hz).toBeGreaterThan(493.88 * 0.99);
        expect(hz).toBeLessThan(493.88 * 1.01);
    });

    it('is cleared by note-off so the next note on the key is unbent', () => {
        const synth = NoteBendHelpers.createSynth();
        synth.noteBend(0, 69, 16384);
        synth.noteOn(0, 69, 127);
        NoteBendHelpers.render(synth, 4410);
        synth.noteOff(0, 69);
        synth.synthesize(new Float32Array(AuditRender.BlockFrames * 2));
        synth.noteOn(0, 69, 127);
        const x = NoteBendHelpers.render(synth, 22050);
        const sr = NoteBendHelpers.SampleRate;
        expect(AuditRender.dftMagnitude(x, sr, 440, 4000, 22050)).toBeGreaterThan(
            10 * AuditRender.dftMagnitude(x, sr, 493.88, 4000, 22050)
        );
    });

    it('does not bend the same key on another channel', () => {
        const synth = NoteBendHelpers.createSynth();
        synth.noteBend(1, 69, 16384);
        synth.noteOn(0, 69, 127);
        const hz = NoteBendHelpers.hz(NoteBendHelpers.render(synth, 22050));
        expect(hz).toBeGreaterThan(440 * 0.99);
        expect(hz).toBeLessThan(440 * 1.01);
    });

    it('is scaled by the channel bend range', () => {
        const synth = NoteBendHelpers.createSynth();
        synth.controlChange(0, 101, 0);
        synth.controlChange(0, 100, 0);
        synth.controlChange(0, 6, 12);
        synth.noteBend(0, 69, 16384);
        synth.noteOn(0, 69, 127);
        const hz = NoteBendHelpers.hz(NoteBendHelpers.render(synth, 22050));
        expect(hz).toBeGreaterThan(880 * 0.99);
        expect(hz).toBeLessThan(880 * 1.01);
    });
});
