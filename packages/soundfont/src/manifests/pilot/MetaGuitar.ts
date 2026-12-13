import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { GeneratorAmounts, KeyRange } from 'src/manifest/Model';
import { type SampledSet, sampledSet } from 'src/manifests/pilot/Sampled';
import { FullyOpenFilterFc, noteKey, timecents } from 'src/manifests/pilot/Shared';
import type { EqBand } from 'src/sources/Model';

/** One instrument of the Meta Open Sound collection, published as a zip of 48 kHz WAV takes per release. */
export interface MetaGuitarSpec {
    /** Source register id. */
    source: string;
    /** Release tag below `facebookincubator/Meta-open-sound`. */
    release: string;
    /** Zip asset of the release. */
    asset: string;
    /** File name stem of every take (`<stem>_String<string>_<layer>_<note>_01.wav`). */
    stem: string;
    dataFile: string;
    /** Master directory below the masters root. */
    dir: string;
    /** Sample id and `shdr` name prefix, at most 7 characters. */
    prefix: string;
    /**
     * Sampled notes ascending, each with the string it is taken from (`LowE`, `A`, `D`, `G`, `B`,
     * `HighE`) and optionally a fine tune for roots whose softest take defeats the tuning measurement.
     */
    roots: ReadonlyArray<readonly [note: string, string: string, fineTune?: number]>;
    /** Medium velocity layers: the take name and its velocities. */
    layers: ReadonlyArray<{ take: string; vel: KeyRange }>;
    /** The take of the small output. */
    smallTake: string;
    /** Preparation equaliser of every master (`MasterSpec.eq`). */
    eq?: Array<EqBand>;
}

/** Seconds of natural decay kept: 2.2 s at middle C, doubling every 30 keys down, at most 3.6 s; small keeps 45 %. */
const kept = (key: number, small: boolean): number => Math.min(3.6, 2.2 * 2 ** ((60 - key) / 30)) * (small ? 0.45 : 1);

/**
 * A sampled set of one Meta Open Sound guitar: every root one string's take, downmixed to mono (the
 * stereo takes correlate at 0.97 or more), the natural decay kept for a key-dependent time, then a
 * level-flattened loop. Every take is normalised on its own: the recorded level of a dynamic varies
 * by up to 20 dB between roots. Small plays every other root.
 */
export function metaGuitarSet(spec: MetaGuitarSpec): SampledSet {
    return sampledSet({
        source: spec.source,
        url: `https://github.com/facebookincubator/Meta-open-sound/releases/download/${spec.release}/${spec.asset}`,
        archive: true,
        cacheDir: spec.source,
        dataFile: spec.dataFile,
        dir: spec.dir,
        prefix: spec.prefix,
        masterRate: 48000,
        roots: spec.roots.map(([note, string, fineTune]) => {
            const name = note.replace('#', 's');
            return {
                stem: name,
                key: noteKey(note),
                path: take => `${spec.stem}_String${string}_${take}_${name}_01.wav`,
                fineTune
            };
        }),
        medium: { layers: spec.layers, mono: true, normalizeTakes: true },
        small: { take: spec.smallTake },
        seconds: kept,
        loop: seconds => ({
            from: seconds * 0.5,
            to: seconds - 0.02,
            minSeconds: 0.12,
            maxSeconds: 0.4,
            trim: true,
            starts: 128
        }),
        loopCrossfade: { seconds: 0.08, curve: 'auto' },
        flattenLoop: true,
        eq: spec.eq
    });
}

/** Volume envelope of a plucked string: hold through the kept decay, then the loop's measured decay rate. */
export const PluckedEnvelope: GeneratorAmounts = {
    [GeneratorType.SampleModes]: LoopMode.Loop,
    [GeneratorType.HoldVolEnv]: timecents(2),
    [GeneratorType.DecayVolEnv]: timecents(12),
    [GeneratorType.SustainVolEnv]: 1000,
    [GeneratorType.ReleaseVolEnv]: timecents(0.4),
    [GeneratorType.InitialFilterFc]: FullyOpenFilterFc
};
