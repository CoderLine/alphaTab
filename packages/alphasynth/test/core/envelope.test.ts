import { SynthHelper } from '@coderline/alphasynth/core/core/SynthHelper';
import { EnvelopePhase } from '@coderline/alphasynth/core/core/SynthTypes';
import { Envelope, EnvelopeType } from '@coderline/alphasynth/core/synthesis/Envelope';
import { Lfo } from '@coderline/alphasynth/core/synthesis/Lfo';
import { describe, expect, it } from 'vitest';

describe('Envelope and LFO', () => {
    const Sr = 44100;

    // ========================================================================
    // Envelope (Volume) tests
    // ========================================================================

    describe('Envelope (Volume)', () => {
        let env: Envelope;

        function setupEach(): void {
            env = new Envelope(EnvelopeType.Volume);
        }

        it('returns 0 before noteOn', () => {
            setupEach();
            expect(env.value).toBe(0);
            expect(env.finished).toBe(true);
        });

        it('stays at 0 during delay phase', () => {
            setupEach();
            // delay = 0 tc = 1s = 44100 samples
            env.noteOn(0, -12000, -12000, -12000, 0, -12000, Sr);
            expect(env.currentPhase).toBe(EnvelopePhase.Delay);
            expect(env.value).toBe(0);
            env.process();
            expect(env.value).toBe(0);
        });

        it('attack reaches 1.0 at 0 timecents (1 second ≈ 44100 samples)', () => {
            setupEach();
            // attack = 0 tc = 1 s = 44100 samples, everything else instant
            env.noteOn(-32768, 0, -32768, -32768, 0, -32768, Sr);
            expect(env.currentPhase).toBe(EnvelopePhase.Attack);
            // Advance 44100 samples
            for (let i = 0; i < Sr; i++) {
                env.process();
            }
            expect(env.value).toBeCloseTo(1.0, 3);
        });

        it('attack is linear in amplitude (midpoint ≈ 0.5)', () => {
            setupEach();
            env.noteOn(-32768, 0, -32768, -32768, 0, -32768, Sr);
            // Advance half the attack duration
            for (let i = 0; i < Sr / 2; i++) {
                env.process();
            }
            expect(env.value).toBeCloseTo(0.5, 2);
        });

        // SF2 §8.1.3 Gen 34 AttackVolEnv (v2.04): attack ramps LINEARLY in amplitude
        // (= convex in dB domain, since 20·log10 of a linear 0→1 ramp curves upward).
        // FluidSynth `fluid_rvoice.c:42` confirms: "ramp linearly to max value".
        // Testing only the midpoint (0.5) could pass with many curve shapes; these
        // three points pin the linearity by forcing the curve through 0.25, 0.5, 0.75
        // at 25%, 50%, 75% of the attack duration.
        it('attack shape pinned at 25/50/75 % (linear-in-amplitude)', () => {
            setupEach();
            env.noteOn(-32768, 0, -32768, -32768, 0, -32768, Sr);
            for (let i = 0; i < Sr / 4; i++) {
                env.process();
            }
            expect(env.value).toBeCloseTo(0.25, 2);
            for (let i = 0; i < Sr / 4; i++) {
                env.process();
            }
            expect(env.value).toBeCloseTo(0.5, 2);
            for (let i = 0; i < Sr / 4; i++) {
                env.process();
            }
            expect(env.value).toBeCloseTo(0.75, 2);
        });

        it('attack convexity in dB: midpoint ≈ −6.02 dB (20·log10(0.5))', () => {
            setupEach();
            // Direct consequence of linear-in-amplitude, but expressed in dB so
            // that a broken exponential/concave attack would fail clearly.
            env.noteOn(-32768, 0, -32768, -32768, 0, -32768, Sr);
            for (let i = 0; i < Sr / 2; i++) {
                env.process();
            }
            const dB = 20 * Math.log10(env.value);
            expect(dB).toBeCloseTo(-6.02, 1);
        });

        it('transitions through all phases to sustain', () => {
            setupEach();
            // All phases very short (-12000 tc ≈ 44 samples each)
            env.noteOn(-12000, -12000, -12000, -12000, 0, -12000, Sr);
            // Run enough samples to reach sustain
            for (let i = 0; i < 1000; i++) {
                env.process();
                if (env.currentPhase === EnvelopePhase.Sustain) {
                    break;
                }
            }
            expect(env.currentPhase).toBe(EnvelopePhase.Sustain);
            expect(env.value).toBeCloseTo(1.0, 3); // sustain = 0 cB = full
        });

        it('decay reduces volume to sustain level', () => {
            setupEach();
            // decay = 0 tc = 1 s, sustain = 480 cB (-48 dB)
            env.noteOn(-32768, -32768, -32768, 0, 480, -32768, Sr);
            // After 1 second of decay, should be at 480 cB
            for (let i = 0; i < Sr; i++) {
                env.process();
            }
            expect(env.currentPhase).toBe(EnvelopePhase.Sustain);
            const expected = SynthHelper.centibelsToLinear(480);
            expect(env.value).toBeCloseTo(expected, 3);
        });

        // SF2 §8.1.3 Gen 36 DecayVolEnv: decay for the VOLUME envelope ramps
        // linearly in CENTIBEL space (→ exponential decay in linear amplitude).
        // FluidSynth applies `cb2amp(PEAK_ATTENUATION × (1 − env_val))` to a
        // linearly-decreasing env_val (fluid_rvoice.c:55).
        //
        // At 50 % of a 0→480 cB decay, cB = 240, linear amp = 10^(-240/200) ≈ 0.0631.
        // If decay were linear-in-amplitude instead, the midpoint amp would be
        // (1.0 + 10^(-480/200))/2 ≈ 0.502 — 8× louder. The test catches that class
        // of regression directly, independent of the `centibelsToLinear` lookup.
        it('decay shape is linear-in-centibels (not linear-in-amplitude)', () => {
            setupEach();
            // decay = 0 tc = 1 s, sustain target = 480 cB
            env.noteOn(-32768, -32768, -32768, 0, 480, -32768, Sr);
            // The slope is 1000 cB per decay time, so 480 cB is reached after 0.48 s and the
            // midpoint of that ramp (0.24 s) sits at 240 cB, amp ~0.0631.
            for (let i = 0; i < Math.round(0.24 * Sr); i++) {
                env.process();
            }
            const midAmp = env.value;
            const expected = Math.pow(10, -240 / 200); // ≈ 0.0631
            expect(midAmp).toBeCloseTo(expected, 3);

            // Inverse check — would fail with linear-in-amplitude decay:
            const linearInAmpMidpoint = (1.0 + Math.pow(10, -480 / 200)) / 2; // ≈ 0.502
            expect(midAmp).toBeLessThan(linearInAmpMidpoint / 2); // amp far below linear interp
        });

        it('decay quarter-point also exponential: 0.12 s into the 1000 cB/s slope, cB ≈ 120 → amp ≈ 0.251', () => {
            setupEach();
            env.noteOn(-32768, -32768, -32768, 0, 480, -32768, Sr);
            for (let i = 0; i < Math.round(0.12 * Sr); i++) {
                env.process();
            }
            const expected = Math.pow(10, -120 / 200);
            expect(env.value).toBeCloseTo(expected, 2);
        });

        // SF2 §8.1.3 Gen 37 SustainVolEnv: sustain value is an ATTENUATION in cB
        // (0 = full volume, 1000 = fully attenuated for practical purposes, 1440 = max
        // per spec). Endpoint test exists (sustain=0 → amp=1.0); these pin intermediate
        // values independently of `centibelsToLinear` lookups.
        it('sustain at 100 cB → amp ≈ 0.3162 (= 10^(−0.5))', () => {
            setupEach();
            // fast attack+decay, sustain=100 cB (−10 dB)
            env.noteOn(-32768, -32768, -32768, -32768, 100, -12000, Sr);
            for (let i = 0; i < 500; i++) {
                env.process();
            }
            expect(env.currentPhase).toBe(EnvelopePhase.Sustain);
            expect(env.value).toBeCloseTo(Math.pow(10, -100 / 200), 4);
        });

        it('sustain at 240 cB → amp ≈ 0.0631 (−24 dB)', () => {
            setupEach();
            env.noteOn(-32768, -32768, -32768, -32768, 240, -12000, Sr);
            for (let i = 0; i < 500; i++) {
                env.process();
            }
            expect(env.currentPhase).toBe(EnvelopePhase.Sustain);
            expect(env.value).toBeCloseTo(Math.pow(10, -240 / 200), 4);
        });

        it('sustain at 690 cB → amp ≈ 3.548e-4 (−69 dB)', () => {
            setupEach();
            env.noteOn(-32768, -32768, -32768, -32768, 690, -12000, Sr);
            for (let i = 0; i < 500; i++) {
                env.process();
            }
            expect(env.currentPhase).toBe(EnvelopePhase.Sustain);
            expect(env.value).toBeCloseTo(3.54813e-4, 8);
        });

        it('sustain at or beyond 710 cB ends the envelope (the jump to zero SF2 §9.1.7 places at 96 dB)', () => {
            const sustains: Array<number> = [710, 900, 960, 1440];
            for (const sustain of sustains) {
                setupEach();
                env.noteOn(-32768, -32768, -32768, -32768, sustain, -12000, Sr);
                expect(env.finished).toBe(true);
                expect(env.value).toBe(0);
            }
        });

        // SF2 §8.1.3 Gen 38 ReleaseVolEnv: release is linear-in-centibels,
        // starting from the pre-release attenuation and adding 960 cB over the
        // release duration (matching FluidSynth FLUID_PEAK_ATTENUATION = 960 cB
        // and SpessaSynth CB_SILENCE = 960 cB). Using the sustain-range maximum
        // 1440 cB as the release target makes audible decay reach silence too
        // early — you pack -144 dB into the release window instead of -96 dB,
        // and the extra -48 dB is all inaudible floor at the end.
        it('release shape is linear-in-centibels (half way ≈ 480 cB → amp ≈ 6.3e-3)', () => {
            setupEach();
            // Instant attack/hold/decay, sustain=0 (full), release = 0 tc = 1 s
            env.noteOn(-32768, -32768, -32768, -32768, 0, 0, Sr);
            // Reach sustain
            for (let i = 0; i < 500; i++) {
                env.process();
            }
            expect(env.currentPhase).toBe(EnvelopePhase.Sustain);
            env.noteOff();
            expect(env.currentPhase).toBe(EnvelopePhase.Release);
            // Advance half the release (0.5 s → cB ≈ 480 from 0+480=480)
            for (let i = 0; i < Sr / 2; i++) {
                env.process();
            }
            // 10^(-480/200) ≈ 0.00631
            const expected = Math.pow(10, -480 / 200);
            expect(env.value).toBeCloseTo(expected, 4);
        });

        it('noteOff triggers release to silence', () => {
            setupEach();
            // Fast envelope to reach sustain
            env.noteOn(-32768, -32768, -32768, -32768, 0, 0, Sr);
            for (let i = 0; i < 200; i++) {
                env.process();
            }
            expect(env.currentPhase).toBe(EnvelopePhase.Sustain);

            // release = 0 tc = 1 s
            env.noteOn(-32768, -32768, -32768, -32768, 0, 0, Sr);
            for (let i = 0; i < 200; i++) {
                env.process();
            }
            env.noteOff();
            expect(env.currentPhase).toBe(EnvelopePhase.Release);

            for (let i = 0; i < Sr; i++) {
                env.process();
            }
            expect(env.finished).toBe(true);
            expect(env.value).toBe(0);
        });

        it('finished after release completes', () => {
            setupEach();
            env.noteOn(-32768, -32768, -32768, -32768, 0, -12000, Sr);
            for (let i = 0; i < 500; i++) {
                env.process();
            }
            env.noteOff();
            for (let i = 0; i < 500; i++) {
                env.process();
            }
            expect(env.finished).toBe(true);
        });

        // The volume envelope ends at 71 dB of attenuation. Release covers 96 dB per release time
        // and decay 100 dB per decay time, so at 48 kHz with 1 s phases (0 tc) the end falls after
        // 48000 · 71/96 = 35500 release steps from full level, 48000 · 41/96 = 20500 from −30 dB,
        // and 48000 · 71/100 = 34080 decay steps towards silence.
        it('release from full level ends after 35500 steps at 48 kHz (71 dB of a 96 dB/s release)', () => {
            setupEach();
            env.noteOn(-32768, -32768, -32768, -32768, 0, 0, 48000);
            env.noteOff();
            for (let i = 0; i < 35499; i++) {
                env.process();
            }
            expect(env.finished).toBe(false);
            expect(20 * Math.log10(env.value)).toBeCloseTo(-71.0, 1);
            env.process();
            expect(env.finished).toBe(true);
            expect(env.value).toBe(0);
        });

        it('release from −30 dB sustain ends after 20500 steps at 48 kHz', () => {
            setupEach();
            env.noteOn(-32768, -32768, -32768, -32768, 300, 0, 48000);
            env.noteOff();
            for (let i = 0; i < 20499; i++) {
                env.process();
            }
            expect(env.finished).toBe(false);
            env.process();
            expect(env.finished).toBe(true);
        });

        it('decay towards silence ends after 34080 steps at 48 kHz (71 dB of a 100 dB/s decay)', () => {
            setupEach();
            env.noteOn(-32768, -32768, -32768, 0, 1440, 0, 48000);
            for (let i = 0; i < 34079; i++) {
                env.process();
            }
            expect(env.currentPhase).toBe(EnvelopePhase.Decay);
            env.process();
            expect(env.finished).toBe(true);
        });

        it('renderBlock ends the release at the same step as process', () => {
            setupEach();
            env.noteOn(-32768, -32768, -32768, -32768, 0, 0, 48000);
            env.noteOff();
            const out = new Float64Array(40000);
            env.renderBlock(out, 40000);
            expect(env.finished).toBe(true);
            expect(out[35498]).toBeGreaterThan(0);
            expect(out[35499]).toBe(0);
        });

        it('skips delay when tc <= -32768', () => {
            setupEach();
            env.noteOn(-32768, -32768, -32768, -32768, 0, -32768, Sr);
            expect(env.currentPhase).not.toBe(EnvelopePhase.Delay);
        });

        it('noteOff during attack: release starts from current amplitude (no upward jump)', () => {
            setupEach();
            // Bug regression: old code used attenCB=0 (full vol) as the release start even
            // when noteOff fired mid-attack, causing an upward amplitude jump to 1.0.
            // Fix: derive startCB from linearAmp via -200*log10(linearAmp).
            env.noteOn(-32768, 8000, -32768, -32768, 0, -12000, Sr);
            // Advance 10000 samples into a ~2.8M-sample attack; linearAmp ≈ 10000/2,827,058 (−49 dB,
            // above the 71 dB end of the volume envelope).
            for (let i = 0; i < 10000; i++) {
                env.process();
            }
            expect(env.currentPhase).toBe(EnvelopePhase.Attack);
            const levelBeforeNoteOff = env.value;
            expect(levelBeforeNoteOff).toBeGreaterThan(0);
            expect(levelBeforeNoteOff).toBeLessThan(0.01); // well below 1.0

            env.noteOff();
            expect(env.currentPhase).toBe(EnvelopePhase.Release);
            // The first release value must not jump up to ~1.0; it should remain close
            // to levelBeforeNoteOff (the round-trip through log10 and centibels table
            // introduces at most ~4-decimal-place rounding).
            expect(env.value).toBeCloseTo(levelBeforeNoteOff, 4);
        });

        it('extreme large attack TC (8000 tc ≈ 64 sec) stays in attack after a few samples', () => {
            setupEach();
            // 8000 tc = 2^(8000/1200) s ≈ 64 s × 44100 ≈ 2.8 M samples
            env.noteOn(-32768, 8000, -32768, -32768, 0, -32768, Sr);
            for (let i = 0; i < 100; i++) {
                env.process();
            }
            expect(env.currentPhase).toBe(EnvelopePhase.Attack);
            expect(Number.isFinite(env.value)).toBe(true);
            // 100 samples into a ~2.8M sample attack → amplitude very close to 0
            expect(env.value).toBeCloseTo(0, 2);
        });

        it('decay with high sustain settles exactly at sustain level (precision check)', () => {
            setupEach();
            // Fast decay (-12000 tc ≈ 44 samples) with 650 cB sustain, short of the 710 cB end.
            // Verifies the multiplication-based decay accumulation is exact at phase end.
            env.noteOn(-32768, -32768, -32768, -12000, 650, -32768, Sr);
            for (let i = 0; i < 500; i++) {
                env.process();
                if (env.currentPhase === EnvelopePhase.Sustain) {
                    break;
                }
            }
            expect(env.currentPhase).toBe(EnvelopePhase.Sustain);
            const expected = SynthHelper.centibelsToLinear(650);
            expect(env.value).toBeCloseTo(expected, 5);
        });
    });

    // ========================================================================
    // Envelope (Modulation) tests
    // ========================================================================

    describe('Envelope (Modulation)', () => {
        let env: Envelope;

        function setupEach(): void {
            env = new Envelope(EnvelopeType.Modulation);
        }

        it('sustain 0 units = full amplitude (1.0)', () => {
            setupEach();
            env.noteOn(-32768, -32768, -32768, -32768, 0, -32768, Sr);
            for (let i = 0; i < 200; i++) {
                env.process();
            }
            expect(env.currentPhase).toBe(EnvelopePhase.Sustain);
            expect(env.value).toBeCloseTo(1.0, 5);
        });

        it('sustain 1000 units = zero amplitude (0.0)', () => {
            setupEach();
            env.noteOn(-32768, -32768, -32768, -12000, 1000, -32768, Sr);
            for (let i = 0; i < 5000; i++) {
                env.process();
                if (env.currentPhase === EnvelopePhase.Sustain) {
                    break;
                }
            }
            expect(env.currentPhase).toBe(EnvelopePhase.Sustain);
            expect(env.value).toBeCloseTo(0.0, 4);
        });

        it('sustain 500 units = 0.5 amplitude', () => {
            setupEach();
            env.noteOn(-32768, -32768, -32768, -12000, 500, -32768, Sr);
            for (let i = 0; i < 5000; i++) {
                env.process();
                if (env.currentPhase === EnvelopePhase.Sustain) {
                    break;
                }
            }
            expect(env.value).toBeCloseTo(0.5, 3);
        });

        // Mod envelope decay is LINEAR-IN-AMPLITUDE, NOT linear-in-cB
        // (the vol envelope uses cB — see Envelope.ts Decay branch). The only
        // behavioural distinction between EnvelopeType.Volume and .Modulation at
        // decay time is this shape choice. If the shared Envelope class is refactored
        // and accidentally applies vol-env cB semantics to mod env, these tests catch it.
        it('decay is linear-in-amplitude: at 50 % of decay with sustain=500, amp ≈ 0.75', () => {
            setupEach();
            // delay/attack/hold instant, decay = 0 tc = 1 s, sustain = 500 (→ target 0.5).
            env.noteOn(-32768, -32768, -32768, 0, 500, -32768, Sr);
            // The slope is 100 % per decay time, so 1.0 → 0.5 takes 0.5 s; advance half of that.
            for (let i = 0; i < Sr / 4; i++) {
                env.process();
            }
            // Linear-in-amp midpoint between 1.0 and 0.5 is 0.75.
            // If decay were cB-linear (vol-env style), sustain=500 would map to
            // cB=500 → amp = 10^(-500/200) ≈ 0.0316 at the endpoint, not 0.5 — and
            // mid-decay would be amp ≈ 10^(-250/200) ≈ 0.178. Far from 0.75.
            expect(env.value).toBeCloseTo(0.75, 2);
        });

        it('decay quarter-point linear-in-amplitude: sustain=500 at 0.125 s → amp ≈ 0.875', () => {
            setupEach();
            env.noteOn(-32768, -32768, -32768, 0, 500, -32768, Sr);
            for (let i = 0; i < Sr / 8; i++) {
                env.process();
            }
            expect(env.value).toBeCloseTo(0.875, 2);
        });

        it('sustain raw 250 → target amp 0.75 (semantics: 1 − raw/1000)', () => {
            setupEach();
            // Pin the sustainRaw → target-amp mapping explicitly. 250 raw units
            // (0.1 % per unit) = 25 % of the 0-to-full-attenuation range → amp 0.75.
            env.noteOn(-32768, -32768, -32768, -12000, 250, -32768, Sr);
            for (let i = 0; i < 5000; i++) {
                env.process();
                if (env.currentPhase === EnvelopePhase.Sustain) {
                    break;
                }
            }
            expect(env.value).toBeCloseTo(1 - 250 / 1000, 3);
        });

        it('release brings level to 0', () => {
            setupEach();
            env.noteOn(-32768, -32768, -32768, -32768, 0, 0, Sr);
            for (let i = 0; i < 200; i++) {
                env.process();
            }
            env.noteOff();
            for (let i = 0; i < Sr + 100; i++) {
                env.process();
            }
            expect(env.finished).toBe(true);
            expect(env.value).toBe(0);
        });
    });

    // ========================================================================
    // Envelope — currentPhase
    // ========================================================================

    describe('Envelope — currentPhase getter used by stealScore', () => {
        it('starts in Delay or Attack phase on noteOn with short envelope', () => {
            const env = new Envelope(EnvelopeType.Volume);
            env.noteOn(-12000, -12000, -12000, -12000, 0, -12000, Sr);
            // With -12000 TC delay the envelope immediately enters attack/hold.
            env.process();
            // After first process, should not be Off.
            expect(env.finished).toBe(false);
        });

        it('enters Release phase after noteOff', () => {
            const env = new Envelope(EnvelopeType.Volume);
            env.noteOn(-12000, -12000, -12000, -12000, 0, -3000, Sr); // -3000 TC release ≈ 0.125s
            // Advance to sustain.
            for (let i = 0; i < 200; i++) {
                env.process();
            }
            env.noteOff();
            env.process();
            // Should be in Release; value should still be nonzero (release hasn't finished).
            expect(env.value).toBeGreaterThan(0);
        });
    });

    // ========================================================================
    // LFO tests
    // ========================================================================

    describe('Lfo oscillator', () => {
        let lfo: Lfo;

        function setupEach(): void {
            lfo = new Lfo();
        }

        it('returns 0 during delay period', () => {
            setupEach();
            // delay = 0 tc = 1 s = 44100 samples
            lfo.setup(0, 0, Sr);
            // First sample during delay
            expect(lfo.process()).toBe(0);
            expect(lfo.process()).toBe(0);
        });

        it('starts oscillating after delay expires', () => {
            setupEach();
            // Very short delay (-12000 tc ≈ 1 ms = 44 samples)
            lfo.setup(-12000, 0, Sr);
            let nonZero = false;
            for (let i = 0; i < 500; i++) {
                if (lfo.process() !== 0) {
                    nonZero = true;
                    break;
                }
            }
            expect(nonZero).toBe(true);
        });

        it('outputs in [-1, +1] range', () => {
            setupEach();
            lfo.setup(-32768, 0, Sr);
            let min = Infinity;
            let max = -Infinity;
            for (let i = 0; i < Sr * 2; i++) {
                const v = lfo.process();
                if (v < min) {
                    min = v;
                }
                if (v > max) {
                    max = v;
                }
            }
            expect(min).toBeGreaterThanOrEqual(-1.0 - 1e-9);
            expect(max).toBeLessThanOrEqual(1.0 + 1e-9);
        });

        it('completes a full cycle at the expected period', () => {
            setupEach();
            // At 0 abs-cents: f = 8.176 Hz; period = SR / 8.176 samples
            const freqHz = 8.176 * Math.pow(2, 0 / 1200); // ≈ 8.176 Hz
            const periodSamples = Math.round(Sr / freqHz);

            lfo.setup(-32768, 0, Sr);
            const first = lfo.process();
            // After one period the triangle wave should return close to starting value
            for (let i = 1; i < periodSamples; i++) {
                lfo.process();
            }
            const afterOneCycle = lfo.process();
            expect(afterOneCycle).toBeCloseTo(first, 1);
        });

        it('triangle wave starts at 0 and rises immediately', () => {
            setupEach();
            lfo.setup(-32768, 0, Sr);
            const v0 = lfo.process();
            const v1 = lfo.process();
            expect(v0).toBeGreaterThanOrEqual(0);
            expect(v1).toBeGreaterThan(v0); // rising from 0
        });

        it('higher frequency produces faster oscillation', () => {
            setupEach();
            // At 1200 abs-cents: f = 8.176 × 2 ≈ 16.35 Hz
            const lfoFast = new Lfo();
            lfoFast.setup(-32768, 1200, Sr);

            let crossings = 0;
            let prev = 0;
            for (let i = 0; i < Sr; i++) {
                const v = lfoFast.process();
                if (prev > 0 && v < 0) {
                    crossings++;
                }
                prev = v;
            }
            // At ~16.35 Hz, expect ~16 zero-crossings (falling) per second
            expect(crossings).toBeGreaterThan(10);
        });

        it('currentValue equals the value the next process() call will return', () => {
            setupEach();
            // process() returns the output at the current phase, then advances.
            // currentValue reads the (already advanced) phase, so it matches what
            // the NEXT process() call would return.
            lfo.setup(-32768, 0, Sr);
            // Advance 10 samples to move away from the initial zero crossing.
            for (let i = 0; i < 10; i++) {
                lfo.process();
            }
            const peeked = lfo.currentValue;
            const next = lfo.process();
            expect(next).toBeCloseTo(peeked, 10);
        });

        it('currentValue returns 0 during delay', () => {
            setupEach();
            lfo.setup(0, 0, Sr); // 0 tc = 1 sec delay
            expect(lfo.currentValue).toBe(0);
        });

        it('currentValue stays in [-1, +1] at all phases', () => {
            setupEach();
            lfo.setup(-32768, 0, Sr);
            for (let i = 0; i < Sr * 2; i++) {
                lfo.process();
                const v = lfo.currentValue;
                expect(v).toBeGreaterThanOrEqual(-1.0 - 1e-9);
                expect(v).toBeLessThanOrEqual(1.0 + 1e-9);
            }
        });

        // SF2 §8.1.2 LFO triangle-wave shape — pinned at key phase fractions.
        // A bug that swapped triangle for sine or sawtooth would fail these exactly.
        it('triangle shape: peak at phase 0.25 (output ≈ +1)', () => {
            setupEach();
            // Use f = SR/4 Hz so that 1 output sample advances phase by 0.25.
            // At 44100 Hz, f = 11025 Hz → freqCents = 1200 × log2(11025/8.176) ≈ 12474.
            // process() returns phase=0 (=0), advances to 0.25. Next call returns +1.
            const freqCents = Math.round(1200 * Math.log2(Sr / 4 / 8.176));
            lfo.setup(-32768, freqCents, Sr);
            expect(lfo.process()).toBeCloseTo(0, 3); // phase 0 → 0
            expect(lfo.process()).toBeCloseTo(1, 3); // phase 0.25 → +1
        });

        it('triangle shape: zero-crossing at phase 0.5', () => {
            setupEach();
            // f = SR/2 Hz → phase advances 0.5 per sample. Tolerance accounts for the
            // integer freqCents rounding, which can leave phase a few µ off from 0.5.
            const freqCents = Math.round(1200 * Math.log2(Sr / 2 / 8.176));
            lfo.setup(-32768, freqCents, Sr);
            expect(lfo.process()).toBeCloseTo(0, 2); // phase 0
            expect(lfo.process()).toBeCloseTo(0, 2); // phase 0.5 (zero crossing)
        });

        it('triangle shape: trough at phase 0.75 (output ≈ -1)', () => {
            setupEach();
            // f = 3·SR/4 Hz → phase advances 0.75 per sample (wraps, but 0 + 0.75 = 0.75).
            // Actually simpler: advance slowly. Use f = SR/8 Hz, phase step = 0.125.
            // After 6 process() calls (phase 0.75), output ≈ -1.
            const freqCents = Math.round(1200 * Math.log2(Sr / 8 / 8.176));
            lfo.setup(-32768, freqCents, Sr);
            for (let i = 0; i < 6; i++) {
                lfo.process();
            }
            // 7th call returns value at phase = 6 × 0.125 = 0.75 → -1
            expect(lfo.process()).toBeCloseTo(-1, 2);
        });

        it('triangle shape: linear slope between peaks (|slope| = 4 per cycle)', () => {
            setupEach();
            // The triangle wave rises from 0 to +1 over phase [0, 0.25], so slope = 4.
            // At f = 8.176 Hz (freqCents=0), period = SR/8.176 samples.
            // Between samples in the rising quarter, output increase = 4 × phaseIncrement.
            const freqCents = 0;
            lfo.setup(-32768, freqCents, Sr);
            const expectedStep = (4 * 8.176) / Sr; // slope × phaseIncrement
            const a = lfo.process();
            const b = lfo.process();
            expect(b - a).toBeCloseTo(expectedStep, 6);
        });

        // SF2 §8.1.3 LFO delay (Gens 21 & 23): delay_seconds = 2^(delayTC/1200).
        // Existing tests only check "non-zero appears eventually" — these pin the
        // exact sample at which the delay expires.
        it('delay at delayTC=0 expires at sample SR (1 second)', () => {
            setupEach();
            // delayTC=0 → 2^0 = 1 s = 44100 samples. LFO returns 0 until sample ≥ 44100.
            lfo.setup(0, 0, Sr);
            // At sample 44099, still in delay
            for (let i = 0; i < 44099; i++) {
                lfo.process();
            }
            expect(lfo.process()).toBe(0); // sample 44100 — the exit transition returns 0
            // Subsequent samples produce non-zero output as LFO activates.
            let sawNonZero = false;
            for (let i = 0; i < 10; i++) {
                if (lfo.process() !== 0) {
                    sawNonZero = true;
                    break;
                }
            }
            expect(sawNonZero).toBe(true);
        });

        it('delay at delayTC=-1200 expires at sample SR/2 (0.5 second)', () => {
            setupEach();
            // 2^(-1200/1200) = 0.5 s = 22050 samples.
            lfo.setup(-1200, 0, Sr);
            for (let i = 0; i < 22040; i++) {
                expect(lfo.process()).toBe(0);
            }
            let sawNonZero = false;
            for (let i = 0; i < 200; i++) {
                if (lfo.process() !== 0) {
                    sawNonZero = true;
                    break;
                }
            }
            expect(sawNonZero).toBe(true);
        });

        // SF2 frequency conversion: `freq_Hz = 8.176 × 2^(freqCents/1200)`.
        // Pin via zero-crossing count over 1 second — catches coefficient drift or
        // exponent bugs in the Lfo.setup frequency path.
        it('freqCents=1200 produces ~16.35 Hz (8.176 × 2)', () => {
            setupEach();
            lfo.setup(-32768, 1200, Sr);
            let falling = 0;
            let prev = 0;
            for (let i = 0; i < Sr; i++) {
                const v = lfo.process();
                if (prev > 0 && v <= 0) {
                    falling++;
                }
                prev = v;
            }
            // 16.35 Hz → ~16 falling zero-crossings per second (±1 for rounding)
            expect(falling).toBeGreaterThanOrEqual(15);
            expect(falling).toBeLessThanOrEqual(17);
        });

        it('freqCents=2400 produces ~32.70 Hz (8.176 × 4)', () => {
            setupEach();
            lfo.setup(-32768, 2400, Sr);
            let falling = 0;
            let prev = 0;
            for (let i = 0; i < Sr; i++) {
                const v = lfo.process();
                if (prev > 0 && v <= 0) {
                    falling++;
                }
                prev = v;
            }
            expect(falling).toBeGreaterThanOrEqual(31);
            expect(falling).toBeLessThanOrEqual(34);
        });

        it('negative absolute cents produces valid slower oscillation', () => {
            setupEach();
            // At -1200 abs-cents: f = 8.176 / 2 ≈ 4.09 Hz — still a valid triangle wave
            const lfoSlow = new Lfo();
            lfoSlow.setup(-32768, -1200, Sr);
            let min = Infinity;
            let max = -Infinity;
            for (let i = 0; i < Sr * 2; i++) {
                const v = lfoSlow.process();
                if (v < min) {
                    min = v;
                }
                if (v > max) {
                    max = v;
                }
            }
            expect(min).toBeGreaterThanOrEqual(-1.0 - 1e-9);
            expect(max).toBeLessThanOrEqual(1.0 + 1e-9);
            // At ~4.09 Hz over 2 seconds the triangle must have oscillated
            expect(max).toBeGreaterThan(min);
        });
    });
});
