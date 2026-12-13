import { join } from 'node:path';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { GeneratorAmounts, ManifestPart, ZoneSpecBase } from 'src/manifest/Model';
import { cancelDefaultModulator, DefaultModulator, overrideDefaultModulator } from 'src/manifest/Modulators';
import { type SampledRoot, sampledPart, sampledSet } from 'src/manifests/pilot/Sampled';
import { familySends, gmSends, noteKey, timecents, velocityToAttenuation } from 'src/manifests/pilot/Shared';

/** VSCO and VCSL name middle C `C3`. */
const NameC4Key = 72;
const Vsco = 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/440300901dfe9275fd84e0b7763af1f8443ae62e/';
const Vcsl = 'https://raw.githubusercontent.com/sgossner/VCSL/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/';

/** `pitch` overrides the key a take sounds at, where it differs from its file name. */
function roots(
    notes: Array<string>,
    path: (note: string, take: string) => string,
    pitch: Record<string, string> = {}
): Array<SampledRoot> {
    return notes.map(n => ({
        stem: n.replace('#', 's'),
        key: noteKey(pitch[n] ?? n, NameC4Key),
        path: take => path(n, take)
    }));
}

/**
 * A held wind note that settles `sustainDb` below its attack within a few seconds (the decay spans
 * 100 dB in `decaySeconds`) and fades out over `releaseSeconds`.
 */
function windEnvelope(sustainDb: number, decaySeconds: number, releaseSeconds: number): GeneratorAmounts {
    return {
        [GeneratorType.SampleModes]: LoopMode.Loop,
        [GeneratorType.AttackVolEnv]: timecents(0.01),
        [GeneratorType.DecayVolEnv]: timecents(decaySeconds),
        [GeneratorType.SustainVolEnv]: Math.round(sustainDb * 10),
        [GeneratorType.ReleaseVolEnv]: timecents(releaseSeconds)
    };
}

/** Delayed vibrato for takes recorded without it (the default modulation-wheel modulator deepens it). */
const vibrato: GeneratorAmounts = {
    [GeneratorType.DelayVibLFO]: timecents(0.5),
    [GeneratorType.FreqVibLFO]: Math.round(1200 * Math.log2(5.2 / 8.176)),
    [GeneratorType.VibLfoToPitch]: 12
};

function globals(
    envelope: GeneratorAmounts,
    medium: GeneratorAmounts,
    attenuation: [number, number]
): { mediumGlobal: ZoneSpecBase; smallGlobal: ZoneSpecBase } {
    return {
        mediumGlobal: {
            generators: { ...envelope, ...medium, [GeneratorType.InitialAttenuation]: attenuation[0] },
            modulators: [
                ...cancelDefaultModulator(DefaultModulator.VelocityToFilterCutoff),
                ...velocityToAttenuation(450),
                ...gmSends()
            ]
        },
        smallGlobal: {
            generators: { ...envelope, ...medium, [GeneratorType.InitialAttenuation]: attenuation[1] },
            modulators: [
                ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1500),
                ...velocityToAttenuation(600),
                ...gmSends()
            ]
        }
    };
}

const sustainLoop = (kept: number) => ({ from: 0.5, to: kept - 0.02, minSeconds: 0.3, maxSeconds: 0.8, trim: true });
const medium32k = { sampleRate: 32000 };

const hornData = join(import.meta.dirname, 'horn.data.json');
/** Takes per note in VSCO's sustained horn; notes with one take play it in both layers. */
const hornSingle = new Set(['A0', 'D4', 'F4']);

/**
 * French Horn (60) from the VSCO 2 CE F horn sustains: 11 zones from A0 to F4 (VSCO names), medium
 * mono at 32 kHz with the softest and a loud take, small every other root.
 */
export const FrenchHornPart: ManifestPart = sampledPart(
    sampledSet({
        source: 'vsco2-ce',
        url: Vsco,
        cacheDir: 'vsco2-ce',
        dataFile: hornData,
        dir: 'vsco-horn',
        prefix: 'Horn',
        masterRate: 44100,
        roots: roots(
            ['A0', 'C1', 'D#1', 'G1', 'A#1', 'D2', 'F2', 'A2', 'C3', 'D4', 'F4'],
            (n, take) => `Brass/F Horn/sus/MOHorn_sus_${n}_${hornSingle.has(n) ? 'v1' : take}_1.wav`
        ),
        medium: {
            layers: [
                { take: 'v1', vel: [0, 84] },
                { take: 'v3', vel: [85, 127] }
            ],
            mono: true,
            options: medium32k
        },
        small: { take: 'v1' },
        seconds: (_, small) => (small ? 1 : 1.5),
        loop: sustainLoop,
        loopCrossfade: { seconds: 0.15, curve: 'auto' }
    }),
    {
        id: 'horn',
        name: 'French Horn',
        ...globals({ ...windEnvelope(5, 20, 0.83), ...familySends('brass') }, {}, [239, 187]),
        presets: [{ name: 'French Horn', program: 60 }],
        dataFile: hornData
    }
);

