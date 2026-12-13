import type { DriveSpec, EqBand } from 'src/sources/Model';
import type { Audio } from 'src/sources/Prepare';

/** RBJ biquad coefficients, normalised by `a0`. */
interface Biquad {
    b0: number;
    b1: number;
    b2: number;
    a1: number;
    a2: number;
}

function biquad(kind: EqBand['kind'], hz: number, q: number, sampleRate: number, gainDb: number = 0): Biquad {
    const w = (2 * Math.PI * hz) / sampleRate;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    let b: [number, number, number];
    let a: [number, number, number];
    if (kind === 'lowShelf' || kind === 'highShelf') {
        const A = 10 ** (gainDb / 40);
        const s = 2 * Math.sqrt(A) * alpha;
        const sign = kind === 'lowShelf' ? 1 : -1;
        b = [
            A * (A + 1 - sign * (A - 1) * cos + s),
            sign * 2 * A * (A - 1 - sign * (A + 1) * cos),
            A * (A + 1 - sign * (A - 1) * cos - s)
        ];
        a = [
            A + 1 + sign * (A - 1) * cos + s,
            -sign * 2 * (A - 1 + sign * (A + 1) * cos),
            A + 1 + sign * (A - 1) * cos - s
        ];
    } else if (kind === 'peak') {
        const A = 10 ** (gainDb / 40);
        b = [1 + alpha * A, -2 * cos, 1 - alpha * A];
        a = [1 + alpha / A, -2 * cos, 1 - alpha / A];
    } else if (kind === 'lowpass') {
        b = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
        a = [1 + alpha, -2 * cos, 1 - alpha];
    } else {
        b = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
        a = [1 + alpha, -2 * cos, 1 - alpha];
    }
    return { b0: b[0] / a[0], b1: b[1] / a[0], b2: b[2] / a[0], a1: a[1] / a[0], a2: a[2] / a[0] };
}

function filter(x: Float64Array, f: Biquad): void {
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < x.length; i++) {
        const x0 = x[i];
        const y0 = f.b0 * x0 + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2;
        x2 = x1;
        x1 = x0;
        y2 = y1;
        y1 = y0;
        x[i] = y0;
    }
}

const Oversampling = 4;
/** Zero crossings of the resampling kernel on each side, at the low rate. */
const KernelZeroCrossings = 16;

/** Blackman-windowed sinc low-pass at 0.45 of the low rate, sampled at the high rate, unity DC gain. */
function resamplingKernel(): Float64Array {
    const half = KernelZeroCrossings * Oversampling;
    const h = new Float64Array(2 * half + 1);
    const cutoff = 0.9 / Oversampling;
    let sum = 0;
    for (let k = 0; k < h.length; k++) {
        const n = k - half;
        const sinc = n === 0 ? 1 : Math.sin(Math.PI * cutoff * n) / (Math.PI * cutoff * n);
        const w = 0.42 + 0.5 * Math.cos((Math.PI * n) / half) + 0.08 * Math.cos((2 * Math.PI * n) / half);
        h[k] = sinc * w;
        sum += h[k];
    }
    for (let k = 0; k < h.length; k++) {
        h[k] /= sum;
    }
    return h;
}

/** `x` at `Oversampling` times its rate. */
function upsample(x: Float64Array, h: Float64Array): Float64Array {
    const half = (h.length - 1) / 2;
    const out = new Float64Array(x.length * Oversampling);
    for (let n = 0; n < out.length; n++) {
        let v = 0;
        const first = Math.ceil((n - half) / Oversampling);
        const last = Math.floor((n + half) / Oversampling);
        for (let m = Math.max(0, first); m <= Math.min(x.length - 1, last); m++) {
            v += x[m] * h[n - m * Oversampling + half];
        }
        out[n] = v * Oversampling;
    }
    return out;
}

/** `x` (at `Oversampling` times the target rate) low-passed and decimated. */
function downsample(x: Float64Array, h: Float64Array): Float64Array {
    const half = (h.length - 1) / 2;
    const out = new Float64Array(x.length / Oversampling);
    for (let m = 0; m < out.length; m++) {
        const n = m * Oversampling;
        let v = 0;
        for (let k = Math.max(0, n - half); k <= Math.min(x.length - 1, n + half); k++) {
            v += x[k] * h[k - n + half];
        }
        out[m] = v;
    }
    return out;
}

/**
 * The overdrive and cabinet of `spec` applied to every channel of `audio` (see `DriveSpec`); a new
 * `Audio` of the same rate and length. Deterministic.
 */
export function driveAmp(audio: Audio, spec: DriveSpec): Audio {
    const rate = audio.sampleRate;
    const g = 10 ** (spec.gainDb / 20);
    const bias = spec.bias ?? 0;
    const offset = Math.tanh(bias);
    const kernel = resamplingKernel();
    const pre = [biquad('highpass', 100, Math.SQRT1_2, rate), biquad('peak', 750, 0.8, rate, 6)];
    const cabinet = [
        biquad('peak', 110, 1.5, rate, 3),
        biquad('peak', 400, 1, rate, -3),
        biquad('peak', 2200, 1, rate, 3),
        biquad('highpass', 80, 0.9, rate),
        biquad('lowpass', 7500, Math.SQRT1_2, rate)
    ];
    const channels = audio.channels.map(src => {
        const x = Float64Array.from(src);
        for (const f of pre) {
            filter(x, f);
        }
        const up = upsample(x, kernel);
        for (let i = 0; i < up.length; i++) {
            up[i] = Math.tanh(g * up[i] + bias) - offset;
        }
        const y = downsample(up, kernel);
        for (const f of cabinet) {
            filter(y, f);
        }
        return Float32Array.from(y);
    });
    return { sampleRate: rate, channels };
}

/**
 * `bands` applied in order to every channel of `audio` (see `EqBand`); a new `Audio` of the same
 * rate and length. Deterministic.
 */
export function equalize(audio: Audio, bands: ReadonlyArray<EqBand>): Audio {
    const filters = bands.map(b => biquad(b.kind, b.hz, b.q ?? Math.SQRT1_2, audio.sampleRate, b.gainDb ?? 0));
    const channels = audio.channels.map(src => {
        const x = Float64Array.from(src);
        for (const f of filters) {
            filter(x, f);
        }
        return Float32Array.from(x);
    });
    return { sampleRate: audio.sampleRate, channels };
}
