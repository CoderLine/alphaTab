import { join } from 'node:path';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type {
    FileSampleSpec,
    GeneratorAmounts,
    InstrumentSpec,
    InstrumentZoneSpec,
    KeyRange,
    ManifestPart,
    ZoneSpecBase
} from 'src/manifest/Model';
import { cancelDefaultModulator, DefaultModulator, overrideDefaultModulator } from 'src/manifest/Modulators';
import {
    FullyOpenFilterFc,
    familySends,
    gmSends,
    loopEnvelope,
    NarrowStereoWidth,
    noteKey,
    partData,
    splitKeyboard,
    timecents,
    velocityToAttenuation
} from 'src/manifests/pilot/Shared';
import type { MasterSpec } from 'src/sources/Model';

const Source = 'salamander-grand-piano';
const Repo =
    'https://raw.githubusercontent.com/sfzinstruments/SalamanderGrandPiano/3382bf9496bba2486f5ab0de55a264d1dfc38404/Samples/';
const MasterRate = 48000;
const DataFile = join(import.meta.dirname, 'piano.data.json');

/** Salamander samples every minor third from A0 to C8. */
const Notes: ReadonlyArray<string> = [
    'A0',
    ...[1, 2, 3, 4, 5, 6, 7].flatMap(o => [`C${o}`, `D#${o}`, `F#${o}`, `A${o}`]),
    'C8'
];

/** Salamander velocity layer (1-16) per medium layer, each centred in the MIDI velocities it covers. */
const MediumLayers: ReadonlyArray<{ layer: number; vel: KeyRange }> = [
    { layer: 5, vel: [0, 64] },
    { layer: 11, vel: [65, 100] },
    { layer: 15, vel: [101, 127] }
];
const SmallLayer = 11;
/** The piano is the most exposed program, so medium stores it above the output default (q6). */
const MediumQuality = 8;

/** Seconds of natural decay kept per key: 2.8 s at middle C, halving every four octaves up. */
const DecaySecondsAt60 = 2.8;
const DecayHalvingKeys = 48;

function keptSeconds(key: number): number {
    return DecaySecondsAt60 * 2 ** (-(key - 60) / DecayHalvingKeys);
}

const data = partData(DataFile);
const ranges = splitKeyboard(Notes.map(n => noteKey(n)));
const smallNotes = Notes.filter((_, i) => i % 2 === 0);
const smallRanges = splitKeyboard(smallNotes.map(n => noteKey(n)));

const masters: Array<MasterSpec> = [];
const samples: Array<FileSampleSpec> = [];
const mediumZones: Array<InstrumentZoneSpec> = [];
const smallZones: Array<InstrumentZoneSpec> = [];

function addMaster(note: string, layer: number, small: boolean): InstrumentZoneSpec {
    const key = noteKey(note);
    const seconds = keptSeconds(key);
    const stem = `${note.replace('#', 's')}v${layer}`;
    const file = `${small ? 'salamander-small' : 'salamander'}/${stem}.wav`;
    masters.push({
        file,
        from: { url: `${Repo}${encodeURIComponent(`${note}v${layer}.flac`)}`, path: `${Source}/${note}v${layer}.flac` },
        mono: small,
        length: Math.round(seconds * MasterRate),
        fadeOutFrames: Math.round(0.02 * MasterRate),
        normalize: { group: small ? `small ${note}` : note, peakDb: -1 },
        flattenLoop: true,
        loopCrossfade: { seconds: 0.1, curve: 'auto' },
        analysis: {
            loop: {
                from: seconds * 0.5,
                to: seconds - 0.02,
                minSeconds: 0.15,
                maxSeconds: 0.6,
                trim: true,
                starts: 128
            }
        }
    });
    const loop = data.masters[file]?.loop;
    const id = `piano-${small ? 's' : 'm'}${stem}`;
    samples.push({
        id,
        name: `Piano ${small ? 'S' : 'M'} ${stem}`,
        source: Source,
        outputs: { medium: { quality: MediumQuality } },
        file,
        rootKey: key,
        loop: loop ? { start: loop.start, end: loop.end } : undefined
    });
    const zone: InstrumentZoneSpec = { sample: id, generators: loopEnvelope(data.masters[file], MasterRate, 0.1) };
    if (!small) {
        zone.stereoWidth = NarrowStereoWidth;
    }
    return zone;
}

Notes.forEach((note, i) => {
    for (const l of MediumLayers) {
        mediumZones.push({ keyRange: ranges[i], velRange: l.vel, ...addMaster(note, l.layer, false) });
    }
});
smallNotes.forEach((note, i) => {
    smallZones.push({ keyRange: smallRanges[i], ...addMaster(note, SmallLayer, true) });
});

const keyScale = Math.round(1200 / DecayHalvingKeys);
const envelope: GeneratorAmounts = {
    [GeneratorType.SampleModes]: LoopMode.Loop,
    [GeneratorType.HoldVolEnv]: timecents(DecaySecondsAt60 * 0.8),
    [GeneratorType.KeynumToVolEnvHold]: keyScale,
    [GeneratorType.DecayVolEnv]: timecents(14),
    [GeneratorType.KeynumToVolEnvDecay]: keyScale,
    [GeneratorType.SustainVolEnv]: 1000,
    [GeneratorType.ReleaseVolEnv]: timecents(0.7),
    ...familySends('piano')
};

/** Medium: three recorded layers carry the timbre, so velocity only scales the level. */
const mediumGlobal: ZoneSpecBase = {
    generators: { ...envelope, [GeneratorType.InitialAttenuation]: 311 },
    modulators: [
        ...cancelDefaultModulator(DefaultModulator.VelocityToFilterCutoff),
        ...velocityToAttenuation(480),
        ...gmSends()
    ]
};

/** Small: one recorded layer, so velocity darkens soft notes and spans the level range alone. */
const smallGlobal: ZoneSpecBase = {
    generators: {
        ...envelope,
        [GeneratorType.InitialAttenuation]: 313,
        [GeneratorType.InitialFilterFc]: FullyOpenFilterFc
    },
    modulators: [
        ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -2400),
        ...velocityToAttenuation(600),
        ...gmSends()
    ]
};

const instruments: Array<InstrumentSpec> = [
    { id: 'piano-medium', name: 'Grand Piano', outputs: ['medium'], global: mediumGlobal, zones: mediumZones },
    { id: 'piano-small', name: 'Grand Piano S', outputs: ['small'], global: smallGlobal, zones: smallZones }
];

/**
 * Acoustic Grand Piano (0) from the Salamander Grand Piano (Yamaha C5): medium stereo (narrowed to
 * `NarrowStereoWidth`), 30 zones in
 * minor thirds, three velocity layers; small mono, 15 zones, one layer with its own masters (mono mix,
 * normalised per note). The natural decay is kept for a key-dependent time, then a level-flattened
 * loop in the late decay continues under a volume envelope that decays at the loop's measured rate.
 */
export const PianoPart: ManifestPart = {
    samples,
    instruments,
    presets: [
        {
            name: 'Acoustic Grand',
            bank: 0,
            program: 0,
            zones: [{ instrument: 'piano-medium' }, { instrument: 'piano-small' }]
        }
    ],
    sources: { dataFile: DataFile, masters }
};
