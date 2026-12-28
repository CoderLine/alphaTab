import { MathTables } from '@coderline/alphasynth/core/core/MathTables';
import { EnvelopePhase } from '@coderline/alphasynth/core/core/SynthTypes';

/**
 * Distinguishes the two SF2 envelope types, which differ in their sustain units
 * and the linearity domain used for decay and release (SF2 §8.1.1).
 *
 * @internal
 */
export enum EnvelopeType {
    /** Volume envelope: sustain in centibels; decay/release linear in dB. */
    Volume = 0,
    /** Modulation envelope: sustain in 0.1 % units; decay/release linear in amplitude. */
    Modulation = 1
}

/**
 * DAHDSR envelope generator implementing SF2 §8.1.1 (volume) and §8.1.2 (modulation).
 *
 * For the **volume envelope** the output is a linear amplitude in [0, 1]:
 * - Attack ramps linearly in the amplitude domain (convex when plotted in dB).
 * - Decay and release ramp linearly in centibels at a fixed slope (1000 cB per decay time,
 *   960 cB per release time), so reaching a shallower sustain level takes proportionally less time.
 * - Sustain is expressed in centibels (0 = full, 1440 = silent). The envelope ends (`finished`)
 *   once the attenuation reaches 710 cB in decay, sustain or release, the abrupt jump to zero that
 *   SF2 §9.1.7 places at 96 dB.
 *
 * For the **modulation envelope** the output is the level in [0, 1]:
 * - Attack is convex (SF2 §8.1.3 gen 26): the linear ramp is shaped by `MathTables.convexCurve`.
 * - Decay and release ramp linearly at a slope of 100 % per decay/release time.
 * - Sustain is expressed in 0.1 % units (0 = full = 1.0, 1000 = zero = 0.0).
 *
 * Both types share the key-scaling formula:
 * `adjustedTC = tc + (60 − key) × scale` (SF2 §8.1.3 gen 31/32/39/40).
 *
 * @internal
 */
export class Envelope {
    /**
     * Attenuation in centibels that release times are defined over. SF2 §8.1.3 gen 38 defines
     * the time for a 96 dB change; matches FluidSynth (FLUID_PEAK_ATTENUATION = 960 cB) and
     * SpessaSynth (CB_SILENCE).
     */
    private static readonly _peakCb: number = 960.0;

    /**
     * Attenuation in centibels at which the volume envelope ends (71 dB). SF2 §9.1.7 and
     * FluidSynth end at 96 dB; the cut part of a tail lies 71 dB or more below the voice's own
     * level, within the release-end acceptance check (`check:release-end` in alphasynth-bench).
     */
    private static readonly _endCb: number = 710.0;

    /**
     * Attenuation in centibels that the decay time spans: SF2 §8.1.2 gen 36 defines it as the
     * time for a 100 % change, i.e. 100 dB ("If the sustain level were −100dB, the Volume
     * Envelope Decay Time would be the time spent in decay phase").
     */
    private static readonly _decayRangeCb: number = 1000.0;

    private readonly _isVolume: boolean;
    private _phase: EnvelopePhase = EnvelopePhase.Off;

    // ---- phase durations (samples) ----
    private _delaySamples: int32 = 0;
    private _attackSamples: int32 = 0;
    private _holdSamples: int32 = 0;
    private _decaySamples: int32 = 0;
    private _releaseSamples: int32 = 0;
    /** Decay steps until the sustain level is reached (a fraction of `_decaySamples`). */
    private _decayEndSamples: int32 = 0;
    /** Release steps until the envelope ends (a fraction of `_releaseSamples`). */
    private _releaseEndSamples: int32 = 0;

    /**
     * Stored sustain target:
     * - Volume env: centibels in [0, 1440] (0 = full, 1440 = silent).
     * - Mod env: linear amplitude in [0, 1] (1 = full, 0 = silent).
     */
    private _sustainTarget: number = 0;

    // ---- per-sample increments (computed at phase entry) ----
    private _invAttackSamples: number = 0;
    private _decayCBPerSample: number = 0;
    private _decayAmpPerSample: number = 0;
    private _releaseCBPerSample: number = 0;
    private _releaseAmpPerSample: number = 0;

