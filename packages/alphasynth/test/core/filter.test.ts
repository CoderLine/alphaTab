import { BiQuadFilter } from '@coderline/alphasynth/core/synthesis/BiQuadFilter';
import { describe, expect, it } from 'vitest';

describe('BiQuadFilterTests', () => {
    describe('BiQuadFilter', () => {
        let filter: BiQuadFilter;

        function setupEach(): void {
            filter = new BiQuadFilter();
        }

        it('bypasses when cutoff >= 0.45 * sampleRate', () => {
            setupEach();
            // 13500 abs-cents ≈ 19912 Hz; at 44100 Hz sr, 0.45*sr ≈ 19845 Hz
            filter.setup(13500, 0, 44100);
            expect(filter.isBypassed).toBe(true);
            const input = 0.5;
            expect(filter.processSample(input)).toBe(input);
        });

        it('is active when cutoff is well below Nyquist', () => {
            setupEach();
            // 4800 abs-cents ≈ 440 Hz; far below 0.45 * 44100
            filter.setup(4800, 0, 44100);
            expect(filter.isBypassed).toBe(false);
        });

        it('DC passes through LPF unchanged', () => {
            setupEach();
            // DC signal should accumulate to near steady state after warm-up
            filter.setup(6000, 0, 44100); // ~261 Hz cutoff
            let output = 0;
            for (let i = 0; i < 10000; i++) {
                output = filter.processSample(1.0);
            }
            expect(output).toBeCloseTo(1.0, 2);
        });

        it('high-frequency tone is attenuated above cutoff', () => {
            setupEach();
            // Cutoff at ~261 Hz, test tone at 4410 Hz (well above)
            filter.setup(6000, 0, 44100);
            const freq = 4410;
            const period = 44100 / freq;
            let rms = 0;
            for (let i = 0; i < 10000; i++) {
                const x = Math.sin((2 * Math.PI * i) / period);
                const y = filter.processSample(x);
                if (i > 5000) {
                    rms += y * y; // skip warm-up
                }
            }
            rms = Math.sqrt(rms / 5000);
            // Should be significantly attenuated vs input RMS of ~0.707
            expect(rms).toBeLessThan(0.2);
        });

        it('resonance increases Q (boosts near-cutoff frequencies)', () => {
            setupEach();
            // High resonance (960 cB = Q≈63095) vs no resonance — compare peak output near cutoff
            const freqCents = 6000; // ~261 Hz
            const tone = 8.176 * Math.pow(2, freqCents / 1200); // Hz exactly at cutoff

            const filterFlat = new BiQuadFilter();
            filterFlat.setup(freqCents, 0, 44100); // Q=1

            const filterResonant = new BiQuadFilter();
            filterResonant.setup(freqCents, 960, 44100); // very high Q

            const period = 44100 / tone;
            let rmsFlat = 0;
            let rmsRes = 0;
            for (let i = 0; i < 20000; i++) {
                const x = Math.sin((2 * Math.PI * i) / period);
                const yFlat = filterFlat.processSample(x);
                const yRes = filterResonant.processSample(x);
                if (i > 10000) {
                    rmsFlat += yFlat * yFlat;
                    rmsRes += yRes * yRes;
                }
            }
            // Resonant filter should pass (or boost) more energy near cutoff
            expect(rmsRes).toBeGreaterThan(rmsFlat);
        });

        it('resets state on setup (no transient from previous note)', () => {
            setupEach();
            filter.setup(6000, 0, 44100);
            // Fill state
            for (let i = 0; i < 100; i++) {
                filter.processSample(1.0);
            }

            // Re-setup should clear z1/z2
            filter.setup(6000, 0, 44100);
            const firstOut = filter.processSample(0.0);
            expect(firstOut).toBeCloseTo(0.0, 10);
        });

        it('passes all frequencies unchanged when bypassed', () => {
            setupEach();
            filter.setup(13500, 0, 44100); // bypassed
            for (let i = 0; i < 100; i++) {
                const x = Math.random() * 2 - 1;
                expect(filter.processSample(x)).toBe(x);
            }
        });

        it('is active just below the 0.45×sampleRate bypass threshold', () => {
            setupEach();
            // 0.45 × 44100 = 19845 Hz. At abs-cents c: f = 8.176 × 2^(c/1200).
            // Solving for f = 19844 Hz → c ≈ 13493 cents (strictly below threshold).
            filter.setup(13490, 0, 44100);
            expect(filter.isBypassed).toBe(false);
        });
    });

    describe('BiQuadFilter.updateCoefficients', () => {
        const Sr = 44100;

        it('produces the same bypass state as setup for same cutoff', () => {
            const f1 = new BiQuadFilter();
            const f2 = new BiQuadFilter();
            f1.setup(13500, 0, Sr); // open — should bypass at 44100
            f2.setup(1000, 0, Sr); // low — active
            f2.updateCoefficients(13500, 0, Sr);
            expect(f1.isBypassed).toBe(true);
            expect(f2.isBypassed).toBe(true);
        });

        it('activates filter when cutoff moves below bypass threshold', () => {
            const f = new BiQuadFilter();
            f.setup(13500, 0, Sr); // starts bypassed
            f.updateCoefficients(5000, 0, Sr); // move to audible range
            expect(f.isBypassed).toBe(false);
        });

        it('does NOT reset state (unlike setup): ongoing filter response is preserved', () => {
            const f = new BiQuadFilter();
            // Prime the filter with a low-pass signal so state is non-zero
            f.setup(4000, 0, Sr);
            for (let i = 0; i < 100; i++) {
                f.processSample(1.0);
            }

            // Grab a reference sample at steady state
            const refSample = f.processSample(1.0);

            // updateCoefficients with the same params must not zero state
            f.updateCoefficients(4000, 0, Sr);
            const afterUpdate = f.processSample(1.0);

            // If state were reset, the next output would be ≈ b0n * 1.0 (far from steady state).
            // With preserved state, output should remain close to the reference.
            expect(Math.abs(afterUpdate - refSample)).toBeLessThan(0.01);
        });

        it('a cutoff falling below the bypass threshold continues the waveform, also after an earlier filtered stretch', () => {
            const f = new BiQuadFilter();
            f.setup(5000, 0, Sr);
            for (let i = 0; i < 64; i++) {
                f.processSample(-0.8);
            }
            f.updateCoefficients(13500, 0, Sr);
            for (let i = 0; i < 128; i++) {
                expect(f.processSample(0.5)).toBe(0.5);
            }
            f.updateCoefficients(5000, 0, Sr);
            for (let i = 0; i < 64; i++) {
                expect(f.processSample(0.5)).toBeCloseTo(0.5, 9);
            }
        });

        it('setup DOES reset state (sanity check for the above)', () => {
            const f = new BiQuadFilter();
            f.setup(4000, 0, Sr);
            for (let i = 0; i < 100; i++) {
                f.processSample(1.0);
            }
            const steadyState = f.processSample(1.0);

            // Re-setup resets z1/z2; first output after reset is different from steady state
            f.setup(4000, 0, Sr);
            const afterReset = f.processSample(1.0);
            expect(Math.abs(afterReset - steadyState)).toBeGreaterThan(0.001);
        });

        it('transitions across the 45% Nyquist bypass threshold', () => {
            // Bypass condition: fc = 8.176 × 2^(cents/1200) >= sampleRate × 0.45.
            // With sampleRate=1000: threshold = 450 Hz.
            // 8.176 × 2^(6900/1200) ≈ 440 Hz → active (clearly below).
            // 8.176 × 2^(6960/1200) ≈ 456 Hz → bypassed (clearly above).
            // This exercises the bypass path documented in BiQuadFilter.computeCoefficients.
            const low = 1000;
            const fActive = new BiQuadFilter();
            const fBypassed = new BiQuadFilter();
            fActive.setup(6900, 0, low);
            fBypassed.setup(6960, 0, low);
            expect(fActive.isBypassed).toBe(false);
            expect(fBypassed.isBypassed).toBe(true);
        });
    });

    // ========================================================================
    // SF2 §8.1.3 Gen 9 (InitialFilterQ) — Q magnitude pins.
    //
    // Spec formula: Q = 10^(resonanceCB / 200). For a biquad LPF at resonance,
    // the magnitude response peaks at (or near) the cutoff frequency with an
    // amplitude approximately equal to Q (for Q > ~2). A sine at cutoff driven
    // into the filter at unit amplitude should produce a steady-state RMS of
    // ≈ Q × 0.707 (Q × input_RMS) once the transient decays.
    //
    // Existing tests only assert "resonant RMS > flat RMS" (direction only).
    // These quantify the magnitude so a broken Q conversion (e.g. Q scaled
    // by 1/200 instead of 1/200 in the exponent, or a linear-in-cB rather
    // than exponential interpretation) is caught.
    // ========================================================================

    describe('BiQuadFilter — SF2 §8.1.3 Gen 9 resonance magnitude', () => {
        const Sr = 44100;

        /** Feed a sine at exact cutoff, return steady-state RMS (after warm-up). */
        function steadyStateRmsAtCutoff(cutoffCents: number, qCB: number): number {
            const f = new BiQuadFilter();
            f.setup(cutoffCents, qCB, Sr);
            const fc = 8.176 * Math.pow(2, cutoffCents / 1200);
            const period = Sr / fc;
            const warmup = 30000;
            const measure = 30000;
            let sumSq = 0;
            for (let i = 0; i < warmup + measure; i++) {
                const x = Math.sin((2 * Math.PI * i) / period);
                const y = f.processSample(x);
                if (i >= warmup) {
                    sumSq += y * y;
                }
            }
            return Math.sqrt(sumSq / measure);
        }

        // Gain at the cutoff equals the linear Q 10^((cB / 10 - 3.01) / 20) (FluidSynth
        // fluid_iir_filter.c:62-93) times the SF2 §8.1.3 gen 9 DC reduction 10^(-cB / 400); the sine input has
        // RMS 1/sqrt(2).
        it('Q=200 cB → gain 2.23634 at cutoff (17 dB: 20 dB minus 3.01 dB, DC reduced by 10 dB)', () => {
            const rms = steadyStateRmsAtCutoff(4800, 200);
            expect(rms).toBeCloseTo(2.23634 * Math.SQRT1_2, 2);
        });

        it('Q=100 cB → gain 1.25624 at cutoff', () => {
            const rms = steadyStateRmsAtCutoff(4800, 100);
            expect(rms).toBeCloseTo(1.25624 * Math.SQRT1_2, 2);
        });

        it('[SPEC-1405] Q=0 cB → Butterworth: -3.01 dB at cutoff, no resonance hump', () => {
            const rms = steadyStateRmsAtCutoff(4800, 0);
            expect(rms).toBeCloseTo(0.5, 2);
            // Half the cutoff: |H| = 1/sqrt(1 + 0.5^4) = 0.9701 for a 2-pole Butterworth, below 1: no peak.
            const f = new BiQuadFilter();
            f.setup(4800, 0, Sr);
            const half = (8.176 * Math.pow(2, 4800 / 1200)) / 2;
            let sumSq = 0;
            for (let i = 0; i < 60000; i++) {
                const y = f.processSample(Math.sin((2 * Math.PI * half * i) / Sr));
                if (i >= 30000) {
                    sumSq += y * y;
                }
            }
            expect(Math.sqrt(sumSq / 30000)).toBeCloseTo(0.9701 * Math.SQRT1_2, 2);
        });

        it('Q=40 cB → gain 0.89021 at cutoff', () => {
            const rms = steadyStateRmsAtCutoff(4800, 40);
            expect(rms).toBeCloseTo(0.89021 * Math.SQRT1_2, 2);
        });

        it('[SPEC-1405] Q=700 cB (70 dB request) resolves a peak of 66.99 dB at a 1 kHz cutoff', () => {
            const f = new BiQuadFilter();
            const cents = Math.round(1200 * Math.log2(1000 / 8.176));
            f.setup(cents, 700, Sr);
            const fc = 8.176 * Math.pow(2, cents / 1200);
            let peak = 0;
            for (let i = 0; i < 300000; i++) {
                const y = f.processSample(Math.sin((2 * Math.PI * fc * i) / Sr));
                if (i > 200000) {
                    peak = Math.max(peak, Math.abs(y));
                }
            }
            // 10^(66.99/20) = 2233.9 times the DC reduction 10^(-70/40) = 0.017783 -> 39.727
            // (bilinear warping at fc/fs = 0.023 stays within 1 %)
            expect(peak / 39.727).toBeGreaterThan(0.98);
            expect(peak / 39.727).toBeLessThan(1.02);
        });
    });

    // ========================================================================
    // BiQuadFilter — low-cutoff floor (FluidSynth / SpessaSynth parity)
    // ========================================================================
    //
    // FluidSynth `fluid_iir_filter_impl.cpp:338-341`: `else if (fres < 5.f) { fres = 5.f; }`
    // SpessaSynth `lowpass_filter.ts` caches coefficients starting at 1500 cents
    // (≈ 19.4 Hz) and silently floors sub-1500-cent cutoffs via `(cents | 0)` cache-key.
    //
    // The floor is 5 Hz at every sample rate; cutoffs above it are not quantised.
    describe('BiQuadFilter — low-cutoff floor (FluidSynth parity)', () => {
        const Sr = 44100;
        // 5 Hz = 1200 × log2(5 / 8.176) = -852.4 abs cents.

        it('cutoff below floor (cents=-2000, ≈2.6 Hz) clamps: identical output to cents=-1000 (≈4.6 Hz)', () => {
            // Both below the 5 Hz floor → both clamp to the same fc → identical coefficients.
            const f1 = new BiQuadFilter();
            const f2 = new BiQuadFilter();
            f1.setup(-2000, 0, Sr);
            f2.setup(-1000, 0, Sr);

            // Drive both with a pink-ish pseudo-noise sequence; outputs must match sample-for-sample.
            let maxDiff = 0;
            for (let i = 0; i < 500; i++) {
                const x = (i * 0x41c64e6d + 12345) & 0xffff;
                const xf = (x / 0x8000 - 1) * 0.5;
                const y1 = f1.processSample(xf);
                const y2 = f2.processSample(xf);
                maxDiff = Math.max(maxDiff, Math.abs(y1 - y2));
            }
            expect(maxDiff).toBeLessThan(1e-9);
        });

        it('cutoff above floor (cents=-600, ≈5.7 Hz) is not clamped: differs from a clamped cutoff', () => {
            const fPass = new BiQuadFilter();
            const fClamped = new BiQuadFilter();
            fPass.setup(-600, 0, Sr);
            fClamped.setup(-2000, 0, Sr);
            let maxDiff = 0;
            for (let i = 0; i < 20000; i++) {
                const x = i === 0 ? 1.0 : 0.0;
                maxDiff = Math.max(maxDiff, Math.abs(fPass.processSample(x) - fClamped.processSample(x)));
            }
            expect(maxDiff).toBeGreaterThan(1e-7);
        });

        it('low-cutoff clamp keeps filter stable (no NaN/Inf, bounded output) over 2000 samples of pseudo-noise', () => {
            const f = new BiQuadFilter();
            f.setup(-5000, 0, Sr); // 0.255 Hz nominal — massively below floor, clamped.
            let maxAbs = 0;
            for (let i = 0; i < 2000; i++) {
                const x = (i * 0x41c64e6d + 12345) & 0xffff;
                const y = f.processSample((x / 0x8000 - 1) * 0.5);
                expect(Number.isFinite(y)).toBe(true);
                maxAbs = Math.max(maxAbs, Math.abs(y));
            }
            expect(maxAbs).toBeLessThan(10);
        });

        it('at the 5 Hz floor DC passes through: unity DC gain of a low-pass', () => {
            const f = new BiQuadFilter();
            f.setup(-3000, 0, Sr); // fc ≈ 0.7 Hz → clamped to 5 Hz.

            let out = 0;
            for (let i = 0; i < 200000; i++) {
                out = f.processSample(1.0);
            }
            expect(out).toBeCloseTo(1.0, 1);
            expect(Number.isFinite(out)).toBe(true);
        });
    });
});