const clarinetData = join(import.meta.dirname, 'clarinet.data.json');

/**
 * Clarinet (71) from the VSCO 2 CE clarinet long sustains: 11 zones, medium mono at 32 kHz with the
 * softest and loudest take. The takes named F#5 sound F5 (measured 1 semitone flat).
 */
export const ClarinetPart: ManifestPart = sampledPart(
    sampledSet({
        source: 'vsco2-ce',
        url: Vsco,
        cacheDir: 'vsco2-ce',
        dataFile: clarinetData,
        dir: 'vsco-clarinet',
        prefix: 'Clar',
        masterRate: 44100,
        roots: roots(
            ['D2', 'F2', 'A#2', 'D3', 'F3', 'A#3', 'D4', 'F4', 'A#4', 'D5', 'F#5'],
            (n, take) => `Woodwinds/Clarinet/susLong/DCClar_susLong_${n}_${take}_rr1_sum.wav`,
            { 'F#5': 'F5' }
        ),
        medium: {
            layers: [
                { take: 'v1', vel: [0, 84] },
                { take: 'v3', vel: [85, 127] }
            ],
            mono: true,
            options: medium32k
        },
        small: { take: 'v2' },
        seconds: (_, small) => (small ? 1 : 1.5),
        loop: sustainLoop,
        loopCrossfade: { seconds: 0.15, curve: 'auto' }
    }),
    {
        id: 'clarinet',
        name: 'Clarinet',
        ...globals({ ...windEnvelope(5, 25, 0.45), ...familySends('reed') }, vibrato, [285, 263]),
        presets: [{ name: 'Clarinet', program: 71 }],
        dataFile: clarinetData
    }
);

const saxData = join(import.meta.dirname, 'soprano-sax.data.json');

/**
 * Soprano Sax (64) from the VCSL saxello (a curved soprano saxophone) non-vibrato sustains: 8 zones,
 * medium mono at 32 kHz with two dynamics, with a delayed vibrato.
 */
export const SopranoSaxPart: ManifestPart = sampledPart(
    sampledSet({
        source: 'vcsl',
        url: Vcsl,
        cacheDir: 'vcsl',
        dataFile: saxData,
        dir: 'vcsl-saxello',
        prefix: 'SopSax',
        masterRate: 48000,
        roots: roots(
            ['A#2', 'D3', 'F#3', 'A#3', 'D4', 'F#4', 'A#4', 'E5'],
            (n, take) =>
                `Aerophones/Reed Aerophones/Saxello/Non-Vibrato/BrettSaxello_SusNV_MainSpirit_${n}_${take}_${take === 'vl2' ? 'rr2' : 'rr1'}.wav`
        ),
        medium: {
            layers: [
                { take: 'vl2', vel: [0, 90] },
                { take: 'vl3', vel: [91, 127] }
            ],
            mono: true,
            options: medium32k
        },
        small: { take: 'vl2' },
        seconds: (_, small) => (small ? 1 : 1.5),
        loop: sustainLoop,
        loopCrossfade: { seconds: 0.15, curve: 'auto' }
    }),
    {
        id: 'sopsax',
        name: 'Soprano Sax',
        ...globals({ ...windEnvelope(6, 17, 0.45), ...familySends('reed') }, vibrato, [278, 301]),
        presets: [{ name: 'Soprano Sax', program: 64 }],
        dataFile: saxData
    }
);

const piccoloData = join(import.meta.dirname, 'piccolo.data.json');

/**
 * Piccolo (72) from the VSCO 2 CE piccolo sustains (one take per note, every fourth or fifth from G4
 * to G6 in VSCO names): 5 zones, medium mono at 32 kHz, small the same roots, with a delayed vibrato.
 */
export const PiccoloPart: ManifestPart = sampledPart(
    sampledSet({
        source: 'vsco2-ce',
        url: Vsco,
        cacheDir: 'vsco2-ce',
        dataFile: piccoloData,
        dir: 'vsco-piccolo',
        prefix: 'Picc',
        masterRate: 44100,
        roots: roots(['G4', 'C5', 'G5', 'C6', 'G6'], (n, take) => `Woodwinds/Piccolo/Sus/piccolo_${n}_${take}.wav`),
        medium: { layers: [{ take: 'sustain1', vel: [0, 127] }], mono: true, options: medium32k },
        small: { take: 'sustain1', every: 1 },
        seconds: (_, small) => (small ? 1 : 1.5),
        loop: sustainLoop,
        loopCrossfade: { seconds: 0.15, curve: 'auto' }
    }),
    {
        id: 'piccolo',
        name: 'Piccolo',
        ...globals({ ...windEnvelope(8, 30, 0.49), ...familySends('pipe') }, vibrato, [239, 217]),
        presets: [{ name: 'Piccolo', program: 72 }],
        dataFile: piccoloData
    }
);
