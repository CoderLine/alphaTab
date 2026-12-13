import type {
    FileSampleSpec,
    InstrumentZoneSpec,
    KeyRange,
    ManifestPart,
    OutputName,
    SampleOutputOptions,
    ZoneSpecBase
} from 'src/manifest/Model';
import {
    type Doubling,
    fineTuneFor,
    loopEnvelope,
    partData,
    presetLayers,
    splitKeyboard
} from 'src/manifests/pilot/Shared';
import type { AnalysisSpec, EqBand, LoopCrossfade, MasterSpec } from 'src/sources/Model';

/** One sampled note of a multisampled source. */
export interface SampledRoot {
    /** Short stem for file and sample names, unique within the set (e.g. `vc-C2`). */
    stem: string;
    /** MIDI key the recording sounds at. */
    key: number;
    /** Source path of `take`, relative to the set's `url` and `cacheDir`. */
    path: (take: string) => string;
    /** `shdr.chPitchCorrection` in cents; omitted: the measured tuning (see `SampledSetSpec.tune`). */
    fineTune?: number;
}

/** A velocity layer of the medium output and the source take that plays it. */
export interface SampledLayer {
    take: string;
    vel: KeyRange;
}

/** A multisampled instrument from one pinned source repository. */
export interface SampledSetSpec {
    /** Source register id. */
    source: string;
    /** URL prefix (pinned commit) that `SampledRoot.path` is appended to; ends with `/`. With `archive`, the zip archive's URL. */
    url: string;
    /** `url` is a zip archive (e.g. a release asset) and `SampledRoot.path` names an entry of it. */
    archive?: boolean;
    /** Directory below the sources cache that `SampledRoot.path` is appended to. */
    cacheDir: string;
    /** Absolute path of the part's data file. */
    dataFile: string;
    /** Master directory below the masters root; the small masters go to `<dir>-small`. */
    dir: string;
    /** Sample id and `shdr` name prefix, at most 7 characters. */
    prefix: string;
    /** Native sample rate of the source files; frame counts refer to it. */
    masterRate: number;
    /** Ascending by key; the keyboard is split between neighbouring roots. */
    roots: ReadonlyArray<SampledRoot>;
    medium: {
        layers: ReadonlyArray<SampledLayer>;
        /** Downmix stereo sources (default: keep their channels). */
        mono?: boolean;
        /** `InstrumentZoneSpec.stereoWidth` of the stereo zones. */
        stereoWidth?: number;
        /**
         * Normalises every take on its own instead of all layers of a root together, for sources whose
         * recorded dynamics vary between roots; the level then follows velocity through the modulators only.
         */
        normalizeTakes?: boolean;
        options?: SampleOutputOptions;
    };
    small: {
        take: string;
        /** Keeps every `every`-th root, starting with the first. Default 2. */
        every?: number;
        options?: SampleOutputOptions;
    };
    /** Seconds kept of the recording at `key`. */
    seconds: (key: number, small: boolean) => number;
    /** Loop search per kept length; omitted for one-shot samples. */
    loop?: (kept: number) => NonNullable<AnalysisSpec['loop']>;
    loopCrossfade?: LoopCrossfade;
    /** Level-flattens each loop (`MasterSpec.flattenLoop`); every zone then carries the matching `loopEnvelope`. */
    flattenLoop?: boolean;
    /** Measures the sustain pitch and sets the fine tune. Default true. */
    tune?: boolean;
    fadeOutSeconds?: number;
    gainDb?: number;
    /** Preparation equaliser of every master (`MasterSpec.eq`). */
    eq?: Array<EqBand>;
}

export interface SampledSet {
    masters: Array<MasterSpec>;
    samples: Array<FileSampleSpec>;
    mediumZones: Array<InstrumentZoneSpec>;
    smallZones: Array<InstrumentZoneSpec>;
}

/**
 * Masters, samples and zones of a multisampled source: medium plays every root with its velocity
 * layers (normalised per root across the layers, so their level relation stays, unless
 * `normalizeTakes`), small every
 * `small.every`-th root with one take, downmixed to mono and normalised per root.
 */