    // ---- current state ----
    private _sampleCounter: int32 = 0;
    /**
     * Current attenuation in centibels; used only by the volume envelope
     * during decay, sustain, and release phases.
     */
    private _attenCB: number = 0;
    /**
     * Current linear amplitude; used during attack and hold for both types,
     * and for all phases of the modulation envelope.
     */
    private _linearAmp: number = 0;
    /** Output for the current state (see `value`); refreshed after every state change. */
    private _level: number = 0;

    /**
     * @param type Whether this envelope controls volume or modulation.
     */
    constructor(type: EnvelopeType) {
        this._isVolume = type === EnvelopeType.Volume;
    }

    /**
     * Arms and starts the envelope from the delay phase, computing all phase
     * durations from generator timecent values and the MIDI key number.
     *
     * The −32768 sentinel skips a phase entirely (duration = 0 samples).
     * Key scaling: `adjustedTC = tc + (60 − key) × scale` (SF2 §8.1.3).
     *
     * @param delayTC     Delay timecents (negative sentinel −32768 = skip).
     * @param attackTC    Attack timecents.
     * @param holdTC      Hold timecents (already key-scaled by caller).
     * @param decayTC     Decay timecents (already key-scaled by caller).
     * @param sustainRaw  Sustain level: centibels for volume, 0.1 % for modulation.
     * @param releaseTC   Release timecents.
     * @param sampleRate  Output sample rate in Hz.
     */
    noteOn(
        delayTC: number,
        attackTC: number,
        holdTC: number,
        decayTC: number,
        sustainRaw: number,
        releaseTC: number,
        sampleRate: number
    ): void {
        this._delaySamples = Envelope._tcToSamples(delayTC, sampleRate);
        this._attackSamples = Envelope._tcToSamples(attackTC, sampleRate);
        this._holdSamples = Envelope._tcToSamples(holdTC, sampleRate);
        this._decaySamples = Envelope._tcToSamples(decayTC, sampleRate);
        this._releaseSamples = Envelope._tcToSamples(releaseTC, sampleRate);

        // Clamped in place: a floating-point call argument or return value is boxed on the JS target
        // whenever the call is not inlined.
        if (this._isVolume) {
            this._sustainTarget = sustainRaw < 0 ? 0 : sustainRaw > 1440 ? 1440 : sustainRaw;
        } else {
            // 0.1 % units: 0 = full (1.0), 1000 = zero (0.0)
            const level = 1.0 - sustainRaw / 1000.0;
            this._sustainTarget = level < 0 ? 0 : level > 1 ? 1 : level;
        }

        this._linearAmp = 0;
        this._attenCB = 0;
        this._sampleCounter = 0;

        if (this._delaySamples <= 0) {
            this._enterAttack();
        } else {
            this._phase = EnvelopePhase.Delay;
        }
        this._updateLevel();
    }

    /**
     * Triggers the release phase from the current level.
     *
     * A key-off during the delay phase ends the envelope at once (its level is zero).
     * Transitions to `Off` immediately when `_releaseSamples` is zero.
     */
    noteOff(): void {
        if (this._phase === EnvelopePhase.Off || this._phase === EnvelopePhase.Release) {
            return;
        }
        this._sampleCounter = 0;
        if (this._phase === EnvelopePhase.Delay || this._releaseSamples <= 0) {
            this._finish();
            return;
        }
        if (this._isVolume) {
            // Attack and hold keep the level in `_linearAmp`; `_attenCB` is only valid from decay on.
            if (this._phase === EnvelopePhase.Attack || this._phase === EnvelopePhase.Hold) {
                this._attenCB = this._linearAmp > 0.0 ? -200.0 * Math.log10(this._linearAmp) : 1440.0;
            }
            this._releaseCBPerSample = Envelope._peakCb / this._releaseSamples;
        } else {
            if (this._phase === EnvelopePhase.Attack) {
                // The convex-shaped attack output, which the release continues from.
                this._linearAmp = this._level;
            }
            this._releaseAmpPerSample = 1.0 / this._releaseSamples;
        }
        this._releaseEndSamples = this._releaseEndSteps();
        this._phase = EnvelopePhase.Release;
        if (this._releaseEndSamples <= 0) {
            this._finish();
        }
        this._updateLevel();
    }

