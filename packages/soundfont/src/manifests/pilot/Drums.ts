import { join } from 'node:path';
import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import type {
    FileSampleSpec,
    GeneratorAmounts,
    InstrumentSpec,
    InstrumentZoneSpec,
    KeyRange,
    ManifestPart,
    OutputName,
    SampleOutputOptions,
    ZoneSpecBase
} from 'src/manifest/Model';
import { cancelDefaultModulator, DefaultModulator, overrideDefaultModulator } from 'src/manifest/Modulators';
import { PercussionBank } from 'src/manifest/Tiers';
import { timecents, velocityToAttenuation } from 'src/manifests/pilot/Shared';
import { AttenuationScale } from 'src/measure/Calibrate';
import type { MasterSpec } from 'src/sources/Model';

const DataFile = join(import.meta.dirname, 'drums.data.json');
const MasterRate = 44100;

interface Repo {
    source: string;
    cacheDir: string;
    url: string;
}

const BigRusty: Repo = {
    source: 'karoryfer-big-rusty-drums',
    cacheDir: 'karoryfer-big-rusty-drums',
    url: 'https://raw.githubusercontent.com/sfzinstruments/karoryfer.big-rusty-drums/f07ce00df34a46b6b08375be56fe116cf15782bc/Samples/'
};
const Frankensnare: Repo = {
    source: 'karoryfer-frankensnare',
    cacheDir: 'karoryfer-frankensnare',
    url: 'https://raw.githubusercontent.com/sfzinstruments/karoryfer.frankensnare/9151c2d79fcbb73c65d63f78918d4ba7abc91a81/Samples/'
};
const Virtuosity: Repo = {
    source: 'virtuosity-drums',
    cacheDir: 'virtuosity-drums',
    url: 'https://raw.githubusercontent.com/sfzinstruments/virtuosity_drums/9f04cf9a734527edfbb0a4eee1f674e45bbf71bc/Samples/'
};

/** One recorded articulation; its velocity layers are the source's `vl1..layers` takes (round robin 1). */
interface Piece {
    id: string;
    repo: Repo;
    /** Source path of one microphone of velocity layer `vl`, relative to the repo's `Samples/`. */
    mics: Array<{ path: (vl: number) => string; gainDb: number }>;
    /** Velocity layers the source has, evenly splitting 0-127. */
    layers: number;
    keptSeconds: number;
    fadeSeconds: number;
    /** Hi-hats and cymbals keep more bandwidth in the small output. */
    bright?: boolean;
    /** Medium keeps the overhead pair in stereo (small stores the mean); otherwise one mono mix. */
    stereo?: boolean;
}

/** Big Rusty Drums mic mixes after the publisher's "basic" program defaults. */
function brd(
    id: string,
    dir: string,
    prefix: string,
    mics: Array<[string, number]>,
    layers: number,
    kept: number,
    fade: number,
    bright?: boolean,
    stereo?: boolean
): Piece {
    return {
        id,
        repo: BigRusty,
        mics: mics.map(([mic, gainDb]) => ({ path: vl => `${dir}/${mic}/${prefix}_vl${vl}_rr1.flac`, gainDb })),
        layers,
        keptSeconds: kept,
        fadeSeconds: fade,
        bright,
        stereo
    };
}

const SnareMics: Array<[string, number]> = [
    ['btm', 0],
    ['top', -8.2],
    ['oh', -4.5]
];
const TomMics: Array<[string, number]> = [
    ['cl', 0],
    ['oh', -3.1]
];
const HatMics: Array<[string, number]> = [
    ['cl', 0],
    ['oh', 0]
];
const CymbalMics: Array<[string, number]> = [
    ['cl', -8],
    ['oh', 0]
];

