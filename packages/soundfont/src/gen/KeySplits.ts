import type { KeyRange } from 'src/manifest/Model';

/** The keys one multisample root covers and the highest key it may sound at. */
export interface RootSplit {
    rootKey: number;
    keyRange: KeyRange;
    /** Top of `keyRange` plus the pitch-bend headroom, capped at 127; the band limit of the wave. */
    maxKey: number;
}

/** Roots C1..C8, one per octave. */
export const OctaveRoots: ReadonlyArray<number> = [24, 36, 48, 60, 72, 84, 96, 108];

/** GM default pitch-bend range in semitones. */
export const BendHeadroom: number = 2;

/**
 * Splits the keyboard between ascending `roots` without gaps: a root covers the keys up to just below
 * the midpoint to the next root (octave roots: 6 below to 5 above), the lowest root extends down to
 * key 0 and the highest up to 127.
 */
export function rootSplits(roots: ReadonlyArray<number>, bendHeadroom: number = BendHeadroom): Array<RootSplit> {
    const top = (i: number): number =>
        i === roots.length - 1 ? 127 : roots[i + 1] - Math.ceil((roots[i + 1] - roots[i]) / 2) - 1;
    return roots.map((rootKey, i) => {
        const lo = i === 0 ? 0 : top(i - 1) + 1;
        const hi = top(i);
        return { rootKey, keyRange: [lo, hi], maxKey: Math.min(127, hi + bendHeadroom) };
    });
}

/** Timecents of a duration in seconds (SF2 envelope and LFO delay unit). */
export function timecents(seconds: number): number {
    return Math.round(1200 * Math.log2(seconds));
}

/** Absolute cents of a frequency (SF2 filter cutoff and LFO frequency unit, 0 = 8.176 Hz). */
export function absoluteCents(hz: number): number {
    return Math.round(1200 * Math.log2(hz / 8.176));
}