export function sampledSet(spec: SampledSetSpec): SampledSet {
    const data = partData(spec.dataFile);
    const masters: Array<MasterSpec> = [];
    const samples: Array<FileSampleSpec> = [];
    const every = spec.small.every ?? 2;
    const smallRoots = spec.roots.filter((_, i) => i % every === 0);
    const ranges = splitKeyboard(spec.roots.map(r => r.key));
    const smallRanges = splitKeyboard(smallRoots.map(r => r.key));
    const fade = Math.round((spec.fadeOutSeconds ?? 0.02) * spec.masterRate);

    const add = (root: SampledRoot, take: string, small: boolean): InstrumentZoneSpec => {
        const kept = spec.seconds(root.key, small);
        const stem = `${root.stem}${small ? '' : `-${take}`}`;
        const file = `${spec.dir}${small ? '-small' : ''}/${stem}.wav`;
        const path = root.path(take);
        const analysis: AnalysisSpec = {};
        if (spec.loop) {
            analysis.loop = spec.loop(kept);
        }
        if (spec.tune !== false) {
            analysis.pitchHz = 440 * 2 ** ((root.key - 69) / 12);
        }
        masters.push({
            file,
            from: spec.archive
                ? { url: spec.url, path: `${spec.cacheDir}/${path}`, zipEntry: path }
                : {
                      url: `${spec.url}${path.split('/').map(encodeURIComponent).join('/')}`,
                      path: `${spec.cacheDir}/${path}`
                  },
            mono: small || spec.medium.mono === true,
            length: Math.round(kept * spec.masterRate),
            fadeOutFrames: fade,
            gainDb: spec.gainDb,
            normalize: {
                group: `${small ? 'small ' : ''}${root.stem}${spec.medium.normalizeTakes ? ` ${take}` : ''}`,
                peakDb: -1
            },
            loopCrossfade: spec.loopCrossfade,
            flattenLoop: spec.loop !== undefined && spec.flattenLoop === true ? true : undefined,
            eq: spec.eq,
            analysis
        });
        const stored = data.masters[file];
        const id = `${spec.prefix}-${small ? 's' : 'm'}${stem}`;
        const outputs: Partial<Record<OutputName, SampleOutputOptions>> = small
            ? { small: spec.small.options ?? {} }
            : { medium: spec.medium.options ?? {} };
        samples.push({
            id,
            name: `${spec.prefix} ${small ? 'S' : 'M'}${stem}`.slice(0, 17),
            source: spec.source,
            outputs,
            file,
            rootKey: root.key,
            fineTune: root.fineTune ?? fineTuneFor(stored),
            loop: spec.loop && stored?.loop ? { start: stored.loop.start, end: stored.loop.end } : undefined
        });
        const generators =
            spec.flattenLoop && spec.loop
                ? loopEnvelope(stored, spec.masterRate, spec.loopCrossfade?.seconds ?? 0)
                : undefined;
        return generators ? { sample: id, generators } : { sample: id };
    };

    const mediumZones: Array<InstrumentZoneSpec> = [];
    spec.roots.forEach((root, i) => {
        for (const layer of spec.medium.layers) {
            mediumZones.push({
                keyRange: ranges[i],
                velRange: layer.vel,
                stereoWidth: spec.medium.stereoWidth,
                ...add(root, layer.take, false)
            });
        }
    });
    const smallZones = smallRoots.map((root, i) => ({ keyRange: smallRanges[i], ...add(root, spec.small.take, true) }));
    return { masters, samples, mediumZones, smallZones };
}

/** Instrument naming and programming of a part built from one `SampledSet`. */
export interface SampledPartSpec {
    /** Instrument id stem; the instruments are `<id>-medium` and `<id>-small`. */
    id: string;
    /** `inst` name of the medium instrument, at most 17 characters (small appends ` S`). */
    name: string;
    mediumGlobal: ZoneSpecBase;
    smallGlobal: ZoneSpecBase;
    /** Presets playing both instruments; extra fields of a preset's zone apply to all of its zones. */
    presets: Array<{ name: string; program: number; zone?: ZoneSpecBase; doubling?: Doubling }>;
    dataFile: string;
}

/** A manifest part of one sampled set: a medium and a small instrument and the presets that play them. */
export function sampledPart(set: SampledSet, spec: SampledPartSpec): ManifestPart {
    const medium = `${spec.id}-medium`;
    const small = `${spec.id}-small`;
    return {
        samples: set.samples,
        instruments: [
            { id: medium, name: spec.name, outputs: ['medium'], global: spec.mediumGlobal, zones: set.mediumZones },
            { id: small, name: `${spec.name} S`, outputs: ['small'], global: spec.smallGlobal, zones: set.smallZones }
        ],
        presets: spec.presets.map(p => ({
            name: p.name,
            bank: 0,
            program: p.program,
            zones: [...presetLayers(medium, p.doubling, p.zone), ...presetLayers(small, p.doubling, p.zone)]
        })),
        sources: { dataFile: spec.dataFile, masters: set.masters }
    };
}
