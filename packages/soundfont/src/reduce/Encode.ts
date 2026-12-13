import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { type BuildCache, decodeVorbisWithFfmpeg, encodeVorbis } from 'src/build/Ffmpeg';
import { repackVorbisStream } from 'src/build/Repack';
import type { Bank, BankSample } from 'src/reduce/Bank';

/** Where a sample's stream comes from when it is checked after re-packing. */
export type RepackCheck = 'alphaSynth' | 'alphaSynth+ffmpeg';

/**
 * Re-packs every stream of `bank` losslessly and applies the storage rule (a stream only when it is
 * smaller than the raw 16-bit PCM). `pcm` must be the decode of `ogg`.
 *
 * @throws Error when a re-packed stream decodes differently from its input.
 */
export function repackBank(bank: Bank, check: RepackCheck): Bank {
    const decoder = new VorbisDecoder();
    return {
        ...bank,
        samples: bank.samples.map(s => {
            if (s.ogg === null) {
                return s;
            }
            const ogg = repackVorbisStream(s.ogg);
            if (ogg !== s.ogg) {
                if (!sameArray(decoder.decode(ogg), s.pcm)) {
                    throw new Error(`re-packed stream of ${s.name} decodes differently in alphaSynth`);
                }
                if (
                    check === 'alphaSynth+ffmpeg' &&
                    !sameArray(decodeVorbisWithFfmpeg(ogg, 'vorbis'), decodeVorbisWithFfmpeg(s.ogg, 'vorbis'))
                ) {
                    throw new Error(`re-packed stream of ${s.name} decodes differently in ffmpeg`);
                }
            }
            return { ...s, ogg: ogg.length < s.pcm.length * 2 ? ogg : null };
        })
    };
}

/**
 * Encodes every sample's PCM with libvorbis at `quality(sample, index)`, re-packs it and applies the
 * storage rule. A sample whose quality is `null` stays raw. `pcm` is kept as the lossless source.
 *
 * @throws Error when a re-packed stream decodes differently from the encoder's stream.
 */
export function encodeBank(
    bank: Bank,
    quality: (s: BankSample, index: number) => number | null,
    cache: BuildCache
): Bank {
    const decoder = new VorbisDecoder();
    return {
        ...bank,
        samples: bank.samples.map((s, i) => {
            const q = quality(s, i);
            if (q === null || s.pcm.length === 0) {
                return { ...s, ogg: null };
            }
            const encoded = encodeVorbis(s.pcm, s.sampleRate, q, cache);
            const ogg = repackVorbisStream(encoded);
            if (ogg !== encoded && !sameArray(decoder.decode(ogg), decoder.decode(encoded))) {
                throw new Error(`re-packed stream of ${s.name} decodes differently in alphaSynth`);
            }
            return { ...s, ogg: ogg.length < s.pcm.length * 2 ? ogg : null };
        })
    };
}

/** Frames kept after the last frame a looping voice reads, for the interpolator's look-ahead. */
export const TrimMarginFrames: number = 8;

const AddressOffsets: ReadonlyArray<number> = [
    GeneratorType.StartAddrsOffset,
    GeneratorType.EndAddrsOffset,
    GeneratorType.StartloopAddrsOffset,
    GeneratorType.EndloopAddrsOffset,
    GeneratorType.StartAddrsCoarseOffset,
    GeneratorType.EndAddrsCoarseOffset,
    GeneratorType.StartloopAddrsCoarseOffset,
    GeneratorType.EndloopAddrsCoarseOffset
];

/**
 * Cuts each sample after the last frame any zone can play: a sample that every referencing zone
 * plays with `LoopMode.Loop` and without address offsets ends `TrimMarginFrames` after its loop
 * end; all others are kept whole. Streams are dropped (`ogg: null`).
 */
export function trimAfterLoop(bank: Bank): { bank: Bank; trimmedFrames: number } {
    const h = bank.hydra;
    const playedTo = new Array<number>(bank.samples.length).fill(-1);
    for (let i = 0; i < h.instHeaders.length - 1; i++) {
        const from = h.instHeaders[i].bagIndex;
        const to = h.instHeaders[i + 1].bagIndex;
        const zoneGens = (b: number) => h.instGens.slice(h.instBags[b].genIndex, h.instBags[b + 1].genIndex);
        const amount = (gens: Array<{ oper: number; amount: number }>, oper: number): number | undefined =>
            gens.find(g => g.oper === oper)?.amount;
        const first = zoneGens(from);
        const global = from < to && amount(first, GeneratorType.SampleID) === undefined ? first : [];
        for (let b = from; b < to; b++) {
            const gens = zoneGens(b);
            const sample = amount(gens, GeneratorType.SampleID);
            if (sample === undefined) {
                continue;
            }
            const value = (oper: number): number => amount(gens, oper) ?? amount(global, oper) ?? 0;
            const s = bank.samples[sample];
            if (value(GeneratorType.SampleModes) !== LoopMode.Loop || AddressOffsets.some(o => value(o) !== 0)) {
                playedTo[sample] = Number.POSITIVE_INFINITY;
                continue;
            }
            playedTo[sample] = Math.max(playedTo[sample], s.loopEnd);
        }
    }
    let trimmedFrames = 0;
    const samples = bank.samples.map((s, i) => {
        const keep = playedTo[i] < 0 ? s.pcm.length : Math.min(s.pcm.length, playedTo[i] + TrimMarginFrames);
        trimmedFrames += s.pcm.length - keep;
        return { ...s, pcm: keep < s.pcm.length ? s.pcm.slice(0, keep) : s.pcm, ogg: null };
    });
    return { bank: { ...bank, samples }, trimmedFrames };
}

export function sameArray(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
    if (a.length !== b.length) {
        return false;
    }
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) {
            return false;
        }
    }
    return true;
}