const Pieces: ReadonlyArray<Piece> = [
    brd('kick', 'kick_24/kick', 'k', [['kick', 0]], 14, 1.2, 0.3),
    brd('kickopen', 'kick_24_nodamp/kick', 'k_nodamp', [['kick', 0]], 6, 1.6, 0.4),
    brd('snare', 'snare_14/center', 'sn_center', SnareMics, 10, 1.2, 0.3),
    brd('rimshot', 'snare_14/rimshot', 'sn_rims', SnareMics, 6, 1.2, 0.3),
    brd('sidestick', 'snare_14/sidestick', 'sn_ss', SnareMics, 4, 0.5, 0.15),
    brd('tom22', 'tom_22/center', 't22', TomMics, 7, 2.4, 0.6),
    brd('tom18', 'tom_18/center', 't18', TomMics, 8, 2.1, 0.5),
    brd('tom15', 'tom_15/center', 't15', TomMics, 7, 1.9, 0.5),
    brd('tom14', 'tom_14/center', 't14', TomMics, 6, 1.8, 0.5),
    brd('hhclosed', 'hihat_14/tc', 'ht_tc', HatMics, 8, 0.6, 0.15, true, true),
    brd('hhpedal', 'hihat_14/chik', 'ht_chik', HatMics, 5, 0.6, 0.15, true, true),
    brd('hhopen', 'hihat_14/open', 'ht_open', HatMics, 6, 2.5, 0.8, true, true),
    brd('crash', 'crash_17/cr', 'cr', CymbalMics, 5, 6, 2, true, true),
    brd('crashsizzle', 'crash_sizzle_17/cr', 'crs', CymbalMics, 6, 6, 2, true, true),
    brd('china', 'china_18/cn', 'cn', CymbalMics, 5, 4, 1.5, true, true),
    brd('ride', 'ride_22/rd', 'rd', CymbalMics, 10, 5, 1.5, true, true),
    brd('ridebell', 'ride_22/bl', 'rd_bl', CymbalMics, 4, 4, 1.5, true, true),
    brd('ridesizzle', 'ride_sizzle_19/rd', 'rds', CymbalMics, 10, 5, 1.5, true, true),
    {
        id: 'clap',
        repo: Frankensnare,
        mics: [{ path: () => 'xtra_claps/clap_stack_rr1.flac', gainDb: 0 }],
        layers: 1,
        keptSeconds: 0.6,
        fadeSeconds: 0.2
    },
    {
        id: 'tambourine',
        repo: Frankensnare,
        mics: [{ path: vl => `xtra_tamb/tamb_vl${vl}_rr1.flac`, gainDb: 0 }],
        layers: 5,
        keptSeconds: 1,
        fadeSeconds: 0.3,
        bright: true
    },
    {
        id: 'cowbell',
        repo: Virtuosity,
        mics: [
            { path: vl => `perc/close/cowbell/Cowbell1_Normal_v${vl}_rr1_Close.wav`, gainDb: 0 },
            { path: vl => `perc/oh/cowbell/Cowbell1_Normal_v${vl}_rr1_Overhead.wav`, gainDb: -3 }
        ],
        layers: 3,
        keptSeconds: 0.8,
        fadeSeconds: 0.25
    },
    {
        id: 'vibraslap',
        repo: Virtuosity,
        mics: [
            { path: () => 'perc/close/vibraslap/Vibraslap1_1_Hit_71_127_rr1_Close.wav', gainDb: 0 },
            { path: () => 'perc/oh/vibraslap/Vibraslap1_1_Hit_71_127_rr1_Overhead.wav', gainDb: -3 }
        ],
        layers: 1,
        keptSeconds: 2,
        fadeSeconds: 0.5
    }
];

/** Velocity splits per layer count; each layer plays the source take at three quarters of its range. */
const VelocitySplits: Readonly<Record<number, Array<KeyRange>>> = {
    1: [[0, 127]],
    2: [
        [0, 80],
        [81, 127]
    ],
    3: [
        [0, 63],
        [64, 100],
        [101, 127]
    ],
    4: [
        [0, 55],
        [56, 85],
        [86, 108],
        [109, 127]
    ]
};

/**
 * A drum key: the piece it plays and its programming. Pan in 0.1 %, audience perspective, mirroring
 * GeneralUser GS per key (hi-hat right, floor tom left).
 */
interface DrumKey {
    key: number;
    piece: string;
    medium: number;
    small: number;
    pan: number;
    /** Level change per output (medium, small) that meets the calibration target, in dB; at most 0. */
    gainDb: [number, number];
    coarseTune?: number;
    /** Fades the note out within this many seconds (volume envelope decay to silence). */
    chokeSeconds?: number;
    exclusiveClass?: number;
}

const HiHatClass = 1;

/**
 * Half the pan distance between the overhead channels of a stereo piece. Negative: Big Rusty's
 * overheads are in drummer's perspective (floor tom right), so the channels are swapped.
 */
const OverheadWidth = -250;

