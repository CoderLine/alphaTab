import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import type { Bank, BankSample } from 'src/Bank';
import { type BuildCache, decodeWithLibvorbis, encodeVorbis } from 'src/Ffmpeg';
import { repackVorbisStream } from 'src/vorbis/repack';

/**
 * Encodes every sample's PCM with libvorbis at `quality(sample, index)`, re-packs the stream
 * losslessly and applies the storage rule: a sample keeps its stream only when the stream is
 * smaller than its raw 16-bit PCM. `pcm` is kept as the lossless source.
 *
 * @param libvorbisCheck whether a kept re-packed stream must also decode like the encoder's stream
 *   in libvorbis, not only in alphaSynth.
 * @throws Error when a kept re-packed stream decodes differently from the encoder's stream.
 */
export function encodeBank(
    bank: Bank,
    quality: (s: BankSample, index: number) => number,
    cache: BuildCache,
    libvorbisCheck: boolean
): Bank {
    const decoder = new VorbisDecoder();
    return {
        ...bank,
        samples: bank.samples.map((s, i) => {
            if (s.pcm.length === 0) {
                return { ...s, ogg: null };
            }
            const encoded = encodeVorbis(s.pcm, s.sampleRate, quality(s, i), cache);
            const ogg = repackVorbisStream(encoded);
            if (ogg.length >= s.pcm.length * 2) {
                return { ...s, ogg: null };
            }
            if (ogg !== encoded) {
                if (!sameArray(decoder.decode(ogg), decoder.decode(encoded))) {
                    throw new Error(`re-packed stream of ${s.name} decodes differently in alphaSynth`);
                }
                if (libvorbisCheck && !sameArray(decodeWithLibvorbis(ogg), decodeWithLibvorbis(encoded))) {
                    throw new Error(`re-packed stream of ${s.name} decodes differently in libvorbis`);
                }
            }
            return { ...s, ogg };
        })
    };
}

function sameArray(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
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
