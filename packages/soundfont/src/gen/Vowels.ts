import type { Formant } from 'src/manifest/Model';

export type Vowel = 'a' | 'o' | 'u';

/** One voice type's formants F1-F5 of a vowel: centre (Hz), bandwidth (Hz), level (dB re F1). */
type FormantTable = Array<[number, number, number]>;

/**
 * Sung-vowel formants of the four voice types after the widely used table of Csound's manual
 * appendix (Formant values), each anchored at the middle of the voice type's range.
 */
const VoiceTypes: ReadonlyArray<{ key: number; vowels: Record<Vowel, FormantTable> }> = [
    {
        key: 50,
        vowels: {
            a: [
                [600, 60, 0],
                [1040, 70, -7],
                [2250, 110, -9],
                [2450, 120, -9],
                [2750, 130, -20]
            ],
            o: [
                [400, 40, 0],
                [750, 80, -11],
                [2400, 100, -21],
                [2600, 120, -20],
                [2900, 120, -40]
            ],
            u: [
                [350, 40, 0],
                [600, 80, -20],
                [2400, 100, -32],
                [2675, 120, -28],
                [2950, 120, -36]
            ]
        }
    },
    {
        key: 57,
        vowels: {
            a: [
                [650, 80, 0],
                [1080, 90, -6],
                [2650, 120, -7],
                [2900, 130, -8],
                [3250, 140, -22]
            ],
            o: [
                [400, 40, 0],
                [800, 80, -10],
                [2600, 100, -12],
                [2800, 120, -12],
                [3000, 120, -26]
            ],
            u: [
                [350, 40, 0],
                [600, 60, -20],
                [2700, 100, -17],
                [2900, 120, -14],
                [3300, 120, -26]
            ]
        }
    },
    {
        key: 65,
        vowels: {
            a: [
                [800, 80, 0],
                [1150, 90, -4],
                [2800, 120, -20],
                [3500, 130, -36],
                [4950, 140, -60]
            ],
            o: [
                [450, 70, 0],
                [800, 80, -9],
                [2830, 100, -16],
                [3500, 130, -28],
                [4950, 135, -55]
            ],
            u: [
                [325, 50, 0],
                [700, 60, -12],
                [2530, 170, -30],
                [3500, 180, -40],
                [4950, 200, -64]
            ]
        }
    },
    {
        key: 74,
        vowels: {
            a: [
                [800, 80, 0],
                [1150, 90, -6],
                [2900, 120, -32],
                [3900, 130, -20],
                [4950, 140, -50]
            ],
            o: [
                [450, 70, 0],
                [800, 80, -11],
                [2830, 100, -22],
                [3800, 130, -22],
                [4950, 135, -50]
            ],
            u: [
                [325, 50, 0],
                [700, 60, -16],
                [2700, 170, -35],
                [3800, 180, -40],
                [4950, 200, -60]
            ]
        }
    }
];

/** How a vowel is voiced at one root key. */
export interface VowelOptions {
    /** Mix of vowels by weight, interpolated formant by formant (e.g. `{ o: 0.5, u: 0.5 }`). */
    vowel: Partial<Record<Vowel, number>>;
    /** Factor on every bandwidth; an ensemble blurs the resonances. Default 1. */
    bandwidthScale?: number;
    /** Level of the voice-source resonance around the fundamental, in dB re F1. Default -6. */
    sourceDb?: number;
    /** Added to F3-F5 (the singer's formant region); negative values blend the voice into an ensemble. Default 0. */
    upperDb?: number;
}

function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

function tableAt(key: number, vowel: Vowel): FormantTable {
    const first = VoiceTypes[0];
    const last = VoiceTypes[VoiceTypes.length - 1];
    if (key <= first.key) {
        return first.vowels[vowel];
    }
    if (key >= last.key) {
        return last.vowels[vowel];
    }
    const i = VoiceTypes.findIndex(v => v.key > key);
    const lo = VoiceTypes[i - 1];
    const hi = VoiceTypes[i];
    const t = (key - lo.key) / (hi.key - lo.key);
    return lo.vowels[vowel].map((f, j) => {
        const g = hi.vowels[vowel][j];
        return [lerp(f[0], g[0], t), lerp(f[1], g[1], t), lerp(f[2], g[2], t)];
    });
}

/**
 * The formants of `options.vowel` sung at `rootKey`: the voice types' tables interpolated by key
 * (bass below 50, soprano above 74), vowels mixed by weight, plus a broad resonance around the
 * fundamental that stands for the voice source, whose energy sits below F1 on low notes.
 */
export function vowelFormants(rootKey: number, options: VowelOptions): Array<Formant> {
    const weights = Object.entries(options.vowel) as Array<[Vowel, number]>;
    const total = weights.reduce((s, [, w]) => s + w, 0);
    const mixed: FormantTable = [0, 1, 2, 3, 4].map(() => [0, 0, 0]);
    for (const [vowel, w] of weights) {
        tableAt(rootKey, vowel).forEach((f, j) => {
            for (let k = 0; k < 3; k++) {
                mixed[j][k] += (f[k] * w) / total;
            }
        });
    }
    const bw = options.bandwidthScale ?? 1;
    const f0 = 440 * Math.pow(2, (rootKey - 69) / 12);
    return [
        { hz: f0 * 1.2, bandwidthHz: f0 * 3, gainDb: options.sourceDb ?? -6 },
        ...mixed.map(([hz, bandwidthHz, gainDb], j) => ({
            hz,
            bandwidthHz: bandwidthHz * bw,
            gainDb: gainDb + (j >= 2 ? (options.upperDb ?? 0) : 0)
        }))
    ];
}
