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

function rmsDb(channels: Array<Float32Array>, from: number, to: number): number {
    let sum = 0;
    for (const x of channels) {
        for (let i = from; i < to; i++) {
            sum += x[i] * x[i];
        }
    }
    const n = (to - from) * channels.length;
    return n > 0 && sum > 0 ? 10 * Math.log10(sum / n) : Number.NEGATIVE_INFINITY;
}

/**
 * Least-squares slope in dB per second of the RMS level over `[start, end)`, measured in windows of
 * `windowSeconds` (at least four windows). Negative while the level decays.
 */
export function measureLevelSlope(
    channels: Array<Float32Array>,
    sampleRate: number,
    start: number,
    end: number,
    windowSeconds: number = 0.05
): number {
    const w = Math.max(1, Math.min(Math.round(windowSeconds * sampleRate), Math.floor((end - start) / 4)));
    const points: Array<[number, number]> = [];
    for (let at = start; at + w <= end; at += w) {
        const db = rmsDb(channels, at, at + w);
        if (Number.isFinite(db)) {
            points.push([(at + w / 2 - start) / sampleRate, db]);
        }
    }
    if (points.length < 2) {
        return 0;
    }
    const mt = points.reduce((s, p) => s + p[0], 0) / points.length;
    const md = points.reduce((s, p) => s + p[1], 0) / points.length;
    let num = 0;
    let den = 0;
    for (const [t, d] of points) {
        num += (t - mt) * (d - md);
        den += (t - mt) * (t - mt);
    }
    return den > 0 ? num / den : 0;
}

/**
 * Makes the level of `[start, end)` stationary, in place: from `start` on every frame is scaled by the
 * inverse of the smoothed RMS envelope (windows of `windowSeconds`, half overlapping, interpolated
 * linearly between their centres), relative to the level at `start`. Frames before `start` are kept,
 * so the gain is continuous there; frames after `end` take the gain at `end`.
 */
export function flattenLoop(
    channels: Array<Float32Array>,
    sampleRate: number,
    start: number,
    end: number,
    windowSeconds: number = 0.05
): void {
    const w = Math.max(2, Math.min(Math.round(windowSeconds * sampleRate), end - start));
    const hop = Math.max(1, w >> 1);
    const centres: Array<number> = [];
    const levels: Array<number> = [];
    for (let at = Math.max(0, start - (w >> 1)); at + w <= Math.min(channels[0].length, end + (w >> 1)); at += hop) {
        const db = rmsDb(channels, at, at + w);
        centres.push(at + w / 2);
        levels.push(Number.isFinite(db) ? db : -200);
    }
    if (centres.length === 0) {
        return;
    }
    const levelAt = (i: number): number => {
        if (i <= centres[0]) {
            return levels[0];
        }
        for (let k = 1; k < centres.length; k++) {
            if (i <= centres[k]) {
                const t = (i - centres[k - 1]) / (centres[k] - centres[k - 1]);
                return levels[k - 1] + t * (levels[k] - levels[k - 1]);
            }
        }
        return levels[levels.length - 1];
    };
    const ref = levelAt(start);
    const frames = channels[0].length;
    const gains = new Float32Array(frames - start);
    for (let i = start; i < frames; i++) {
        gains[i - start] = 10 ** ((ref - levelAt(Math.min(i, end))) / 20);
    }
    for (const x of channels) {
        for (let i = start; i < frames; i++) {
            x[i] *= gains[i - start];
        }
    }
}

/**
 * Level jump in dB as the loop repeats: RMS of the `windowSeconds` after `start` against the
 * `windowSeconds` before `end` (positive when the repeat is louder).
 */
export function loopLevelJumpDb(
    channels: Array<Float32Array>,
    sampleRate: number,
    start: number,
    end: number,
    windowSeconds: number = 0.05
): number {
    const w = Math.max(1, Math.min(Math.round(windowSeconds * sampleRate), Math.floor((end - start) / 2)));
    return rmsDb(channels, start, start + w) - rmsDb(channels, end - w, end);
}