const Keys: ReadonlyArray<DrumKey> = [
    { key: 35, piece: 'kickopen', medium: 4, small: 1, pan: 0, gainDb: [-2, 0] },
    { key: 36, piece: 'kick', medium: 4, small: 2, pan: 0, gainDb: [-1.4, 0] },
    { key: 37, piece: 'sidestick', medium: 2, small: 1, pan: 0, gainDb: [-8.6, -10] },
    { key: 38, piece: 'snare', medium: 4, small: 2, pan: 0, gainDb: [-5.8, -5] },
    { key: 39, piece: 'clap', medium: 1, small: 1, pan: -93, gainDb: [-3.3, -1.7] },
    { key: 40, piece: 'rimshot', medium: 3, small: 1, pan: 0, gainDb: [-5.4, -3.5] },
    { key: 41, piece: 'tom22', medium: 3, small: 1, pan: -300, gainDb: [-7.2, -4.5] },
    { key: 42, piece: 'hhclosed', medium: 4, small: 1, pan: 176, gainDb: [-13.9, -9.8], exclusiveClass: HiHatClass },
    { key: 43, piece: 'tom18', medium: 3, small: 1, pan: -200, gainDb: [-10.8, -10.4] },
    { key: 44, piece: 'hhpedal', medium: 4, small: 1, pan: 176, gainDb: [-27.8, -16.6], exclusiveClass: HiHatClass },
    { key: 45, piece: 'tom15', medium: 3, small: 1, pan: -70, gainDb: [-10.1, -7.6], coarseTune: -2 },
    { key: 46, piece: 'hhopen', medium: 4, small: 1, pan: 176, gainDb: [-14.5, -13.6], exclusiveClass: HiHatClass },
    { key: 47, piece: 'tom15', medium: 3, small: 1, pan: 70, gainDb: [-8.7, -6.6] },
    { key: 48, piece: 'tom14', medium: 3, small: 1, pan: 200, gainDb: [-5.9, -4.1] },
    { key: 49, piece: 'crash', medium: 3, small: 1, pan: 210, gainDb: [-4.4, -1.5] },
    { key: 50, piece: 'tom14', medium: 3, small: 1, pan: 300, gainDb: [-8.2, -6.1], coarseTune: 3 },
    { key: 51, piece: 'ride', medium: 3, small: 1, pan: -206, gainDb: [-20.6, -15.9] },
    { key: 52, piece: 'china', medium: 3, small: 1, pan: -196, gainDb: [-11.5, -6.4] },
    { key: 53, piece: 'ridebell', medium: 3, small: 1, pan: -206, gainDb: [-11.6, -10.3] },
    { key: 54, piece: 'tambourine', medium: 2, small: 1, pan: 98, gainDb: [-12, -6.2] },
    { key: 55, piece: 'crash', medium: 3, small: 1, pan: -104, gainDb: [-8, -5.5], coarseTune: 7, chokeSeconds: 2.5 },
    { key: 56, piece: 'cowbell', medium: 2, small: 1, pan: 176, gainDb: [-13, -11.3] },
    { key: 57, piece: 'crashsizzle', medium: 3, small: 1, pan: -200, gainDb: [-14, -7.4] },
    { key: 58, piece: 'vibraslap', medium: 1, small: 1, pan: -343, gainDb: [-10.8, -8.9] },
    { key: 59, piece: 'ridesizzle', medium: 3, small: 1, pan: -186, gainDb: [-25.8, -18.5] }
];

/** Source take of a zone: the layer that holds three quarters into the zone's velocity range. */
export function sourceLayer(vel: KeyRange, layers: number): number {
    const v = vel[0] + 0.75 * (vel[1] - vel[0]);
    return Math.min(layers, Math.max(1, Math.ceil(((v + 1) * layers) / 128)));
}

/** `InitialAttenuation` (cB) that changes the level of a key by `gainDb`; gains above 0 are not reachable and give 0. */
export function keyAttenuation(gainDb: number): number {
    return Math.max(0, Math.round((-gainDb * 10) / AttenuationScale));
}

const masters: Array<MasterSpec> = [];
const samples: Array<FileSampleSpec> = [];
const sampleIds = new Map<string, FileSampleSpec>();

