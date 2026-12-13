/** FFT size of the band analysis; frames advance by half of it. */
export const FrameSize: number = 4096;
const Hop = FrameSize / 2;

/** Nominal third-octave centre frequencies 31.5 Hz to 16 kHz (exact base-10 values). */
export const BandCenters: Array<number> = Array.from({ length: 28 }, (_, i) => 1000 * 10 ** ((i - 15) / 10));

const Floor = 1e-20;

function db(power: number): number {
    return 10 * Math.log10(Math.max(power, Floor));
}

/** In-place radix-2 complex FFT; `re.length` must be a power of two. */
export function fft(re: Float64Array, im: Float64Array): void {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
        let bit = n >> 1;
        for (; j & bit; bit >>= 1) {
            j ^= bit;
        }
        j ^= bit;
        if (i < j) {
            [re[i], re[j]] = [re[j], re[i]];
            [im[i], im[j]] = [im[j], im[i]];
        }
    }
    for (let len = 2; len <= n; len <<= 1) {
        const ang = (-2 * Math.PI) / len;
        const wr = Math.cos(ang);
        const wi = Math.sin(ang);
        for (let i = 0; i < n; i += len) {
            let cr = 1;
            let ci = 0;
            for (let k = 0; k < len / 2; k++) {
                const a = i + k;
                const b = a + len / 2;
                const tr = re[b] * cr - im[b] * ci;
                const ti = re[b] * ci + im[b] * cr;
                re[b] = re[a] - tr;
                im[b] = im[a] - ti;
                re[a] += tr;
                im[a] += ti;
                const nr = cr * wr - ci * wi;
                ci = cr * wi + ci * wr;
                cr = nr;
            }
        }
    }
}

/** Per-frame third-octave band powers of a stereo signal (sum of both channels' power). */
export interface BandFrames {
    frames: number;
    /** `frames × BandCenters.length`, row-major, linear power. */
    power: Float64Array;
    /** Per frame: summed power of all bins (DC excluded), the denominator of band shares. */
    total: Float64Array;
}

/**
 * Splits interleaved stereo samples into Hann-windowed frames of {@link FrameSize} (hop half a frame)
 * and sums the power of both channels per third-octave band.
 */
export function bandFrames(stereo: Float32Array, sampleRate: number): BandFrames {
    const frameCount = Math.max(0, Math.floor((stereo.length / 2 - FrameSize) / Hop) + 1);
    const bands = BandCenters.length;
    const binBand = new Int32Array(FrameSize / 2).fill(-1);
    for (let k = 1; k < FrameSize / 2; k++) {
        const f = (k * sampleRate) / FrameSize;
        for (let b = 0; b < bands; b++) {
            if (f >= BandCenters[b] * 10 ** -0.05 && f < BandCenters[b] * 10 ** 0.05) {
                binBand[k] = b;
                break;
            }
        }
    }
    const window = new Float64Array(FrameSize);
    for (let i = 0; i < FrameSize; i++) {
        window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FrameSize);
    }
    const power = new Float64Array(frameCount * bands);
    const total = new Float64Array(frameCount);
    const re = new Float64Array(FrameSize);
    const im = new Float64Array(FrameSize);
    for (let f = 0; f < frameCount; f++) {
        const start = f * Hop;
        for (let i = 0; i < FrameSize; i++) {
            re[i] = stereo[(start + i) * 2] * window[i];
            im[i] = stereo[(start + i) * 2 + 1] * window[i];
        }
        fft(re, im);
        for (let k = 1; k < FrameSize / 2; k++) {
            const m = FrameSize - k;
            const p = (re[k] * re[k] + im[k] * im[k] + re[m] * re[m] + im[m] * im[m]) / 2;
            total[f] += p;
            if (binBand[k] >= 0) {
                power[f * bands + binBand[k]] += p;
            }
        }
    }
    return { frames: frameCount, power, total };
}

/** Long-term spectral shape of a signal. */
export interface SpectrumSummary {
    /** Mean band power in dB per {@link BandCenters} entry, relative to the loudest band. */
    bandsDb: Array<number>;
    /** Mean power of the loudest band, dB re full scale (the reference of `bandsDb`). */
    loudestBandDb: number;
    /** Power-weighted mean frequency in Hz over 31.5 Hz–16 kHz bands. */
    centroidHz: number;
    /** Least-squares slope of band levels over 63 Hz–8 kHz in dB per octave. */
    tiltDbPerOct: number;
    /** Share of the band energy in the 160–500 Hz, 2–5 kHz and 8–16 kHz bands, in dB (0 = all energy). */
    mudDb: number;
    presenceDb: number;
    airDb: number;
}

function share(mean: Array<number>, lo: number, hi: number): number {
    let part = 0;
    let all = 0;
    for (let b = 0; b < mean.length; b++) {
        all += mean[b];
        if (BandCenters[b] >= lo && BandCenters[b] < hi) {
            part += mean[b];
        }
    }
    return db(part / Math.max(all, Floor));
}

