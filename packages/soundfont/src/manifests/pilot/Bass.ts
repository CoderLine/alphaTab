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
import { DefaultModulator, overrideDefaultModulator } from 'src/manifest/Modulators';
import {
    bassFilter,
    BassVelocityToPluck,
    familySends,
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
/** The recorded decay falls about 10 dB in the first 0.3 s; a loop from 0.2 s holds the body before that. */
const KeptSeconds = 0.5;
const LoopFrom = 0.2;
/** Decay under the loop: 3 dB/s, about GeneralUser GS's rate in the bass register. */
const SustainDecaySeconds = 100 / 3;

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
            loop: { from: LoopFrom, to: KeptSeconds - 0.02, minSeconds: 0.1, maxSeconds: 0.3, trim: true },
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
    const envelope = loopEnvelope(analysis, MasterRate, 0.05);
    if (envelope[GeneratorType.DecayVolEnv] !== undefined) {
        envelope[GeneratorType.DecayVolEnv] = timecents(SustainDecaySeconds);
    }
    return { sample: id, generators: envelope };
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
    ...bassFilter(500, 0.15),
    [GeneratorType.SampleModes]: LoopMode.Loop,
    [GeneratorType.HoldVolEnv]: timecents(KeptSeconds),
    [GeneratorType.DecayVolEnv]: timecents(SustainDecaySeconds),
    [GeneratorType.SustainVolEnv]: 1000,
    [GeneratorType.ReleaseVolEnv]: timecents(0.4),
    ...familySends('bass')
};

const mediumGlobal: ZoneSpecBase = {
    generators: { ...shared, [GeneratorType.InitialAttenuation]: 0 },
    modulators: [
        ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -900),
        BassVelocityToPluck,
        ...velocityToAttenuation(400),
        ...gmSends()
    ]
};

const smallGlobal: ZoneSpecBase = {
    generators: { ...shared, [GeneratorType.InitialAttenuation]: 25 },
    modulators: [
        ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1500),
        BassVelocityToPluck,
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
 * minor thirds with three velocity layers, small 7 zones with one layer normalised per note. The
 * attack and first decay of the recording, then a loop on the body that decays slowly under the
 * volume envelope. Low-passed like GeneralUser GS's basses (`bassFilter`).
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