    /**
     * Releases with the release time `releaseTC` in place of the zone's own, or keeps an already
     * running release if that is at least as fast. Used for exclusive-class termination
     * (SF2 §8.1.3 gen 57).
     *
     * @param releaseTC  Release timecents replacing the zone's release time.
     * @param sampleRate Output sample rate in Hz.
     */
    fastRelease(releaseTC: number, sampleRate: number): void {
        if (this._phase === EnvelopePhase.Off) {
            return;
        }
        const samples: int32 = Envelope._tcToSamples(releaseTC, sampleRate);
        if (this._phase === EnvelopePhase.Release) {
            if (this._isVolume && samples > 0 && Envelope._peakCb / samples > this._releaseCBPerSample) {
                this._releaseCBPerSample = Envelope._peakCb / samples;
                this._releaseEndSamples = this._sampleCounter + this._releaseEndSteps();
            }
            return;
        }
        this._releaseSamples = samples;
        this.noteOff();
    }

    /**
     * Advances the envelope by one sample, updating the current amplitude and
     * transitioning between phases when their duration has elapsed.
     * Must be called once per output sample before reading `value`.
     */
    process(): void {
        if (this._phase === EnvelopePhase.Off) {
            return;
        }
        // Sustain does not count: no transition depends on its duration and noteOff restarts the
        // counter, so it stays within int32 however long a note is held.
        if (this._phase !== EnvelopePhase.Sustain) {
            this._sampleCounter++;
        }

        switch (this._phase) {
            case EnvelopePhase.Delay:
                if (this._sampleCounter >= this._delaySamples) {
                    this._enterAttack();
                }
                break;

            case EnvelopePhase.Attack:
                this._linearAmp = Math.min(1.0, this._sampleCounter * this._invAttackSamples);
                if (this._sampleCounter >= this._attackSamples) {
                    this._linearAmp = 1.0;
                    this._enterHold();
                }
                break;

            case EnvelopePhase.Hold:
                if (this._sampleCounter >= this._holdSamples) {
                    this._enterDecay();
                }
                break;

            case EnvelopePhase.Decay:
                if (this._isVolume) {
                    this._attenCB = Math.min(this._sustainTarget, this._sampleCounter * this._decayCBPerSample);
                } else {
                    this._linearAmp = Math.max(
                        this._sustainTarget,
                        1.0 - this._sampleCounter * this._decayAmpPerSample
                    );
                }
                if (this._sampleCounter >= this._decayEndSamples) {
                    this._enterSustain();
                }
                break;

            case EnvelopePhase.Sustain:
                // Amplitude held constant until noteOff.
                break;

            case EnvelopePhase.Release:
                if (this._isVolume) {
                    this._attenCB = Math.min(1440, this._attenCB + this._releaseCBPerSample);
                } else {
                    this._linearAmp = Math.max(0, this._linearAmp - this._releaseAmpPerSample);
                }
                if (this._sampleCounter >= this._releaseEndSamples) {
                    this._finish();
                }
                break;

            default:
                break;
        }
        this._updateLevel();
    }

