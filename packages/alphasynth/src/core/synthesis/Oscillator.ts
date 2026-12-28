import type { IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import { SynthHelper } from '@coderline/alphasynth/core/core/SynthHelper';
import { GeneratorType, InterpolationMode, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';

/**
 * Null-object sentinel returned before `setup` is called; always returns zero.
 *
 * @internal
 */
class NullSampleData implements ISampleData {
    static readonly instance: NullSampleData = new NullSampleData();

    getSample(_index: int32): number {
        return 0;
    }
    isReady(): boolean {
        return false;
    }
}

/**
 * Sample-accurate wavetable oscillator implementing SF2 sample playback (SF2 §8.1).
 *
 * Reads 16-bit PCM samples from an `ISampleData` pool, applies linear
 * interpolation for sub-sample positions, normalises output to [-1, +1], and
 * handles all three SF2 loop modes (NoLoop, Loop, LoopUntilRelease).
 *
 * Must be initialised with `setup` before `nextSample` is called; calling
 * `setPitch` after setup but before the first sample is mandatory.
 *
 * @internal
 */
export class Oscillator {
    /** Reciprocal of 32768 for normalising 16-bit PCM samples to [-1, +1]. Multiply is faster than divide on all targets. */
    private static readonly _inv32768 = 3.0517578125e-5;

    // The playback state below is read and advanced in place by `Voice`'s fused linear render loop;
    // it is not part of the public contract.
    /** @internal */
    public _sampleData: ISampleData = NullSampleData.instance;
    private _dataStart: int32 = 0;
    private _dataEnd: int32 = 0;
    private _sampleStart: int32 = 0;
    /** @internal */
    public _sampleEnd: int32 = 0;
    /** @internal */
    public _loopStart: int32 = 0;
    /** @internal */
    public _loopEnd: int32 = 0;
    private _loopMode: LoopMode = LoopMode.NoLoop;
    /** Lowest index the cubic taps read: the start, or the loop start when it lies below it. */
    private _readStart: int32 = 0;
    /** Highest index the cubic taps read: the end, or the loop end when it lies beyond it. */
    private _readEnd: int32 = 0;

    /**
     * Fractional read position in absolute sample-pool indices.
     * @internal
     */
    public _position: number = 0;
    /**
     * Samples advanced per output sample; computed from pitch and rate ratio.
     * @internal
     */
    public _increment: number = 1;
    /**
     * Whether the read position should wrap at loopEnd.
     * @internal
     */
    public _isLooping: boolean = false;
    /**
     * True once the read position has wrapped at least once; the first loop pass still sees the pre-loop data before loopStart.
     * @internal
     */
    public _wrapped: boolean = false;
    /**
     * True once the read position reaches sampleEnd with no active loop.
     * @internal
     */
    public _done: boolean = false;

    /**
     * Cached ratio: nativeSampleRate / outputSampleRate.
     * @internal
     */
    public _sampleRateRatio: number = 1;
    /**
     * Root pitch of the sample in absolute cents: rootKey × 100 + pitchCorrection.
     * Used as the reference when computing the pitch-shift multiplier in `setPitch`.
     * @internal
     */
    public _rootCents: number = 0;

    /**
     * Selects the sample interpolation algorithm used in `nextSample`.
     *
     * Defaults to `InterpolationMode.Linear`. Set to `InterpolationMode.Cubic` for
     * higher quality at the cost of four sample reads per output sample instead of two.
     * `InterpolationMode.None` (nearest-neighbour) skips interpolation entirely.
     */
    interpolationMode: InterpolationMode = InterpolationMode.Linear;

    /**
     * Initialises the oscillator from a resolved SF2 region.
     *
     * Stores the sample bounds and loop mode from the region, and computes the
     * root-pitch reference (rootKey × 100 + pitchCorrection) used by `setPitch`.
     *
     * @param region Resolved instrument region providing sample bounds and generators.
     * @param outputSampleRate Host audio engine sample rate in Hz.
     */
    setup(region: IRegion, outputSampleRate: number): void {
        this._sampleData = region.sampleData;
        this._dataStart = region.dataStart | 0;
        this._dataEnd = region.dataEnd | 0;
        this._sampleStart = region.sampleStart | 0;
        this._sampleEnd = region.sampleEnd | 0;
        this._loopStart = region.loopStart | 0;
        this._loopEnd = region.loopEnd | 0;

        // SF2 §8.1.2 gen 54: only the two LS bits select the loop type; 0 and 2 play unlooped.
        const modeBits = Math.trunc(region.generators[GeneratorType.SampleModes]) & 3;
        if (modeBits === LoopMode.Loop) {
            this._loopMode = LoopMode.Loop;
        } else if (modeBits === LoopMode.LoopUntilRelease) {
            this._loopMode = LoopMode.LoopUntilRelease;
        } else {
            this._loopMode = LoopMode.NoLoop;
        }

        this._updateLooping();
        this._wrapped = false;
        this._done = false;
        this._position = this._sampleStart;
        this._sampleRateRatio = region.sampleRate / outputSampleRate;
        // pitchCorrection is a recording offset: the sample was recorded pitchCorrection cents flat
        // of rootKey's true pitch, so the actual sample pitch is rootKey×100 − pitchCorrection.
        // Subtracting pitchCorrection here means deltaCents = basePitchCents − rootCents applies
        // an upward shift of +pitchCorrection cents when playing at rootKey, correcting the defect.
        // SF2 spec §7.10: "the number of cents needed to shift the sample upward into its correct pitch."
        this._rootCents = region.rootKey * 100 - region.pitchCorrection;
    }

    /**
     * Shifts the sample bounds by modulator contributions to the address-offset generators (SF2 §8.1.3
     * gens 0–4, 12, 45, 50), in samples. Call right after `setup`. The shifted bounds are clamped to the
     * region's `[dataStart, dataEnd]` as `Sf2Region.resolveBounds` clamps the generator offsets.
     *
     * @param start     Start offset (gens 0 + 4 × 32768).
     * @param end       End offset (gens 1 + 12 × 32768).
     * @param loopStart Loop start offset (gens 2 + 45 × 32768).
     * @param loopEnd   Loop end offset (gens 3 + 50 × 32768).
     */
    applyOffsets(start: number, end: number, loopStart: number, loopEnd: number): void {
        const lo: int32 = this._dataStart;
        const hi: int32 = this._dataEnd;
        const newEnd: int32 = Math.min(hi, Math.max(lo, this._sampleEnd + Math.trunc(end))) | 0;
        const newStart: int32 = Math.min(newEnd, Math.max(lo, this._sampleStart + Math.trunc(start))) | 0;
        this._loopStart = Math.min(hi, Math.max(lo, this._loopStart + Math.trunc(loopStart))) | 0;
        this._loopEnd = Math.min(hi, Math.max(this._loopStart, this._loopEnd + Math.trunc(loopEnd))) | 0;
        this._sampleEnd = newEnd;
        this._sampleStart = newStart;
        this._position = newStart;
        this._updateLooping();
    }

    /**
     * A loop shorter than two points is not a loop: such samples play unlooped to `sampleEnd`
     * (FluidSynth `FLUID_MIN_LOOP_SIZE`, fluid_rvoice.c:211-215).
     */
    private _updateLooping(): void {
        this._isLooping = this._loopMode !== LoopMode.NoLoop && this._loopEnd - this._loopStart >= 2;
        this._readStart = this._isLooping && this._loopStart < this._sampleStart ? this._loopStart : this._sampleStart;
        this._readEnd = this._isLooping && this._loopEnd > this._sampleEnd ? this._loopEnd : this._sampleEnd;
    }

    /**
     * Sets the playback pitch by computing the per-sample position increment.
     *
     * Formula (SF2 §8.1.3): `increment = (sampleRate / outputRate) × centsToMultiplier(pitchCents − rootCents)`.
     * A delta of 0 cents plays the sample at its native pitch; +1200 cents doubles the speed.
     *
     * @param pitchCents Desired output pitch in absolute cents (Hz = 8.176 × 2^(cents/1200)).
     */
    setPitch(pitchCents: number): void {
        const deltaCents = pitchCents - this._rootCents;
        this._increment = this._sampleRateRatio * SynthHelper.centsToMultiplier(deltaCents);
    }

    /**
     * Signals note-off for LoopUntilRelease mode (SF2 gen 54 = 3).
     * Clears the loop flag so the oscillator plays through to `sampleEnd` instead
     * of wrapping. Has no effect for other loop modes.
     */
    release(): void {
        if (this._loopMode === LoopMode.LoopUntilRelease) {
            this._isLooping = false;
        }
    }

    /** True once the oscillator has played through to `sampleEnd` with no active loop. */
    get finished(): boolean {
        return this._done;
    }

    /**
     * Renders `count` samples into `out[0..count)`; equivalent to `setPitch` followed by
     * `nextSample()` for each sample. With `pitchPerSample` the pitch of sample `i` is
     * `pitchCents[i]`, otherwise `pitchCents[0]` applies to the whole block. Linear
     * interpolation runs on locals; the other modes delegate to `nextSample`.
     *
     * @param out            Destination, at least `count` long.
     * @param pitchCents     Output pitch in absolute cents.
     * @param count          Number of samples to render.
     * @param pitchPerSample Whether `pitchCents` holds one pitch per sample.
     */
    render(out: Float64Array, pitchCents: Float64Array, count: int32, pitchPerSample: boolean): void {
        const ratio = this._sampleRateRatio;
        const rootCents = this._rootCents;
        let inc = ratio * SynthHelper.centsToMultiplier(pitchCents[0] - rootCents);
        if (this.interpolationMode === InterpolationMode.Cubic) {
            this._renderCubic(out, pitchCents, count, pitchPerSample, inc);
            return;
        }
        if (this.interpolationMode !== InterpolationMode.Linear) {
            for (let i = 0; i < count; i++) {
                if (pitchPerSample) {
                    inc = ratio * SynthHelper.centsToMultiplier(pitchCents[i] - rootCents);
                }
                this._increment = inc;
                out[i] = this.nextSample();
            }
            this._increment = inc;
            return;
        }
        const data = this._sampleData;
        const end: int32 = this._sampleEnd;
        const looping = this._isLooping;
        const loopStart: int32 = this._loopStart;
        const loopEnd: int32 = this._loopEnd;
        const loopLen: int32 = loopEnd - loopStart;
        // The interpolation partner of the last point before the seam is loopStart (SF2 §6.3 p.20-21;
        // FluidSynth fluid_rvoice_dsp.cpp:235-241).
        const seam: int32 = looping ? loopEnd : end;
        const seamTarget: int32 = looping ? loopStart : end;
        let pos = this._position;
        let done = this._done;
        let wrapped = this._wrapped;
        for (let i = 0; i < count; i++) {
            if (pitchPerSample) {
                inc = ratio * SynthHelper.centsToMultiplier(pitchCents[i] - rootCents);
            }
            if (done) {
                out[i] = 0;
                continue;
            }
            const posInt: int32 = pos | 0;
            const frac = pos - posInt;
            const s0 = data.getSample(posInt);
            const s1 = data.getSample(posInt + 1 < seam ? posInt + 1 : seamTarget);
            out[i] = (s0 + frac * (s1 - s0)) * Oscillator._inv32768;
            pos += inc;
            if (looping) {
                if (pos >= loopEnd) {
                    pos = loopStart + ((pos - loopStart) % loopLen);
                    wrapped = true;
                }
            } else if (pos >= end) {
                done = true;
            }
        }
        this._wrapped = wrapped;
        this._position = pos;
        this._done = done;
        this._increment = inc;
    }

    /**
     * Block form of the `Cubic` branch of `nextSample` on locals; produces identical samples.
     * `inc` is the increment for `pitchCents[0]`.
     */
    private _renderCubic(
        out: Float64Array,
        pitchCents: Float64Array,
        count: int32,
        pitchPerSample: boolean,
        inc: number
    ): void {
        const ratio = this._sampleRateRatio;
        const rootCents = this._rootCents;
        const data = this._sampleData;
        const lo: int32 = this._readStart;
        const hi: int32 = this._readEnd;
        const end: int32 = this._sampleEnd;
        const looping = this._isLooping;
        const loopStart: int32 = this._loopStart;
        const loopEnd: int32 = this._loopEnd;
        const loopLen: int32 = loopEnd - loopStart;
        let pos = this._position;
        let done = this._done;
        let wrapped = this._wrapped;
        for (let i = 0; i < count; i++) {
            if (pitchPerSample) {
                inc = ratio * SynthHelper.centsToMultiplier(pitchCents[i] - rootCents);
            }
            if (done) {
                out[i] = 0;
                continue;
            }
            const posInt: int32 = pos | 0;
            const t = pos - posInt;
            let idxm1: int32 = posInt - 1 < lo ? lo : posInt - 1 > hi ? hi : posInt - 1;
            const idx0: int32 = posInt < lo ? lo : posInt > hi ? hi : posInt;
            let idx1: int32 = posInt + 1 < lo ? lo : posInt + 1 > hi ? hi : posInt + 1;
            let idx2: int32 = posInt + 2 < lo ? lo : posInt + 2 > hi ? hi : posInt + 2;
            if (looping) {
                if (wrapped && posInt - 1 < loopStart) {
                    idxm1 = posInt - 1 + loopLen;
                }
                if (posInt + 1 >= loopEnd) {
                    idx1 = loopStart + (posInt + 1 - loopEnd);
                }
                if (posInt + 2 >= loopEnd) {
                    idx2 = loopStart + (((posInt + 2 - loopEnd) % loopLen) | 0);
                }
            }
            const sm1 = data.getSample(idxm1);
            const s0 = data.getSample(idx0);
            const s1 = data.getSample(idx1);
            const s2 = data.getSample(idx2);
            out[i] =
                (s0 +
                    0.5 *
                        t *
                        (s1 -
                            sm1 +
                            t * (2.0 * sm1 - 5.0 * s0 + 4.0 * s1 - s2 + t * (-sm1 + 3.0 * s0 - 3.0 * s1 + s2)))) *
                Oscillator._inv32768;
            pos += inc;
            if (looping) {
                if (pos >= loopEnd) {
                    pos = loopStart + ((pos - loopStart) % loopLen);
                    wrapped = true;
                }
            } else if (pos >= end) {
                done = true;
            }
        }
        this._wrapped = wrapped;
        this._position = pos;
        this._done = done;
        this._increment = inc;
    }

    /**
     * Advances the oscillator by one sample and returns the normalised output.
     *
     * The interpolation algorithm is selected by `interpolationMode`:
     * - `None`: nearest-neighbour (no interpolation; cheapest but most aliasing).
     * - `Linear`: linear blend between the two bounding samples (default).
     * - `Cubic`: 4-point Catmull-Rom spline using samples at posInt−1, 0, +1, +2,
     *   each clamped to [sampleStart, sampleEnd], widened to a loop that reaches outside; best quality.
     *
     * While looping, taps at or beyond `loopEnd` read from `loopStart` onward, and after the first wrap
     * the tap before `loopStart` reads from the end of the loop.
     *
     * Output is normalised by dividing by 32768 to produce values in [-1, +1].
     * After advancing, wraps at `loopEnd` if looping, or sets `finished = true`
     * once `sampleEnd` is reached.
     *
     * @returns Normalised PCM value in [-1, +1], or 0 if `finished`.
     */
    nextSample(): number {
        if (this._done) {
            return 0;
        }

        // _position is always ≥ _readStart ≥ 0, so truncation equals floor here.
        const posInt: int32 = this._position | 0;
        const frac = this._position - posInt;

        let sample: number;

        if (this.interpolationMode === InterpolationMode.Cubic) {
            // 4-point Catmull-Rom: each index clamped independently to [_readStart, _readEnd]
            // so no two control points collapse to the same boundary value at loop/sample edges.
            // Cached locals avoid four repeated property lookups per sample in this branch.
            // Clamp is inlined (no closure) to keep the hot path allocation-free.
            const lo: int32 = this._readStart;
            const hi: int32 = this._readEnd;
            let idxm1: int32 = posInt - 1 < lo ? lo : posInt - 1 > hi ? hi : posInt - 1;
            const idx0: int32 = posInt < lo ? lo : posInt > hi ? hi : posInt;
            let idx1: int32 = posInt + 1 < lo ? lo : posInt + 1 > hi ? hi : posInt + 1;
            let idx2: int32 = posInt + 2 < lo ? lo : posInt + 2 > hi ? hi : posInt + 2;
            if (this._isLooping) {
                const loopLen: int32 = this._loopEnd - this._loopStart;
                if (this._wrapped && posInt - 1 < this._loopStart) {
                    idxm1 = posInt - 1 + loopLen;
                }
                if (posInt + 1 >= this._loopEnd) {
                    idx1 = this._loopStart + (posInt + 1 - this._loopEnd);
                }
                if (posInt + 2 >= this._loopEnd) {
                    idx2 = this._loopStart + (((posInt + 2 - this._loopEnd) % loopLen) | 0);
                }
            }
            const sm1 = this._sampleData.getSample(idxm1);
            const s0 = this._sampleData.getSample(idx0);
            const s1 = this._sampleData.getSample(idx1);
            const s2 = this._sampleData.getSample(idx2);
            // Catmull-Rom formula: y = s0 + 0.5·t·((s1−sm1) + t·((2·sm1−5·s0+4·s1−s2) + t·(−sm1+3·s0−3·s1+s2)))
            const t = frac;
            sample =
                (s0 +
                    0.5 *
                        t *
                        (s1 -
                            sm1 +
                            t * (2.0 * sm1 - 5.0 * s0 + 4.0 * s1 - s2 + t * (-sm1 + 3.0 * s0 - 3.0 * s1 + s2)))) *
                Oscillator._inv32768;
        } else if (this.interpolationMode === InterpolationMode.None) {
            // Nearest-neighbour: round to the closest integer position.
            let nearest: int32 = posInt;
            if (frac >= 0.5) {
                nearest =
                    this._isLooping && posInt + 1 >= this._loopEnd
                        ? this._loopStart
                        : Math.min(posInt + 1, this._readEnd);
            }
            sample = this._sampleData.getSample(nearest) * Oscillator._inv32768;
        } else {
            // Linear (default): blend between the two bounding samples.
            // Clamp the look-ahead to _readEnd so implementations without a guard
            // sample cannot return garbage (real SF2 pools always have a guard sample).
            const s0 = this._sampleData.getSample(posInt);
            const next: int32 =
                this._isLooping && posInt + 1 >= this._loopEnd ? this._loopStart : Math.min(posInt + 1, this._readEnd);
            const s1 = this._sampleData.getSample(next);
            sample = (s0 + frac * (s1 - s0)) * Oscillator._inv32768;
        }

        this._position += this._increment;

        if (this._isLooping) {
            const loopLen: int32 = this._loopEnd - this._loopStart;
            if (this._position >= this._loopEnd) {
                this._position = this._loopStart + ((this._position - this._loopStart) % loopLen);
                this._wrapped = true;
            }
        } else if (this._position >= this._sampleEnd) {
            this._done = true;
        }

        return sample;
    }
}
