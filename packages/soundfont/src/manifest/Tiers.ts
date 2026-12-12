import { Tier } from 'src/manifest/Model';

function ranges(...spans: Array<[number, number]>): Set<number> {
    const set = new Set<number>();
    for (const [lo, hi] of spans) {
        for (let i = lo; i <= hi; i++) {
            set.add(i);
        }
    }
    return set;
}

const tier1Programs = ranges([0, 2], [4, 5], [16, 19], [24, 39], [48, 54], [61, 61], [65, 66], [73, 75], [80, 95]);
const tier3Programs = ranges([96, 127]);

/**
 * GM tier of a melodic program: Tier 1 is the agreed core list, Tier 3 synth effects, ethnic,
 * percussive and sound effects (96-127), Tier 2 everything else.
 */
export function programTier(program: number): Tier {
    if (tier1Programs.has(program)) {
        return Tier.Tier1;
    }
    if (tier3Programs.has(program)) {
        return Tier.Tier3;
    }
    return Tier.Tier2;
}

/** GM tier of a drum key: 35-59 Tier 1, 60-81 Tier 2, others Tier 3. */
export function drumKeyTier(key: number): Tier {
    if (key >= 35 && key <= 59) {
        return Tier.Tier1;
    }
    if (key >= 60 && key <= 81) {
        return Tier.Tier2;
    }
    return Tier.Tier3;
}

export const PercussionBank: number = 128;
