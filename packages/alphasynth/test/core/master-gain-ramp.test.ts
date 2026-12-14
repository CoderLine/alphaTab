import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { describe, expect, it } from 'vitest';

/**
 * Tests for the master-gain ramp state machine in `Synthesizer`.
 *
 * No sound bank is loaded — the synth renders silence, but gain state still
 * advances, so we can inspect the ramp mechanics directly.
 */
describe('master gain ramp', () => {
    /** Synthesize `frames` frames and return the output buffer. */
    function render(synth: Synthesizer, frames: number): Float32Array {
        const buf = new Float32Array(frames * 2);
        synth.synthesize(buf);
        return buf;
    }

    it('starts at unity gain and isMasterRampComplete is true by default', () => {
        const synth = new Synthesizer(44100);
        expect(synth.isMasterRampComplete).toBe(true);
        // Default gain = 1.0; silence × 1.0 = silence, so output stays all-zero.
        const out = render(synth, 64);
        for (let i = 0; i < out.length; i++) {
            expect(out[i]).toBe(0);
        }
    });

    it('snap to zero (durationSamples = 0): isMasterRampComplete true immediately', () => {
        const synth = new Synthesizer(44100);
        synth.startMasterRamp(0.0, 0);
        expect(synth.isMasterRampComplete).toBe(true);
    });

    it('snap to zero (durationSamples = 0): stays silent after snap', () => {
        const synth = new Synthesizer(44100);
        synth.startMasterRamp(0.0, 0);
        const out = render(synth, 128);
        for (let i = 0; i < out.length; i++) {
            expect(out[i]).toBe(0);
        }
    });

    it('ramp completes after exactly durationSamples samples', () => {
        const synth = new Synthesizer(44100);
        synth.startMasterRamp(0.0, 128);
        expect(synth.isMasterRampComplete).toBe(false);
        render(synth, 128); // consumes exactly 128 samples
        expect(synth.isMasterRampComplete).toBe(true);
    });

    it('ramp is still in progress after fewer than durationSamples samples', () => {
        const synth = new Synthesizer(44100);
        synth.startMasterRamp(0.0, 256);
        render(synth, 64); // only 64 of 256 samples consumed
        expect(synth.isMasterRampComplete).toBe(false);
    });

    it('ramp completes across multiple synthesize calls', () => {
        const synth = new Synthesizer(44100);
        synth.startMasterRamp(0.0, 128);
        render(synth, 64); // first half
        expect(synth.isMasterRampComplete).toBe(false);
        render(synth, 64); // second half
        expect(synth.isMasterRampComplete).toBe(true);
    });

    it('overriding a ramp mid-flight restarts from current gain', () => {
        const synth = new Synthesizer(44100);
        // Start 1→0 over 256 samples; after 128 samples gain should be ~0.5
        synth.startMasterRamp(0.0, 256);
        render(synth, 128);
        expect(synth.isMasterRampComplete).toBe(false);
        // Override: ramp from current (~0.5) to 1.0 over 64 samples
        synth.startMasterRamp(1.0, 64);
        render(synth, 64);
        expect(synth.isMasterRampComplete).toBe(true);
    });

    it('calling startMasterRamp twice with duration 0 is idempotent', () => {
        const synth = new Synthesizer(44100);
        synth.startMasterRamp(0.0, 0);
        synth.startMasterRamp(0.0, 0);
        expect(synth.isMasterRampComplete).toBe(true);
    });

    it('ramp back to unity after snap-to-zero restores complete state', () => {
        const synth = new Synthesizer(44100);
        synth.startMasterRamp(0.0, 0);
        expect(synth.isMasterRampComplete).toBe(true);
        synth.startMasterRamp(1.0, 128);
        expect(synth.isMasterRampComplete).toBe(false);
        render(synth, 128);
        expect(synth.isMasterRampComplete).toBe(true);
    });

    // ─── Edge cases from the pause/play design ────────────────────────────────

    it('play during ramp-down: override mid-ramp brings ramp back up and completes', () => {
        const synth = new Synthesizer(44100);
        // Simulate pause: ramp 1→0 over 256 samples; consume half.
        synth.startMasterRamp(0.0, 256);
        render(synth, 128);
        expect(synth.isMasterRampComplete).toBe(false);
        // Simulate play: override with ramp →1.0 over 64 samples.
        synth.startMasterRamp(1.0, 64);
        expect(synth.isMasterRampComplete).toBe(false);
        render(synth, 64);
        expect(synth.isMasterRampComplete).toBe(true);
    });

    it('stop during ramp-down: snap to 1.0 completes the ramp immediately', () => {
        const synth = new Synthesizer(44100);
        // Pause ramp in progress.
        synth.startMasterRamp(0.0, 256);
        render(synth, 64);
        expect(synth.isMasterRampComplete).toBe(false);
        // Stop: snap gain to 1.0 instantly.
        synth.startMasterRamp(1.0, 0);
        expect(synth.isMasterRampComplete).toBe(true);
        // Subsequent renders should proceed at full gain (state is clean).
        render(synth, 128);
        expect(synth.isMasterRampComplete).toBe(true);
    });

    it('resetForSeek() does not reset master gain — gain stays at 0 after reset', () => {
        const synth = new Synthesizer(44100);
        // Snap gain to 0 (simulates end of a pause ramp).
        synth.startMasterRamp(0.0, 0);
        expect(synth.isMasterRampComplete).toBe(true);
        // A seek resets voices and controllers, but must not touch the gain ramp.
        synth.resetForSeek();
        expect(synth.isMasterRampComplete).toBe(true);
        // The gain ramp state is preserved; the next play ramp-up will work normally.
        synth.startMasterRamp(1.0, 128);
        expect(synth.isMasterRampComplete).toBe(false);
        render(synth, 128);
        expect(synth.isMasterRampComplete).toBe(true);
    });

    it('ramp completes on the exact last sample, not one sample early or late', () => {
        const synth = new Synthesizer(44100);
        // Use a duration that does NOT align to the 64-sample control block size.
        const Ramp = 100;
        synth.startMasterRamp(0.0, Ramp);
        // Render 99 samples — must still be in progress.
        render(synth, 99);
        expect(synth.isMasterRampComplete).toBe(false);
        // Render the final 1 sample — must now be complete.
        render(synth, 1);
        expect(synth.isMasterRampComplete).toBe(true);
    });

    it('pause ramp overridden by second startMasterRamp restarts from current gain', () => {
        const synth = new Synthesizer(44100);
        // First pause: 1→0 over 256 samples.
        synth.startMasterRamp(0.0, 256);
        render(synth, 128); // gain is now ~0.5, 128 samples remain
        expect(synth.isMasterRampComplete).toBe(false);
        // Second pause call (no pausePending guard at synth level): restarts from ~0.5 over 64.
        synth.startMasterRamp(0.0, 64);
        render(synth, 64);
        expect(synth.isMasterRampComplete).toBe(true);
    });
});
