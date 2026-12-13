/** Bank number of the percussion kits. */
export const PercussionBank: number = 128;

/** One step of a test phrase: keys pressed together, held, then released. */
export interface PhraseNote {
    keys: Array<number>;
    velocity: number;
}

/** A sequence of notes, each held for `holdSeconds` and followed by `releaseSeconds` of release. */
export interface Phrase {
    notes: Array<PhraseNote>;
    holdSeconds: number;
    releaseSeconds: number;
}

/** Keys a program is measured at (low, typical, high) and where they come from. */
export interface ProgramRegister {
    keys: [number, number, number];
    /** Whether the phrase ends with a major triad on the typical key, for programs that play chords. */
    chord: boolean;
    source: string;
}

/**
 * Velocities of the register phrase: alphaTab's mp, f and ff (`MidiUtils.dynamicToVelocity`). Scores
 * without dynamics play f; over the 8 test songs the 10th/50th/90th velocity percentiles of most
 * programs lie at 79–95/95/95–111.
 */
export const RegisterVelocities: ReadonlyArray<number> = [63, 95, 111];

const InstrumentRange = 'instrument range (orchestration practice)';
const SongQuantiles = (songs: string): string =>
    `10th/50th/90th key percentile over ${songs} (≥ 200 notes in ≥ 2 of the 8 test songs)`;

/** Per GM family (program / 8): the register of its typical member, from the family's instrument ranges. */
const FamilyRegisters: ReadonlyArray<ProgramRegister> = [
    { keys: [48, 60, 72], chord: true, source: 'GM family Piano: C3–C5' },
    { keys: [60, 72, 84], chord: false, source: 'GM family Chromatic Percussion: C4–C6 (mallets)' },
    { keys: [48, 60, 72], chord: true, source: 'GM family Organ: C3–C5' },
    { keys: [45, 57, 69], chord: true, source: 'GM family Guitar: A2–A4' },
    { keys: [28, 35, 43], chord: false, source: 'GM family Bass: E1–G2 (4-string bass)' },
    { keys: [55, 67, 79], chord: false, source: 'GM family Strings: G3–G5 (violin/viola)' },
    { keys: [48, 62, 74], chord: true, source: 'GM family Ensemble: C3–D5 (string section)' },
    { keys: [48, 60, 72], chord: false, source: 'GM family Brass: C3–C5' },
    { keys: [55, 65, 76], chord: false, source: 'GM family Reed: G3–E5' },
    { keys: [64, 74, 86], chord: false, source: 'GM family Pipe: E4–D6 (flute)' },
    { keys: [60, 72, 84], chord: false, source: 'GM family Synth Lead: C4–C6' },
    { keys: [48, 60, 72], chord: true, source: 'GM family Synth Pad: C3–C5' },
    { keys: [48, 60, 72], chord: false, source: 'GM family Synth Effects: C3–C5' },
    { keys: [55, 67, 79], chord: false, source: 'GM family Ethnic: G3–G5' },
    { keys: [48, 60, 72], chord: false, source: 'GM family Percussive: C3–C5' },
    { keys: [48, 60, 72], chord: false, source: 'GM family Sound Effects: C3–C5' }
];

