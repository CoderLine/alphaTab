import type { FileSampleSpec, InstrumentZoneSpec, KeyRange } from 'src/manifest/Model';
import { fineTuneFor, loopEnvelope, noteKey, partData, splitKeyboard } from 'src/manifests/pilot/Shared';
import type { AnalysisSpec, DriveSpec, EqBand, LoopCrossfade, MasterSpec } from 'src/sources/Model';

/** A FreePats FSBS electric guitar variant: one repository per amp treatment, all from the same takes. */
export interface FsbsVariant {
    /** Source register id. */
    source: string;
    /** `freepats/<repo>` on GitHub. */
    repo: string;
    /** Pinned commit of `repo`. */
    commit: string;
    /** Absolute path of the part's data file. */
    dataFile: string;
    /** Master directory below the masters root; the small masters go to `<dir>-small`. */
    dir: string;
    /** Sample id and `shdr` name prefix, at most 7 characters. */
    prefix: string;
    /** File extension of the takes. Default `flac`. */
    extension?: string;
}

/** How long each master keeps the recording and where its loop is searched. */
export interface FsbsTake {
    /** Seconds kept at `key`. */
    seconds: (key: number, small: boolean) => number;
    /** Loop search window and lengths in seconds, given the kept length. */
    loop: (kept: number) => NonNullable<AnalysisSpec['loop']>;
    loopCrossfade: LoopCrossfade;
    /** Flattens each loop (`MasterSpec.flattenLoop`); every zone then carries the matching `loopEnvelope`. */
    flattenLoop?: boolean;
    /** Re-amps each master (`MasterSpec.drive`), given whether it is a soft take. */
    drive?: (soft: boolean) => DriveSpec;
    /** Preparation equaliser of every master (`MasterSpec.eq`), after the drive. */
    eq?: Array<EqBand>;
}

interface FsbsRoot {
    note: string;
    /** String the note is played on (1 = low E). */
    string: number;
    /** Whether a soft take exists (the source has it up to E4). */
    soft: boolean;
}

/** The sampled notes of the FSBS bridge-pickup sets, about every third semitone from C2 to C#6. */
const Roots: ReadonlyArray<FsbsRoot> = [
    ...(
        [
            ['C2', 1],
            ['E2', 1],
            ['F2', 1],
            ['A2', 2],
            ['C3', 2],
            ['D3', 3],
            ['E3', 3],
            ['G3', 4],
            ['B3', 5],
            ['C#4', 5],
            ['E4', 6]
        ] as const
    ).map(([note, string]) => ({ note, string, soft: true })),
    ...['G4', 'B4', 'C5', 'D5', 'F5', 'G#5', 'A#5', 'C#6'].map(note => ({ note, string: 6, soft: false }))
];

/** The source switches from the soft to the normal take at velocity 93. */
const SoftVelocities: KeyRange = [0, 92];
const NormalVelocities: KeyRange = [93, 127];
const MasterRate = 48000;

export interface FsbsSet {
    masters: Array<MasterSpec>;
    samples: Array<FileSampleSpec>;
    /** Every root: a soft and a normal zone where the source has a soft take, otherwise one zone that `singleTake` has adjusted. */
    mediumZones: Array<InstrumentZoneSpec>;
    /** Every other root, normal take only. */
    smallZones: Array<InstrumentZoneSpec>;
}

/**
 * Masters, samples and zones of one FSBS variant: first round-robin take of every note, downmixed to
 * mono, normalised per note across its takes, tuned by the measured sustain pitch.
 */
export function fsbsSet(variant: FsbsVariant, take: FsbsTake, singleTake: (zone: InstrumentZoneSpec) => void): FsbsSet {
    const data = partData(variant.dataFile);
    const masters: Array<MasterSpec> = [];
    const samples: Array<FileSampleSpec> = [];
    const keys = Roots.map(r => noteKey(r.note));
    const ranges = splitKeyboard(keys);
    const smallRoots = Roots.filter((_, i) => i % 2 === 0);
    const smallRanges = splitKeyboard(smallRoots.map(r => noteKey(r.note)));

    const add = (root: FsbsRoot, soft: boolean, small: boolean): InstrumentZoneSpec => {
        const key = noteKey(root.note);
        const kept = take.seconds(key, small);
        const name = `${root.note}_s${root.string}${soft ? '_soft' : ''}_01.${variant.extension ?? 'flac'}`;
        const stem = `${root.note.replace('#', 's')}${soft ? 'p' : 'f'}`;
        const file = `${variant.dir}${small ? '-small' : ''}/${stem}.wav`;
        masters.push({
            file,
            from: {
                url: `https://raw.githubusercontent.com/freepats/${variant.repo}/${variant.commit}/samples/bridge/${encodeURIComponent(name)}`,
                path: `${variant.source}/samples/bridge/${name}`
            },
            mono: true,
            length: Math.round(kept * MasterRate),
            fadeOutFrames: Math.round(0.02 * MasterRate),
            normalize: { group: `${small ? 'small ' : ''}${root.note}`, peakDb: -1 },
            loopCrossfade: take.loopCrossfade,
            flattenLoop: take.flattenLoop,
            drive: take.drive?.(soft),
            eq: take.eq,
            analysis: { loop: take.loop(kept), pitchHz: 440 * 2 ** ((key - 69) / 12) }
        });
        const analysis = data.masters[file];
        const id = `${variant.prefix}-${small ? 's' : 'm'}${stem}`;
        samples.push({
            id,
            name: `${variant.prefix} ${small ? 'S' : 'M'} ${stem}`,
            source: variant.source,
            file,
            rootKey: key,
            fineTune: fineTuneFor(analysis),
            loop: analysis?.loop ? { start: analysis.loop.start, end: analysis.loop.end } : undefined
        });
        return take.flattenLoop
            ? { sample: id, generators: loopEnvelope(analysis, MasterRate, take.loopCrossfade.seconds) }
            : { sample: id };
    };

    const mediumZones: Array<InstrumentZoneSpec> = [];
    Roots.forEach((root, i) => {
        if (root.soft) {
            mediumZones.push({ keyRange: ranges[i], velRange: SoftVelocities, ...add(root, true, false) });
            mediumZones.push({ keyRange: ranges[i], velRange: NormalVelocities, ...add(root, false, false) });
        } else {
            const zone: InstrumentZoneSpec = { keyRange: ranges[i], ...add(root, false, false) };
            singleTake(zone);
            mediumZones.push(zone);
        }
    });
    const smallZones = smallRoots.map((root, i) => ({ keyRange: smallRanges[i], ...add(root, false, true) }));
    return { masters, samples, mediumZones, smallZones };
}