/** Band levels, centroid, tilt and band shares of the mean spectrum of `frames`. */
export function summarizeSpectrum(frames: BandFrames): SpectrumSummary {
    const bands = BandCenters.length;
    const mean = new Array<number>(bands).fill(0);
    for (let f = 0; f < frames.frames; f++) {
        for (let b = 0; b < bands; b++) {
            mean[b] += frames.power[f * bands + b] / Math.max(frames.frames, 1);
        }
    }
    const max = Math.max(...mean, Floor);
    let wsum = 0;
    let psum = 0;
    for (let b = 0; b < bands; b++) {
        wsum += mean[b] * BandCenters[b];
        psum += mean[b];
    }
    const xs: Array<number> = [];
    const ys: Array<number> = [];
    for (let b = 0; b < bands; b++) {
        if (BandCenters[b] >= 60 && BandCenters[b] <= 8500) {
            xs.push(Math.log2(BandCenters[b]));
            ys.push(db(mean[b]));
        }
    }
    const mx = xs.reduce((a, x) => a + x, 0) / xs.length;
    const my = ys.reduce((a, y) => a + y, 0) / ys.length;
    let num = 0;
    let den = 0;
    for (let i = 0; i < xs.length; i++) {
        num += (xs[i] - mx) * (ys[i] - my);
        den += (xs[i] - mx) ** 2;
    }
    return {
        bandsDb: mean.map(p => db(p / max)),
        loudestBandDb: db(max),
        centroidHz: psum > 0 ? wsum / psum : 0,
        tiltDbPerOct: den > 0 ? num / den : 0,
        mudDb: share(mean, 140, 560),
        presenceDb: share(mean, 1800, 6000),
        airDb: share(mean, 7000, 20000)
    };
}

/** How much of a track the rest of the mix covers. */
export interface MaskingSummary {
    /** Per band: fraction of the track's active frames in which it lies ≥ 6 dB below the rest. */
    maskedByBand: Array<number>;
    /** `maskedByBand` weighted by the track's energy per band. */
    masked: number;
    /** Fraction of the track's active frames with at least one band (63 Hz–8 kHz) where it is not below the rest. */
    glimpsed: number;
}

/**
 * Compares a track's band frames with those of the rest of the mix. A band frame is active when it
 * lies within 40 dB of the track's loudest frame in that band; a frame is active when its total
 * lies within 30 dB of the track's loudest frame.
 */
export function masking(track: BandFrames, rest: BandFrames): MaskingSummary {
    const bands = BandCenters.length;
    const frames = Math.min(track.frames, rest.frames);
    const maskedByBand: Array<number> = [];
    const energy: Array<number> = [];
    for (let b = 0; b < bands; b++) {
        let max = 0;
        let e = 0;
        for (let f = 0; f < frames; f++) {
            max = Math.max(max, track.power[f * bands + b]);
            e += track.power[f * bands + b];
        }
        let active = 0;
        let covered = 0;
        for (let f = 0; f < frames; f++) {
            const t = track.power[f * bands + b];
            if (t > Floor && t >= max * 1e-4) {
                active++;
                if (t * 10 ** 0.6 <= rest.power[f * bands + b]) {
                    covered++;
                }
            }
        }
        maskedByBand.push(active > 0 ? covered / active : 0);
        energy.push(e);
    }
    const eSum = energy.reduce((a, e) => a + e, 0);
    const masked = eSum > 0 ? maskedByBand.reduce((a, m, b) => a + m * energy[b], 0) / eSum : 0;
    let maxTotal = 0;
    for (let f = 0; f < frames; f++) {
        maxTotal = Math.max(maxTotal, track.total[f]);
    }
    let active = 0;
    let glimpsed = 0;
    for (let f = 0; f < frames; f++) {
        if (track.total[f] <= Floor || track.total[f] < maxTotal * 1e-3) {
            continue;
        }
        active++;
        for (let b = 0; b < bands; b++) {
            if (
                BandCenters[b] >= 60 &&
                BandCenters[b] <= 8500 &&
                track.power[f * bands + b] >= rest.power[f * bands + b]
            ) {
                glimpsed++;
                break;
            }
        }
    }
    return { maskedByBand, masked, glimpsed: active > 0 ? glimpsed / active : 0 };
}

/** Stereo image of a signal. */
export interface StereoSummary {
    /** Pearson correlation of left and right. */
    correlation: number;
    /** Side power relative to mid power in dB (−∞ for mono). */
    sideToMidDb: number;
    /** Left power relative to right power in dB. */
    balanceDb: number;
}

export function stereo(samples: Float32Array): StereoSummary {
    let ll = 0;
    let rr = 0;
    let lr = 0;
    let mm = 0;
    let ss = 0;
    for (let i = 0; i < samples.length; i += 2) {
        const l = samples[i];
        const r = samples[i + 1];
        ll += l * l;
        rr += r * r;
        lr += l * r;
        mm += ((l + r) / 2) ** 2;
        ss += ((l - r) / 2) ** 2;
    }
    return {
        correlation: ll > 0 && rr > 0 ? lr / Math.sqrt(ll * rr) : 0,
        sideToMidDb: db(ss) - db(mm),
        balanceDb: db(ll) - db(rr)
    };
}