/** Programs whose register differs from their family's, by instrument range or by the test songs. */
const ProgramRegisters: ReadonlyMap<number, ProgramRegister> = new Map<number, ProgramRegister>([
    [0, { keys: [47, 62, 74], chord: true, source: SongQuantiles('pachelbel, Dichterliebe, Mozart, nightwish') }],
    [24, { keys: [47, 54, 62], chord: true, source: SongQuantiles('Bach BWV 999, pachelbel') }],
    [25, { keys: [46, 55, 63], chord: true, source: SongQuantiles('fade-to-black, nightwish') }],
    [30, { keys: [45, 57, 74], chord: true, source: SongQuantiles('iron-waltz, canon, fade-to-black, nightwish') }],
    [33, { keys: [30, 33, 42], chord: false, source: SongQuantiles('canon, fade-to-black, pachelbel') }],
    [40, { keys: [60, 72, 84], chord: false, source: `violin, ${InstrumentRange}` }],
    [41, { keys: [53, 64, 76], chord: false, source: `viola, ${InstrumentRange}` }],
    [42, { keys: [41, 53, 65], chord: false, source: `cello, ${InstrumentRange}` }],
    [43, { keys: [29, 38, 50], chord: false, source: `contrabass (sounding), ${InstrumentRange}` }],
    [44, { keys: [48, 62, 74], chord: true, source: 'string section, as GM family Ensemble' }],
    [45, { keys: [48, 62, 74], chord: true, source: 'string section, as GM family Ensemble' }],
    [46, { keys: [48, 64, 79], chord: false, source: `harp, ${InstrumentRange}` }],
    [47, { keys: [41, 46, 52], chord: false, source: `timpani F2–E3, ${InstrumentRange}` }],
    [48, { keys: [48, 62, 74], chord: true, source: SongQuantiles('canon, fade-to-black, nightwish') }],
    [52, { keys: [55, 67, 76], chord: true, source: `SATB choir, ${InstrumentRange}` }],
    [53, { keys: [55, 67, 76], chord: true, source: `SATB choir, ${InstrumentRange}` }],
    [54, { keys: [55, 67, 76], chord: true, source: `SATB choir, ${InstrumentRange}` }],
    [55, { keys: [48, 60, 72], chord: false, source: 'orchestra hit, C3–C5' }],
    [56, { keys: [58, 67, 77], chord: false, source: `trumpet, ${InstrumentRange}` }],
    [57, { keys: [41, 53, 65], chord: false, source: `trombone, ${InstrumentRange}` }],
    [58, { keys: [29, 38, 50], chord: false, source: `tuba, ${InstrumentRange}` }],
    [59, { keys: [58, 67, 77], chord: false, source: `trumpet, ${InstrumentRange}` }],
    [60, { keys: [46, 58, 70], chord: false, source: `French horn (sounding), ${InstrumentRange}` }],
    [61, { keys: [48, 60, 72], chord: true, source: 'brass section, C3–C5' }],
    [62, { keys: [48, 60, 72], chord: true, source: 'synth brass, C3–C5' }],
    [63, { keys: [48, 60, 72], chord: true, source: 'synth brass, C3–C5' }],
    [64, { keys: [60, 70, 80], chord: false, source: `soprano sax (sounding), ${InstrumentRange}` }],
    [65, { keys: [53, 63, 74], chord: false, source: `alto sax (sounding), ${InstrumentRange}` }],
    [66, { keys: [46, 56, 67], chord: false, source: `tenor sax (sounding), ${InstrumentRange}` }],
    [67, { keys: [39, 49, 60], chord: false, source: `baritone sax (sounding), ${InstrumentRange}` }],
    [68, { keys: [60, 70, 81], chord: false, source: `oboe, ${InstrumentRange}` }],
    [69, { keys: [55, 64, 74], chord: false, source: `English horn (sounding), ${InstrumentRange}` }],
    [70, { keys: [36, 48, 60], chord: false, source: `bassoon, ${InstrumentRange}` }],
    [71, { keys: [52, 64, 76], chord: false, source: `clarinet (sounding), ${InstrumentRange}` }],
    [72, { keys: [74, 86, 98], chord: false, source: `piccolo (sounding), ${InstrumentRange}` }],
    [74, { keys: [72, 79, 88], chord: false, source: `soprano recorder (sounding), ${InstrumentRange}` }],
    [78, { keys: [72, 84, 96], chord: false, source: `tin whistle, ${InstrumentRange}` }],
    [104, { keys: [48, 60, 72], chord: false, source: `sitar, ${InstrumentRange}` }],
    [105, { keys: [48, 60, 72], chord: true, source: `banjo, ${InstrumentRange}` }],
    [107, { keys: [48, 60, 72], chord: false, source: `koto, ${InstrumentRange}` }],
    [108, { keys: [60, 72, 84], chord: false, source: `kalimba, ${InstrumentRange}` }],
    [109, { keys: [60, 67, 76], chord: false, source: `bagpipe chanter, ${InstrumentRange}` }],
    [112, { keys: [72, 84, 96], chord: false, source: 'tinkle bell, C5–C7' }],
    [116, { keys: [36, 48, 60], chord: false, source: 'taiko, C2–C4' }],
    [117, { keys: [40, 52, 64], chord: false, source: 'melodic tom, E2–E4' }],
    [118, { keys: [40, 52, 64], chord: false, source: 'synth drum, E2–E4' }]
]);

/** The register GM program `program` (0–127) is typically played in. */
export function programRegister(program: number): ProgramRegister {
    return ProgramRegisters.get(program) ?? FamilyRegisters[program >> 3];
}

/**
 * The register-aware loudness phrase of a melodic program: its three register keys at each of
 * {@link RegisterVelocities}, then, for chord-playing programs, a major triad on the typical key at f.
 */
export function registerPhrase(program: number): Phrase {
    const register = programRegister(program);
    const notes: Array<PhraseNote> = [];
    for (const k of register.keys) {
        for (const v of RegisterVelocities) {
            notes.push({ keys: [k], velocity: v });
        }
    }
    if (register.chord) {
        const k = register.keys[1];
        notes.push({ keys: [k, k + 4, k + 7], velocity: RegisterVelocities[1] });
    }
    return { notes, holdSeconds: 1, releaseSeconds: 1 };
}

/** The A1 loudness phrase for one drum key at velocities 40/80/110. */
export function drumPhrase(key: number): Phrase {
    return { notes: [40, 80, 110].map(v => ({ keys: [key], velocity: v })), holdSeconds: 1, releaseSeconds: 1 };
}

/** MIDI channel a preset is played on: 10 (index 9) for percussion kits, 1 otherwise. */
export function channelFor(bank: number): number {
    return bank === PercussionBank ? 9 : 0;
}