    /**
     * Advances the envelope by `count` samples and writes the output after each step to
     * `out[0..count)`; equivalent to `count` iterations of `process()` followed by `value`.
     *
     * @param out   Destination, at least `count` long (linear amplitude in [0, 1]).
     * @param count Number of samples to advance.
     */
    renderBlock(out: Float64Array, count: int32): void {
        const cbTable = MathTables.centibelsToLinear;
        const isVolume = this._isVolume;
        let i: int32 = 0;
        while (i < count) {
            const phase = this._phase;
            if (phase === EnvelopePhase.Sustain || phase === EnvelopePhase.Off) {
                const level = this._level;
                for (; i < count; i++) {
                    out[i] = level;
                }
                return;
            }
            // In-phase steps before the one that triggers the next phase (see process()).
            const toEnd: int32 = this._phaseDuration(phase) - this._sampleCounter;
            const room: int32 = count - i;
            const run: int32 = toEnd - 1 < room ? toEnd - 1 : room;
            if (run > 0) {
                let counter: int32 = this._sampleCounter;
                const end: int32 = i + run;
                switch (phase) {
                    case EnvelopePhase.Attack: {
                        const inv = this._invAttackSamples;
                        let amp = this._linearAmp;
                        if (isVolume) {
                            for (; i < end; i++) {
                                counter++;
                                amp = Math.min(1.0, counter * inv);
                                out[i] = amp;
                            }
                        } else {
                            for (; i < end; i++) {
                                counter++;
                                amp = Math.min(1.0, counter * inv);
                                out[i] = Envelope._convex(amp);
                            }
                        }
                        this._linearAmp = amp;
                        break;
                    }
                    case EnvelopePhase.Decay:
                        if (isVolume) {
                            const sustain = this._sustainTarget;
                            const rate = this._decayCBPerSample;
                            let cb = this._attenCB;
                            for (; i < end; i++) {
                                counter++;
                                cb = Math.min(sustain, counter * rate);
                                out[i] = Envelope._cbToLinear(cbTable, cb);
                            }
                            this._attenCB = cb;
                        } else {
                            const sustain = this._sustainTarget;
                            const rate = this._decayAmpPerSample;
                            let amp = this._linearAmp;
                            for (; i < end; i++) {
                                counter++;
                                amp = Math.max(sustain, 1.0 - counter * rate);
                                out[i] = amp;
                            }
                            this._linearAmp = amp;
                        }
                        break;
                    case EnvelopePhase.Release:
                        if (isVolume) {
                            const rate = this._releaseCBPerSample;
                            let cb = this._attenCB;
                            for (; i < end; i++) {
                                cb = Math.min(1440, cb + rate);
                                out[i] = Envelope._cbToLinear(cbTable, cb);
                            }
                            counter += run;
                            this._attenCB = cb;
                        } else {
                            const rate = this._releaseAmpPerSample;
                            let amp = this._linearAmp;
                            for (; i < end; i++) {
                                amp = Math.max(0, amp - rate);
                                out[i] = amp;
                            }
                            counter += run;
                            this._linearAmp = amp;
                        }
                        break;
                    default: {
                        // Delay and Hold hold their level.
                        const level = this._level;
                        for (; i < end; i++) {
                            out[i] = level;
                        }
                        counter += run;
                        break;
                    }
                }
                this._sampleCounter = counter;
                // The phase does not change within a run, so its last output is the level of the
                // state it leaves; recomputing it through `_updateLevel` boxes doubles in V8.
                this._level = out[i - 1];
            }
            if (i < count) {
                this.process();
                out[i] = this._level;
                i++;
            }
        }
    }

    /**
     * Advances the envelope by `count` samples without producing per-sample output; the
     * resulting state equals `count` calls to `process()` (linear segments are stepped in
     * closed form, so accumulated rounding can differ in the last bits).
     *
     * @param count Number of samples to advance (≥ 0).
     */
    advance(count: int32): void {
        let left: int32 = count;
        while (left > 0) {
            const phase = this._phase;
            if (phase === EnvelopePhase.Off) {
                break;
            }
            if (phase === EnvelopePhase.Sustain) {
                break;
            }
            const duration: int32 = this._phaseDuration(phase);
            // Steps until the phase transition fires (process() checks after incrementing).
            const toEnd: int32 = duration - this._sampleCounter;
            const steps: int32 = toEnd > 1 ? toEnd : 1;
            if (left < steps) {
                this._sampleCounter += left;
                this._advanceWithinPhase(phase, left);
                break;
            }
            // The transition step itself: identical to one process() call.
            this._sampleCounter += steps - 1;
            this._advanceWithinPhase(phase, steps - 1);
            this.process();
            left -= steps;
        }
        this._updateLevel();
    }

