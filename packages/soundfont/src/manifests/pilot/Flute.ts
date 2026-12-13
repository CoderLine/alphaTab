import { join } from 'node:path';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { FileSampleSpec, InstrumentZoneSpec, ManifestPart } from 'src/manifest/Model';
import { DefaultModulator, overrideDefaultModulator } from 'src/manifest/Modulators';
import {
    fineTuneFor,
    familySends,
    gmSends,
    noteKey,
    partData,
    splitKeyboard,
    timecents,
    velocityToAttenuation
} from 'src/manifests/pilot/Shared';
import type { MasterSpec } from 'src/sources/Model';

const Source = 'vsco2-ce';
const Repo =
    'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/440300901dfe9275fd84e0b7763af1f8443ae62e/Woodwinds/Flute/susvib/';
const MasterRate = 44100;
const DataFile = join(import.meta.dirname, 'flute.data.json');
/** VSCO names middle C `C3`. */
const NameC4Key = 72;

/** Sustained vibrato notes, C-E-A in every octave from the flute's low C. */
const Notes: ReadonlyArray<string> = ['C3', 'E3', 'A3', 'C4', 'E4', 'A4', 'C5', 'E5', 'A5', 'C6'];
const KeptSeconds = 1.7;

const data = partData(DataFile);
const roots = Notes.map(n => noteKey(n, NameC4Key));
const ranges = splitKeyboard(roots);

const masters: Array<MasterSpec> = [];
const samples: Array<FileSampleSpec> = [];
const zones: Array<InstrumentZoneSpec> = [];

Notes.forEach((note, i) => {
    const key = roots[i];
    const name = `LDFlute_susvib_${note}_v1_1.wav`;
    const file = `vsco-flute/${note}.wav`;
    masters.push({
        file,
        from: { url: `${Repo}${name}`, path: `${Source}/Woodwinds/Flute/susvib/${name}` },
        mono: true,
        length: Math.round(KeptSeconds * MasterRate),
        fadeOutFrames: Math.round(0.02 * MasterRate),
        normalize: { group: note, peakDb: -1.5 },
        loopCrossfade: { seconds: 0.15, curve: 'auto' },
        analysis: {
            onsetDb: -45,
            loop: { from: 0.7, to: KeptSeconds - 0.02, minSeconds: 0.35, maxSeconds: 0.9, trim: true },
            pitchHz: 440 * 2 ** ((key - 69) / 12)
        }
    });
    const analysis = data.masters[file];
    const id = `flute-${note}`;
    samples.push({
        id,
        name: `Flute ${note}`,
        source: Source,
        file,
        rootKey: key,
        fineTune: fineTuneFor(analysis),
        loop: analysis?.loop ? { start: analysis.loop.start, end: analysis.loop.end } : undefined
    });
    zones.push({ keyRange: ranges[i], sample: id });
});

/**
 * Flute (73) from the VSCO 2 CE flute (sustain with vibrato): 10 zones C-E-A per octave, one layer
 * in both outputs, looped in the sustain. Velocity darkens through the filter and scales the level.
 */
export const FlutePart: ManifestPart = {
    samples,
    instruments: [
        {
            id: 'flute',
            name: 'Flute',
            global: {
                generators: {
                    [GeneratorType.SampleModes]: LoopMode.Loop,
                    [GeneratorType.InitialAttenuation]: 163,
                    [GeneratorType.InitialFilterFc]: 12000,
                    [GeneratorType.ReleaseVolEnv]: timecents(0.3),
                    ...familySends('pipe')
                },
                modulators: [
                    ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -2400),
                    ...velocityToAttenuation(800),
                    ...gmSends()
                ]
            },
            zones
        }
    ],
    presets: [{ name: 'Flute', bank: 0, program: 73, zones: [{ instrument: 'flute' }] }],
    sources: { dataFile: DataFile, masters }
};
