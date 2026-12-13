/** STFT size of the masking analysis (46 ms at 44.1 kHz); frames advance by half of it. */
export const FrameSize: number = 2048;
const Hop = FrameSize / 2;
const Bands = 25;
/** Sound pressure level of a full-scale sine: the 16-bit noise floor lands near 0 dB SPL. */
const FullScaleSpl = 96;
/** PEAQ (ITU-R BS.1387) counts a frame as disturbed when a band's noise exceeds the mask by more than this. */
const DisturbedNmrDb = 1.5;

/** How far a candidate render departs from the reference render of the same item. */
export interface Difference {
    /** Signal-to-residual ratio over the whole item in dB (`Infinity` when identical). */
    snrDb: number;
    /** Residual relative to the signal in the worst audible frame, in dB. */
    worstFrameResidualDb: number;
    /** PEAQ-style total NMR: mean over audible frames and bands of noise/mask power, in dB. */
    totalNmrDb: number;
    /** Highest band NMR of any audible frame, in dB. */
    maxNmrDb: number;
    /** Share of audible frames whose highest band NMR exceeds 1.5 dB (PEAQ's relative disturbed frames). */
    disturbedFrames: number;
    /** Like `totalNmrDb` with Johnston's tonal masking offset (14.5 + z dB), a stricter mask. */
    totalNmrTonalDb: number;
    disturbedFramesTonal: number;
    audibleFrames: number;
}

/** Per-band tables of the masking model for one sample rate. */
interface Model {
    bandOfBin: Int32Array;
    /** Masking offset per band as a power ratio: PEAQ's 3 dB up to 12 Bark, 0.25·z above. */
    offset: Float64Array;
    offsetTonal: Float64Array;
    /** Absolute threshold of hearing per band as a band power. */
    quiet: Float64Array;
    spread: Array<Float64Array>;
    window: Float64Array;
    fft: Fft;
}

/** Radix-2 FFT of size {@link FrameSize} with precomputed bit reversal and twiddles. */
class Fft {
    private readonly _reverse: Int32Array;
    private readonly _cos: Float64Array;
    private readonly _sin: Float64Array;

    constructor() {
        const bits = Math.log2(FrameSize);
        this._reverse = new Int32Array(FrameSize);
        for (let i = 0; i < FrameSize; i++) {
            let r = 0;
            for (let b = 0; b < bits; b++) {
                r |= ((i >> b) & 1) << (bits - 1 - b);
            }
            this._reverse[i] = r;
        }
        this._cos = new Float64Array(FrameSize / 2);
        this._sin = new Float64Array(FrameSize / 2);
        for (let k = 0; k < FrameSize / 2; k++) {
            this._cos[k] = Math.cos((-2 * Math.PI * k) / FrameSize);
            this._sin[k] = Math.sin((-2 * Math.PI * k) / FrameSize);
        }
    }

    transform(re: Float64Array, im: Float64Array): void {
        for (let i = 0; i < FrameSize; i++) {
            const j = this._reverse[i];
            if (i < j) {
                const t = re[i];
                re[i] = re[j];
                re[j] = t;
                const u = im[i];
                im[i] = im[j];
                im[j] = u;
            }
        }
        for (let len = 2; len <= FrameSize; len <<= 1) {
            const half = len >> 1;
            const step = FrameSize / len;
            for (let i = 0; i < FrameSize; i += len) {
                for (let k = 0; k < half; k++) {
                    const cr = this._cos[k * step];
                    const ci = this._sin[k * step];
                    const a = i + k;
                    const b = a + half;
                    const tr = re[b] * cr - im[b] * ci;
                    const ti = re[b] * ci + im[b] * cr;
                    re[b] = re[a] - tr;
                    im[b] = im[a] - ti;
                    re[a] += tr;
                    im[a] += ti;
                }
            }
        }
    }
}

function bark(f: number): number {
    return 13 * Math.atan(0.00076 * f) + 3.5 * Math.atan((f / 7500) ** 2);
}

