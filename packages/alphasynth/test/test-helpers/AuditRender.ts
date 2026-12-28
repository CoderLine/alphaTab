import { InterpolationMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { Sf2Builder } from 'test/test-helpers/Sf2Builder';

/**
 * Describes one note render for `AuditRender.renderNote`. Omitted fields take the defaults listed per field.
 *
 * @record
 * @internal
 */
export interface AuditNoteOptions {
    /** Output sample rate in Hz. Default 44100. */
    sampleRate?: number;
    /** MIDI key. Default 60. */
    key?: number;
    /** MIDI velocity. Default 127. */
    velocity?: number;
    /** Seconds between key-on and key-off. Default 1. */
    holdSeconds?: number;
    /** Seconds rendered after key-off. Default 0.5. */
    releaseSeconds?: number;
    /** Flat `[cc, value, cc, value, …]` list sent on channel 0 before key-on. Default none. */
    ccs?: Array<number>;
    /** Whether reverb and chorus sends are enabled by adding `AuditRender.EffectSend` to the instrument zone. Default false. */
    effects?: boolean;
    /** Sample interpolation. Default `InterpolationMode.Linear`. */
    interpolation?: InterpolationMode;
}

/**
 * Describes the single-zone bank built by `AuditRender.buildBank`. Omitted fields take the defaults listed per field.
 *
 * @record
 * @internal
 */
export interface AuditBankOptions {
    /** Sample points. Default a 2000-point sine of period 100 (`AuditRender.sine(2000, 100)`). */
    data?: Int16Array;
    /** `dwSampleRate` of the sample in Hz. Default 44000. */
    sampleRate?: number;
    /** `byOriginalPitch`. Default 69. */
    rootKey?: number;
    /** Loop start relative to the sample start. Default `Sf2Builder.LoopGuard`. */
    loopStart?: number;
    /** Loop end relative to the sample start. Default `data.length - Sf2Builder.LoopGuard`. */
    loopEnd?: number;
    /** `sampleModes` generator 54 value (0 none, 1 loop, 3 loop+release). Default 1. */
    loopMode?: number;
    /** Flat `[oper, amount, oper, amount, …]` generator list applied to the instrument zone. Default none. */
    gens?: Array<number>;
}

/**
 * Stereo render produced by `AuditRender.renderNote`.
 * @internal
 */
export class AuditRenderResult {
    /** Left channel. */
    readonly left: Float32Array;
    /** Right channel. */
    readonly right: Float32Array;
    /** Output sample rate in Hz. */
    readonly sampleRate: number;
    /** Frame index of the key-off. */
    readonly offFrame: number;

    constructor(left: Float32Array, right: Float32Array, sampleRate: number, offFrame: number) {
        this.left = left;
        this.right = right;
        this.sampleRate = sampleRate;
        this.offFrame = offFrame;
    }
}

/**
 * Render-and-measure toolkit for audit tests: builds a minimal one-zone SF2, plays a note through
 * `Synthesizer`, and measures the result with analysis code that shares nothing with the engine.
 * Frame/sample indices are per channel; time arguments are seconds unless a name says `Frames`.
 * @internal
 */
export class AuditRender {
    /** Generator 54 (`sampleModes`). */
    static readonly GenSampleModes: number = 54;
    /** Generators 15 (`chorusEffectsSend`) and 16 (`reverbEffectsSend`) set to 500 (50 %) when `effects` is true. */
    static readonly EffectSend: Array<number> = [15, 500, 16, 500];

    /** Sine of `length` points with `period` points per cycle. */
    static sine(length: number, period: number, amplitude: number = 16384): Int16Array {
        return Sf2Builder.sine(length, period, amplitude);
    }

    /** Square wave of `length` points with `period` points per cycle. */
    static square(length: number, period: number, amplitude: number = 16384): Int16Array {
        const d = new Int16Array(length);
        for (let i = 0; i < length; i++) {
            d[i] = i % period < period / 2 ? amplitude : -amplitude;
        }
        return d;
    }

    /** Deterministic white noise (LCG, seeded) of `length` points. */
    static noise(length: number, amplitude: number = 16384, seed: number = 12345): Int16Array {
        const d = new Int16Array(length);
        let s = seed >>> 0;
        for (let i = 0; i < length; i++) {
            s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
            d[i] = Math.round((s / 4294967296 - 0.5) * 2 * amplitude);
        }
        return d;
    }

    /** SF2 with one preset (program 0, bank 0), one instrument, one zone playing the described sample. */
    static buildBank(options: AuditBankOptions): ArrayBuffer {
        const data = options.data ?? AuditRender.sine(2000, 100);
        const b = new Sf2Builder();
        const s = b.addSample({
            data: data,
            sampleRate: options.sampleRate ?? 44000,
            originalPitch: options.rootKey ?? 69,
            loopStart: options.loopStart,
            loopEnd: options.loopEnd
        });
        const zone = b.addSimplePreset('audit', 0, 0, s).gen(AuditRender.GenSampleModes, options.loopMode ?? 1);
        const gens = options.gens ?? [];
        for (let i = 0; i < gens.length; i += 2) {
            zone.gen(gens[i], gens[i + 1]);
        }
        return b.toArrayBuffer();
    }

    /**
     * Plays one note on channel 0 of a fresh `Synthesizer` and returns the stereo output from key-on
     * through `holdSeconds + releaseSeconds`.
     */
    static renderNote(bank: ArrayBuffer, options: AuditNoteOptions): AuditRenderResult {
        const sr = options.sampleRate ?? 44100;
        const key = options.key ?? 60;
        const offFrame = Math.round((options.holdSeconds ?? 1) * sr);
        const total = offFrame + Math.round((options.releaseSeconds ?? 0.5) * sr);
        const synth = new Synthesizer(sr);
        synth.loadSoundBank(bank);
        synth.setInterpolationMode(options.interpolation ?? InterpolationMode.Linear);
        const ccs = options.ccs ?? [];
        for (let i = 0; i < ccs.length; i += 2) {
            synth.controlChange(0, ccs[i], ccs[i + 1]);
        }
        synth.noteOn(0, key, options.velocity ?? 127);
        const left = new Float32Array(total);
        const right = new Float32Array(total);
        const chunk = new Float32Array(AuditRender.BlockFrames * 2);
        let pos = 0;
        let released = false;
        while (pos < total) {
            if (!released && pos >= offFrame) {
                synth.noteOff(0, key);
                released = true;
            }
            const limit = released ? total : offFrame;
            const n = Math.min(AuditRender.BlockFrames, limit - pos);
            const out = n === AuditRender.BlockFrames ? chunk : new Float32Array(n * 2);
            synth.synthesize(out);
            for (let i = 0; i < n; i++) {
                left[pos + i] = out[i * 2];
                right[pos + i] = out[i * 2 + 1];
            }
            pos += n;
        }
        synth.destroy();
        return new AuditRenderResult(left, right, sr, offFrame);
    }

    /** Frames per `synthesize` call inside `renderNote`; key-off lands on the first block boundary at or after `offFrame`. */
    static readonly BlockFrames: number = 64;

    /** Largest absolute sample in `x[from..to)`. */
    static peak(x: Float32Array, from: number = 0, to: number = -1): number {
        const end = to < 0 ? x.length : to;
        let m = 0;
        for (let i = from; i < end; i++) {
            const a = Math.abs(x[i]);
            if (a > m) {
                m = a;
            }
        }
        return m;
    }

    /** RMS over `x[from..to)`. */
    static rms(x: Float32Array, from: number = 0, to: number = -1): number {
        const end = to < 0 ? x.length : to;
        if (end <= from) {
            return 0;
        }
        let sum = 0;
        for (let i = from; i < end; i++) {
            sum += x[i] * x[i];
        }
        return Math.sqrt(sum / (end - from));
    }

    /** Amplitude ratio `value / ref` in dB; −Infinity for `value` 0. */
    static db(value: number, ref: number = 1): number {
        return 20 * Math.log10(value / ref);
    }

    /** RMS of consecutive `blockSize`-frame blocks (a trailing partial block is included). */
    static rmsEnvelope(x: Float32Array, blockSize: number): Float32Array {
        const count = Math.ceil(x.length / blockSize);
        const env = new Float32Array(count);
        for (let b = 0; b < count; b++) {
            env[b] = AuditRender.rms(x, b * blockSize, Math.min(x.length, (b + 1) * blockSize));
        }
        return env;
    }

    /** First index ≥ `from` where `|x|` is at or above `threshold`, or −1. */
    static firstAtOrAbove(x: Float32Array, threshold: number, from: number = 0): number {
        for (let i = from; i < x.length; i++) {
            if (Math.abs(x[i]) >= threshold) {
                return i;
            }
        }
        return -1;
    }

    /** First index ≥ `from` where `|x|` is below `threshold`, or −1. */
    static firstBelow(x: Float32Array, threshold: number, from: number = 0): number {
        for (let i = from; i < x.length; i++) {
            if (Math.abs(x[i]) < threshold) {
                return i;
            }
        }
        return -1;
    }

    /**
     * Start of the last run of blocks that stays below `threshold` until the end of `env`
     * (envelope block index), or −1 when the final block is still at or above it.
     */
    static settleBlock(env: Float32Array, threshold: number, from: number = 0): number {
        let i = env.length;
        while (i > from && env[i - 1] < threshold) {
            i--;
        }
        return i === env.length ? -1 : i;
    }

    /**
     * Frequency in Hz from the mean spacing of linearly interpolated rising zero crossings in
     * `x[from..to)`; 0 when fewer than two crossings exist. Suited to single-tone signals.
     */
    static zeroCrossingHz(x: Float32Array, sampleRate: number, from: number = 0, to: number = -1): number {
        const end = to < 0 ? x.length : to;
        let first = -1;
        let last = -1;
        let count = 0;
        for (let i = Math.max(from, 0) + 1; i < end; i++) {
            if (x[i - 1] < 0 && x[i] >= 0) {
                const pos = i - 1 + -x[i - 1] / (x[i] - x[i - 1]);
                if (first < 0) {
                    first = pos;
                }
                last = pos;
                count++;
            }
        }
        if (count < 2) {
            return 0;
        }
        return ((count - 1) * sampleRate) / (last - first);
    }

    /** Magnitude of the DFT of `x[from..to)` at `hz` (Hann-windowed, normalised so a unit sine reads about 0.5). */
    static dftMagnitude(x: Float32Array, sampleRate: number, hz: number, from: number, to: number): number {
        const n = to - from;
        const w = (2 * Math.PI * hz) / sampleRate;
        let re = 0;
        let im = 0;
        for (let i = 0; i < n; i++) {
            const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
            const v = x[from + i] * win;
            re += v * Math.cos(w * i);
            im -= v * Math.sin(w * i);
        }
        return Math.sqrt(re * re + im * im) / n;
    }

    /** Frequency of the strongest DFT magnitude on a `stepHz` grid over `[loHz, hiHz]`, in Hz. */
    static dftPeakHz(
        x: Float32Array,
        sampleRate: number,
        from: number,
        to: number,
        loHz: number,
        hiHz: number,
        stepHz: number
    ): number {
        let best = loHz;
        let bestMag = -1;
        for (let f = loHz; f <= hiHz; f += stepHz) {
            const m = AuditRender.dftMagnitude(x, sampleRate, f, from, to);
            if (m > bestMag) {
                bestMag = m;
                best = f;
            }
        }
        return best;
    }

    /** Number of NaN or ±Infinity values in `x`. */
    static nonFiniteCount(x: Float32Array): number {
        let c = 0;
        for (let i = 0; i < x.length; i++) {
            if (!Number.isFinite(x[i])) {
                c++;
            }
        }
        return c;
    }
}