    /**
     * Current output as a linear amplitude in [0, 1].
     *
     * During attack and hold returns the raw linear ramp value.
     * During decay, sustain, and release of the volume envelope, converts the
     * internal centibel attenuation via the `MathTables.centibelsToLinear` table.
     * Returns 0 during delay and after the voice has finished.
     */
    get value(): number {
        return this._level;
    }

    /** True once the release phase has completed and the amplitude is zero. */
    get finished(): boolean {
        return this._phase === EnvelopePhase.Off;
    }

    /** Current envelope phase; exposed for testing and display purposes. */
    get currentPhase(): EnvelopePhase {
        return this._phase;
    }

    // ---- private phase-transition helpers ----

    /**
     * Applies `steps` in-phase steps (no transition) whose sample counter has already been
     * added; mirrors the per-step updates of `process()`.
     */
    private _advanceWithinPhase(phase: EnvelopePhase, steps: int32): void {
        if (steps <= 0) {
            return;
        }
        switch (phase) {
            case EnvelopePhase.Attack:
                this._linearAmp = Math.min(1.0, this._sampleCounter * this._invAttackSamples);
                break;
            case EnvelopePhase.Decay:
                if (this._isVolume) {
                    this._attenCB = Math.min(this._sustainTarget, this._sampleCounter * this._decayCBPerSample);
                } else {
                    this._linearAmp = Math.max(
                        this._sustainTarget,
                        1.0 - this._sampleCounter * this._decayAmpPerSample
                    );
                }
                break;
            case EnvelopePhase.Release:
                if (this._isVolume) {
                    this._attenCB = Math.min(1440, this._attenCB + steps * this._releaseCBPerSample);
                } else {
                    this._linearAmp = Math.max(0, this._linearAmp - steps * this._releaseAmpPerSample);
                }
                break;
            default:
                break;
        }
    }

    /** Length in samples of a timed phase (Delay, Attack, Hold, Decay, Release). */
    private _phaseDuration(phase: EnvelopePhase): int32 {
        switch (phase) {
            case EnvelopePhase.Delay:
                return this._delaySamples;
            case EnvelopePhase.Attack:
                return this._attackSamples;
            case EnvelopePhase.Hold:
                return this._holdSamples;
            case EnvelopePhase.Decay:
                return this._decayEndSamples;
            default:
                return this._releaseEndSamples;
        }
    }

    /**
     * Refreshes `_level` from the state. The level conversions are written out rather than calling
     * `_convex` / `_cbToLinear`: this runs once per block and per phase change, and on the JS target a
     * floating-point call argument or return value is boxed whenever the call is not inlined.
     */
    private _updateLevel(): void {
        switch (this._phase) {
            case EnvelopePhase.Attack:
                if (this._isVolume) {
                    this._level = this._linearAmp;
                } else {
                    // Envelope._convex
                    const table = MathTables.convexCurve;
                    const x = this._linearAmp * 127;
                    const i: int32 = x | 0;
                    this._level = i >= 127 ? table[127] : table[i] + (table[i + 1] - table[i]) * (x - i);
                }
                break;
            case EnvelopePhase.Hold:
                this._level = this._linearAmp;
                break;
            case EnvelopePhase.Decay:
            case EnvelopePhase.Sustain:
            case EnvelopePhase.Release:
                if (this._isVolume) {
                    // Envelope._cbToLinear
                    const cb = this._attenCB;
                    const table = MathTables.centibelsToLinear;
                    if (cb <= 0) {
                        this._level = table[0];
                    } else if (cb >= 1440) {
                        this._level = table[1440];
                    } else {
                        const i: int32 = cb | 0;
                        this._level = table[i] + (table[i + 1] - table[i]) * (cb - i);
                    }
                } else {
                    this._level = this._linearAmp;
                }
                break;
            default:
                this._level = 0;
                break;
        }
    }

    private _enterAttack(): void {
        this._sampleCounter = 0;
        this._linearAmp = 0;
        if (this._attackSamples <= 0) {
            this._linearAmp = 1.0;
            this._enterHold();
        } else {
            this._invAttackSamples = 1.0 / this._attackSamples;
            this._phase = EnvelopePhase.Attack;
        }
    }