function sampleFor(piece: Piece, vl: number, output: OutputName): string {
    const id = `drum-${piece.id}-${vl}`;
    let sample = sampleIds.get(id);
    if (sample === undefined) {
        const file = `drums/${piece.id}_${vl}.wav`;
        const [main, ...rest] = piece.mics.map(m => ({
            from: { url: `${piece.repo.url}${m.path(vl)}`, path: `${piece.repo.cacheDir}/${m.path(vl)}` },
            gainDb: m.gainDb
        }));
        masters.push({
            file,
            from: main.from,
            mix: rest.map(m => ({ from: m.from, gainDb: m.gainDb - main.gainDb })),
            mono: piece.stereo !== true,
            length: Math.round(piece.keptSeconds * MasterRate),
            fadeOutFrames: Math.round(piece.fadeSeconds * MasterRate),
            gainDb: main.gainDb,
            normalize: { group: piece.id, peakDb: -1 },
            analysis: { onsetDb: -50, preRoll: 32 }
        });
        sample = {
            id,
            name: `Drum ${piece.id.slice(0, 11)} ${vl}`,
            source: piece.repo.source,
            file,
            rootKey: 60,
            outputs: { small: { include: false }, medium: { include: false } }
        };
        sampleIds.set(id, sample);
        samples.push(sample);
    }
    const options: SampleOutputOptions =
        output === 'small' && piece.bright ? { include: true, sampleRate: 32000, quality: 5 } : { include: true };
    if (output === 'small' && piece.stereo) {
        options.mono = true;
    }
    sample.outputs![output] = options;
    return id;
}

function zonesFor(output: OutputName): Array<InstrumentZoneSpec> {
    const zones: Array<InstrumentZoneSpec> = [];
    for (const k of Keys) {
        const piece = Pieces.find(p => p.id === k.piece)!;
        const count = output === 'medium' ? k.medium : k.small;
        const splits = VelocitySplits[count];
        const generators: GeneratorAmounts = {
            [GeneratorType.OverridingRootKey]: k.key,
            [GeneratorType.Pan]: k.pan,
            [GeneratorType.InitialAttenuation]: keyAttenuation(k.gainDb[output === 'medium' ? 0 : 1]),
            [GeneratorType.ReleaseVolEnv]: timecents(Math.min(8, piece.keptSeconds * 2))
        };
        if (k.coarseTune !== undefined) {
            generators[GeneratorType.CoarseTune] = k.coarseTune;
        }
        if (k.exclusiveClass !== undefined) {
            generators[GeneratorType.ExclusiveClass] = k.exclusiveClass;
        }
        if (k.chokeSeconds !== undefined) {
            generators[GeneratorType.DecayVolEnv] = timecents(k.chokeSeconds);
            generators[GeneratorType.SustainVolEnv] = 1000;
            generators[GeneratorType.ReleaseVolEnv] = timecents(k.chokeSeconds);
        }
        for (const vel of splits) {
            zones.push({
                keyRange: [k.key, k.key],
                velRange: vel,
                generators,
                stereoWidth: piece.stereo ? OverheadWidth : undefined,
                sample: sampleFor(piece, sourceLayer(vel, piece.layers), output)
            });
        }
    }
    return zones;
}

/** Reverb send as GeneralUser GS sets it for its drums; no chorus on drums. */
const sends = [
    ...overrideDefaultModulator(DefaultModulator.ReverbSend, 300),
    ...cancelDefaultModulator(DefaultModulator.ChorusSend)
];

const mediumGlobal: ZoneSpecBase = {
    modulators: [
        ...cancelDefaultModulator(DefaultModulator.VelocityToFilterCutoff),
        ...velocityToAttenuation(300),
        ...sends
    ]
};
const smallGlobal: ZoneSpecBase = {
    modulators: [
        ...overrideDefaultModulator(DefaultModulator.VelocityToFilterCutoff, -1200),
        ...velocityToAttenuation(400),
        ...sends
    ]
};

const instruments: Array<InstrumentSpec> = [
    { id: 'drums-medium', name: 'Standard Kit', outputs: ['medium'], global: mediumGlobal, zones: zonesFor('medium') },
    { id: 'drums-small', name: 'Standard Kit S', outputs: ['small'], global: smallGlobal, zones: zonesFor('small') }
];

/**
 * GM Standard Kit (128:0), keys 35-59, from Karoryfer Big Rusty Drums (one kit in one room; close
 * and overhead microphones mixed per take: mono for drums, stereo overheads for hi-hats and cymbals
 * in medium). Gaps: hand clap and tambourine from Karoryfer
 * Frankensnare, cowbell and vibraslap from Virtuosity Drums; electric snare is the Big Rusty rimshot,
 * splash the crash pitched up with a shortened decay; six toms from four drums by tuning. Closed,
 * pedal and open hi-hat share an exclusive class.
 */
export const DrumsPart: ManifestPart = {
    samples,
    instruments,
    presets: [
        {
            name: 'Standard',
            bank: PercussionBank,
            program: 0,
            zones: [{ instrument: 'drums-medium' }, { instrument: 'drums-small' }]
        }
    ],
    sources: { dataFile: DataFile, masters }
};