/** Terhardt's threshold in quiet, dB SPL. */
function thresholdInQuiet(f: number): number {
    const k = Math.max(f, 20) / 1000;
    return 3.64 * k ** -0.8 - 6.5 * Math.exp(-0.6 * (k - 3.3) ** 2) + 1e-3 * k ** 4;
}

function buildModel(sampleRate: number): Model {
    const window = new Float64Array(FrameSize);
    for (let i = 0; i < FrameSize; i++) {
        window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FrameSize);
    }
    const bins = FrameSize / 2 + 1;
    const bandOfBin = new Int32Array(bins);
    for (let k = 0; k < bins; k++) {
        bandOfBin[k] = Math.min(Bands - 1, Math.floor(bark((k * sampleRate) / FrameSize)));
    }
    const transform = new Fft();
    const fullScale = bandPower(sine(1000, sampleRate), 0, window, bandOfBin, transform).reduce((a, b) => a + b, 0);
    const quiet = new Float64Array(Bands).fill(Number.POSITIVE_INFINITY);
    for (let k = 1; k < bins; k++) {
        const b = bandOfBin[k];
        quiet[b] = Math.min(
            quiet[b],
            fullScale * 10 ** ((thresholdInQuiet((k * sampleRate) / FrameSize) - FullScaleSpl) / 10)
        );
    }
    const offset = new Float64Array(Bands);
    const offsetTonal = new Float64Array(Bands);
    const spread: Array<Float64Array> = [];
    for (let b = 0; b < Bands; b++) {
        const z = b + 0.5;
        offset[b] = 10 ** (-(z <= 12 ? 3 : 0.25 * z) / 10);
        offsetTonal[b] = 10 ** (-(14.5 + z) / 10);
        const row = new Float64Array(Bands);
        for (let j = 0; j < Bands; j++) {
            const dz = b - j + 0.474;
            row[j] = 10 ** ((15.81 + 7.5 * dz - 17.5 * Math.sqrt(1 + dz * dz)) / 10);
        }
        spread.push(row);
    }
    return { bandOfBin, offset, offsetTonal, quiet, spread, window, fft: transform };
}

function sine(f: number, sampleRate: number): Float32Array {
    const s = new Float32Array(FrameSize * 2);
    for (let i = 0; i < FrameSize; i++) {
        s[2 * i] = Math.sin((2 * Math.PI * f * i) / sampleRate);
    }
    return s;
}

/** Band powers of the frame at `start` of an interleaved stereo signal (left and right powers summed). */
function bandPower(
    stereo: Float32Array,
    start: number,
    window: Float64Array,
    bandOfBin: Int32Array,
    transform: Fft
): Float64Array {
    const out = new Float64Array(Bands);
    const re = new Float64Array(FrameSize);
    const im = new Float64Array(FrameSize);
    for (let ch = 0; ch < 2; ch++) {
        for (let i = 0; i < FrameSize; i++) {
            const idx = 2 * (start + i) + ch;
            re[i] = idx < stereo.length ? stereo[idx] * window[i] : 0;
            im[i] = 0;
        }
        transform.transform(re, im);
        for (let k = 0; k < bandOfBin.length; k++) {
            out[bandOfBin[k]] += re[k] * re[k] + im[k] * im[k];
        }
    }
    return out;
}

const models = new Map<number, Model>();

function modelFor(sampleRate: number): Model {
    let model = models.get(sampleRate);
    if (model === undefined) {
        model = buildModel(sampleRate);
        models.set(sampleRate, model);
    }
    return model;
}

/** The reference side of {@link compareRenders}, computed once per item and shared by all candidates. */
export interface ReferenceAnalysis {
    samples: Float32Array;
    sampleRate: number;
    /** Band powers per frame, `null` for frames below the threshold in quiet. */
    frames: Array<Float64Array | null>;
}

export function analyzeReference(samples: Float32Array, sampleRate: number): ReferenceAnalysis {
    const model = modelFor(sampleRate);
    const frames: Array<Float64Array | null> = [];
    for (let f = 0; f < Math.floor(samples.length / 2 / Hop); f++) {
        const s = bandPower(samples, f * Hop, model.window, model.bandOfBin, model.fft);
        frames.push(s.every((p, b) => p < model.quiet[b]) ? null : s);
    }
    return { samples, sampleRate, frames };
}