    private _enterHold(): void {
        this._sampleCounter = 0;
        this._linearAmp = 1.0;
        if (this._isVolume) {
            this._attenCB = 0;
        }
        if (this._holdSamples <= 0) {
            this._enterDecay();
        } else {
            this._phase = EnvelopePhase.Hold;
        }
    }

    private _enterDecay(): void {
        this._sampleCounter = 0;
        if (this._isVolume) {
            this._attenCB = 0;
            this._decayCBPerSample = this._decaySamples > 0 ? Envelope._decayRangeCb / this._decaySamples : 0;
        } else {
            this._linearAmp = 1.0;
            this._decayAmpPerSample = this._decaySamples > 0 ? 1.0 / this._decaySamples : 0;
        }
        this._decayEndSamples = this._decayEndSteps();
        if (this._decayEndSamples <= 0) {
            this._enterSustain();
        } else {
            this._phase = EnvelopePhase.Decay;
        }
    }

    private _enterSustain(): void {
        this._sampleCounter = 0;
        this._phase = EnvelopePhase.Sustain;
        if (this._isVolume) {
            this._attenCB = this._sustainTarget;
            if (this._sustainTarget >= Envelope._endCb) {
                this._finish();
            }
        } else {
            this._linearAmp = this._sustainTarget;
        }
    }

    private _finish(): void {
        this._phase = EnvelopePhase.Off;
        this._attenCB = 1440;
        this._linearAmp = 0;
        this._level = 0;
    }

    /** Linear amplitude of `cb` centibels of attenuation, interpolated between the 1 cB table entries. */
    private static _cbToLinear(table: Float64Array, cb: number): number {
        if (cb <= 0) {
            return table[0];
        }
        if (cb >= 1440) {
            return table[1440];
        }
        const i: int32 = cb | 0;
        return table[i] + (table[i + 1] - table[i]) * (cb - i);
    }

    /**
     * Decay steps until the sustain level (volume envelope: or the end level, if lower) is reached;
     * 0 when there is nothing to cover or no rate. Reads the rates set up by `_enterDecay`.
     */
    private _decayEndSteps(): int32 {
        const distance = this._isVolume ? Math.min(this._sustainTarget, Envelope._endCb) : 1.0 - this._sustainTarget;
        const rate = this._isVolume ? this._decayCBPerSample : this._decayAmpPerSample;
        return distance <= 0 || rate <= 0 ? 0 : (Math.ceil(distance / rate - 1e-9) as int32);
    }

    /**
     * Release steps from the current level until the envelope ends; 0 when there is nothing to cover
     * or no rate. Reads the rates set up by `noteOff` / `fastRelease`.
     */
    private _releaseEndSteps(): int32 {
        const distance = this._isVolume ? Envelope._endCb - this._attenCB : this._linearAmp;
        const rate = this._isVolume ? this._releaseCBPerSample : this._releaseAmpPerSample;
        return distance <= 0 || rate <= 0 ? 0 : (Math.ceil(distance / rate - 1e-9) as int32);
    }

    /** SF2 convex curve (§8.1.3 gen 26) over a linear level in [0, 1], interpolated between table entries. */
    private static _convex(amp: number): number {
        const table = MathTables.convexCurve;
        const x = amp * 127;
        const i: int32 = x | 0;
        if (i >= 127) {
            return table[127];
        }
        return table[i] + (table[i + 1] - table[i]) * (x - i);
    }

    /**
     * Converts a timecent value to a sample count at the given sample rate.
     * Returns 0 for the skip sentinel (−32768) and for very-near-instant durations
     * that round to zero samples.
     */
    private static _tcToSamples(tc: number, sampleRate: number): int32 {
        if (tc === -32768) {
            return 0;
        }
        // SynthHelper.timecentsToSeconds, written out: no floating-point value crosses a call.
        return Math.max(0, Math.round(Math.pow(2, tc / 1200) * sampleRate)) | 0;
    }
}
