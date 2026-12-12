export interface LoopSearch {
    /** Search window in frames. */
    from: number;
    to: number;
    minLength: number;
    maxLength: number;
    /** Half width in frames of the region compared around the loop junction. Default 256. */
    window?: number;
    /** Start candidates tried, spread evenly over the window's rising zero crossings. Default 32. */
    starts?: number;
}

export interface FoundLoop {
    /** First frame of the loop. */
    start: number;
    /** First frame after the loop; playback continues at `start`. */
    end: number;
    /** Energy-normalised squared difference around the junction (0 is a perfect match, 2 opposite phase). */
    error: number;
}

/** Frames `i` in [from, to) with `x[i - 1] < 0 <= x[i]`. */
export function risingZeroCrossings(x: Float32Array, from: number, to: number): Array<number> {
    const out: Array<number> = [];
    for (let i = Math.max(1, from); i < Math.min(x.length, to); i++) {
        if (x[i - 1] < 0 && x[i] >= 0) {
            out.push(i);
        }
    }
    return out;
}

function junctionError(channels: Array<Float32Array>, s: number, e: number, w: number): number {
    let diff = 0;
    let energy = 0;
    for (const x of channels) {
        for (let k = -w; k < w; k++) {
            const a = x[s + k];
            const b = x[e + k];
            diff += (a - b) * (a - b);
            energy += a * a + b * b;
        }
    }
    return energy > 0 ? diff / energy : 2;
}

/**
 * Finds the loop whose junction best continues the waveform: both ends on rising zero crossings of the
 * channel mix, scored by the waveform difference in a window around start and end over all channels.
 * Deterministic for the same input.
 *
 * @returns null when the window holds no candidate pair.
 */
export function findLoop(channels: Array<Float32Array>, search: LoopSearch): FoundLoop | null {
    const w = search.window ?? 256;
    const frames = channels[0].length;
    const mix = new Float32Array(frames);
    for (const ch of channels) {
        for (let i = 0; i < frames; i++) {
            mix[i] += ch[i];
        }
    }
    const lo = Math.max(w + 1, search.from);
    const hi = Math.min(frames - w, search.to);
    const crossings = risingZeroCrossings(mix, lo, hi);
    const startLimit = hi - search.minLength;
    const startPool = crossings.filter(c => c < startLimit);
    if (startPool.length === 0) {
        return null;
    }
    const count = Math.min(startPool.length, search.starts ?? 32);
    let best: FoundLoop | null = null;
    let next = 0;
    for (let n = 0; n < count; n++) {
        const s = startPool[Math.floor((n * startPool.length) / count)];
        while (next < crossings.length && crossings[next] < s + search.minLength) {
            next++;
        }
        for (let j = next; j < crossings.length && crossings[j] <= s + search.maxLength; j++) {
            const e = crossings[j];
            const error = junctionError(channels, s, e, w);
            if (best === null || error < best.error) {
                best = { start: s, end: e, error };
            }
        }
        next = 0;
    }
    return best;
}

/**
 * Deviation in cents of the fundamental in `x[from, to)` from `nominalHz`, measured by normalised
 * autocorrelation over lags within a semitone of the nominal period, refined by parabolic interpolation.
 */
export function measureCents(x: Float32Array, sampleRate: number, from: number, to: number, nominalHz: number): number {
    const period = sampleRate / nominalHz;
    const minLag = Math.max(2, Math.floor(period / 1.06));
    const maxLag = Math.ceil(period * 1.06);
    const end = Math.min(x.length, to);
    const r = (lag: number): number => {
        let xy = 0;
        let xx = 0;
        let yy = 0;
        for (let i = from; i + lag < end; i++) {
            xy += x[i] * x[i + lag];
            xx += x[i] * x[i];
            yy += x[i + lag] * x[i + lag];
        }
        return xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : 0;
    };
    let bestLag = minLag;
    let bestR = Number.NEGATIVE_INFINITY;
    const values = new Map<number, number>();
    for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
        values.set(lag, r(lag));
    }
    for (let lag = minLag; lag <= maxLag; lag++) {
        const v = values.get(lag)!;
        if (v > bestR) {
            bestR = v;
            bestLag = lag;
        }
    }
    const a = values.get(bestLag - 1)!;
    const b = values.get(bestLag)!;
    const c = values.get(bestLag + 1)!;
    const denom = a - 2 * b + c;
    const offset = denom !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denom)) : 0;
    const hz = sampleRate / (bestLag + offset);
    return 1200 * Math.log2(hz / nominalHz);
}

/**
 * Discontinuity of a loop as played: the frames around the jump (the `w` frames before `end`, then
 * the `w` frames from `start`) against the waveform around `start` they replace, energy-normalised
 * like `FoundLoop.error` (0 is seamless).
 */
export function playedJunctionError(
    channels: Array<Float32Array>,
    start: number,
    end: number,
    w: number = 256
): number {
    const n = Math.min(w, start, end - start);
    let diff = 0;
    let energy = 0;
    for (const x of channels) {
        for (let k = -n; k < 0; k++) {
            const played = x[end + k];
            const natural = x[start + k];
            diff += (played - natural) * (played - natural);
            energy += played * played + natural * natural;
        }
        for (let k = 0; k < n; k++) {
            energy += 2 * x[start + k] * x[start + k];
        }
    }
    return energy > 0 ? diff / energy : 0;
}