/**
 * Compares a candidate render with the reference render of the same item (interleaved stereo, same
 * timing; the shorter length counts). The mask is the reference's Bark-band power spread with Schroeder's spreading
 * function, lowered by a masking offset and floored at the threshold in quiet (full scale = 96 dB SPL);
 * frames whose reference lies below the threshold in quiet in every band are not counted.
 */
export function compareRenders(ref: ReferenceAnalysis, candidate: Float32Array): Difference {
    const model = modelFor(ref.sampleRate);
    const reference = ref.samples;
    const n = Math.min(reference.length, candidate.length);
    const residual = new Float32Array(n);
    let signal = 0;
    let noise = 0;
    for (let i = 0; i < n; i++) {
        residual[i] = candidate[i] - reference[i];
        signal += reference[i] * reference[i];
        noise += residual[i] * residual[i];
    }
    const result: Difference = {
        snrDb: noise === 0 ? Number.POSITIVE_INFINITY : 10 * Math.log10(signal / noise),
        worstFrameResidualDb: Number.NEGATIVE_INFINITY,
        totalNmrDb: Number.NEGATIVE_INFINITY,
        maxNmrDb: Number.NEGATIVE_INFINITY,
        disturbedFrames: 0,
        totalNmrTonalDb: Number.NEGATIVE_INFINITY,
        disturbedFramesTonal: 0,
        audibleFrames: 0
    };
    if (noise === 0) {
        return result;
    }
    const frames = Math.min(ref.frames.length, Math.floor(n / 2 / Hop));
    let nmrSum = 0;
    let nmrTonalSum = 0;
    let disturbed = 0;
    let disturbedTonal = 0;
    for (let f = 0; f < frames; f++) {
        const s = ref.frames[f];
        if (s === null) {
            continue;
        }
        const e = bandPower(residual, f * Hop, model.window, model.bandOfBin, model.fft);
        result.audibleFrames++;
        const sTotal = s.reduce((a, b) => a + b, 0);
        const eTotal = e.reduce((a, b) => a + b, 0);
        result.worstFrameResidualDb = Math.max(
            result.worstFrameResidualDb,
            10 * Math.log10(Math.max(eTotal, 1e-30) / sTotal)
        );
        let frameSum = 0;
        let frameSumTonal = 0;
        let frameMax = 0;
        let frameMaxTonal = 0;
        for (let b = 0; b < Bands; b++) {
            let spread = 0;
            for (let j = 0; j < Bands; j++) {
                spread += s[j] * model.spread[b][j];
            }
            const nmr = e[b] / Math.max(spread * model.offset[b], model.quiet[b]);
            const nmrTonal = e[b] / Math.max(spread * model.offsetTonal[b], model.quiet[b]);
            frameSum += nmr;
            frameSumTonal += nmrTonal;
            frameMax = Math.max(frameMax, nmr);
            frameMaxTonal = Math.max(frameMaxTonal, nmrTonal);
        }
        nmrSum += frameSum / Bands;
        nmrTonalSum += frameSumTonal / Bands;
        const maxDb = 10 * Math.log10(Math.max(frameMax, 1e-30));
        result.maxNmrDb = Math.max(result.maxNmrDb, maxDb);
        if (maxDb > DisturbedNmrDb) {
            disturbed++;
        }
        if (10 * Math.log10(Math.max(frameMaxTonal, 1e-30)) > DisturbedNmrDb) {
            disturbedTonal++;
        }
    }
    if (result.audibleFrames > 0) {
        result.totalNmrDb = 10 * Math.log10(Math.max(nmrSum / result.audibleFrames, 1e-30));
        result.totalNmrTonalDb = 10 * Math.log10(Math.max(nmrTonalSum / result.audibleFrames, 1e-30));
        result.disturbedFrames = disturbed / result.audibleFrames;
        result.disturbedFramesTonal = disturbedTonal / result.audibleFrames;
    }
    return result;
}
