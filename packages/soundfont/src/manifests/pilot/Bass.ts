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
import {
    cancelDefaultModulator,
    DefaultModulator,
    GeneralController,
    type ModulatorSpec,
    overrideDefaultModulator
} from 'src/manifest/Modulators';
import {
    fineTuneFor,
    gmSends,
    loopEnvelope,
    noteKey,
    partData,
    splitKeyboard,
    timecents,
    velocityToAttenuation
} from 'src/manifests/pilot/Shared';
import type { MasterSpec } from 'src/sources/Model';

const Source = 'karoryfer-growlybass';
const Repo =
    'https://raw.githubusercontent.com/sfzinstruments/karoryfer.growlybass/4f483268fc66b5a6d5781d421c0d11b8d08d3fc6/sustain/';
const MasterRate = 44100;
const DataFile = join(import.meta.dirname, 'bass.data.json');
/** Growlybass names the low E string `e2`: its `c4` is MIDI key 48. */
const NameC4Key = 48;

/** Sustained notes, every minor third from the open E string up (EADG tuning). */
const Notes: ReadonlyArray<string> = [
    'e2',
    'gb2',
    'a2',
    'c3',
    'eb3',
    'gb3',
    'a3',
    'c4',
    'eb4',
    'gb4',
    'a4',
    'c5',
    'eb5'
];
const MediumLayers: ReadonlyArray<{ layer: string; vel: KeyRange }> = [
    { layer: 'p', vel: [0, 70] },
    { layer: 'f', vel: [71, 105] },
    { layer: 'ff', vel: [106, 127] }
];
const SmallLayer = 'f';
const KeptSeconds = 2.5;

const data = partData(DataFile);
const ranges = splitKeyboard(Notes.map(n => noteKey(n, NameC4Key)));
const smallNotes = Notes.filter((_, i) => i % 2 === 0);
const smallRanges = splitKeyboard(smallNotes.map(n => noteKey(n, NameC4Key)));

const masters: Array<MasterSpec> = [];
const samples: Array<FileSampleSpec> = [];
const mediumZones: Array<InstrumentZoneSpec> = [];
const smallZones: Array<InstrumentZoneSpec> = [];

function addMaster(note: string, layer: string, small: boolean): InstrumentZoneSpec {
    const key = noteKey(note, NameC4Key);
    const stem = `${note}_${layer}`;
    const file = `${small ? 'growlybass-small' : 'growlybass'}/${stem}.wav`;
    masters.push({
        file,
        from: { url: `${Repo}${stem}_rr1.wav`, path: `${Source}/sustain/${stem}_rr1.wav` },
        length: Math.round(KeptSeconds * MasterRate),
        fadeOutFrames: Math.round(0.02 * MasterRate),
        normalize: small ? { group: `small ${note}`, peakDb: -1 } : { group: note, peakDb: -0.5 },
        flattenLoop: true,
        loopCrossfade: { seconds: 0.05, curve: 'auto' },
        analysis: {
            loop: { from: 1.3, to: KeptSeconds - 0.02, minSeconds: 0.1, maxSeconds: 0.35, trim: true },
            pitchHz: 440 * 2 ** ((key - 69) / 12)
        }
    });
    const analysis = data.masters[file];
    const id = `bass-${small ? 's' : 'm'}${stem}`;
    samples.push({
        id,
        name: `Bass ${small ? 'S' : 'M'} ${stem}`,
        source: Source,
        file,
        rootKey: key,
        fineTune: fineTuneFor(analysis),
        loop: analysis?.loop ? { start: analysis.loop.start, end: analysis.loop.end } : undefined
    });
    return { sample: id, generators: loopEnvelope(analysis, MasterRate, 0.05) };
}

Notes.forEach((note, i) => {
    for (const { layer, vel } of MediumLayers) {
        mediumZones.push({ keyRange: ranges[i], velRange: vel, ...addMaster(note, layer, false) });
    }
});
smallNotes.forEach((note, i) => {
    smallZones.push({ keyRange: smallRanges[i], ...addMaster(note, SmallLayer, true) });
});

const shared: GeneratorAmounts = {
    [GeneratorType.SampleModes]: LoopMode.Loop,
    [GeneratorType.HoldVolEnv]: timecents(2),
    [GeneratorType.DecayVolEnv]: timecents(10),
    [GeneratorType.SustainVolEnv]: 1000,
    [GeneratorType.ReleaseVolEnv]: timecents(0.2),
    [GeneratorType.InitialFilterFc]: 10800,
    [GeneratorType.ModEnvToFilterFc]: 1800,
    [GeneratorType.AttackModEnv]: -12000,
    [GeneratorType.DecayModEnv]: timecents(0.5),
    [GeneratorType.SustainModEnv]: 1000,
    [GeneratorType.ReleaseModEnv]: timecents(0.2)
};

/** Harder plucks open the filter envelope further. */
const velocityToModEnvFc: ModulatorSpec = {
    source: { index: GeneralController.NoteOnVelocity },
    destination: GeneratorType.ModEnvToFilterFc,
    amount: 1200
};

const mediumGlobal: ZoneSpecBase = {
    generators: { ...shared, [GeneratorType.InitialAttenuation]: 140 },
    modulators: [
        ...cancelDefaultModulator(DefaultModulator.VelocityToFilterCutoff),
        velocityToModEnvFc,
        ...velocityToAttenuation(400),
        ...gmSends()
    ]
};

const smallGlobal: ZoneSpecBase = {
    generators: { ...shared, [GeneratorType.InitialAttenuation]: 150 },
    modulators: [
        ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1800),
        velocityToModEnvFc,
        ...velocityToAttenuation(700),
        ...gmSends()
    ]
};

const instruments: Array<InstrumentSpec> = [
    { id: 'bass-medium', name: 'Finger Bass', outputs: ['medium'], global: mediumGlobal, zones: mediumZones },
    { id: 'bass-small', name: 'Finger Bass S', outputs: ['small'], global: smallGlobal, zones: smallZones }
];

/**
 * Electric Bass (finger) (33) from Karoryfer Growlybass (Squier Jazz Bass, DI): medium 13 zones in
 * minor thirds with three velocity layers, small 7 zones with one layer normalised per note. 2.5 s of natural decay, then
 * a loop in the late decay under the volume envelope; a velocity-scaled filter envelope adds the pluck.
 */
export const BassPart: ManifestPart = {
    samples,
    instruments,
    presets: [
        {
            name: 'Fingered Bass',
            bank: 0,
            program: 33,
            zones: [{ instrument: 'bass-medium' }, { instrument: 'bass-small' }]
        }
    ],
    sources: { dataFile: DataFile, masters }
};
