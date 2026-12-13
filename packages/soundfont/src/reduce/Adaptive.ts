import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { type BuildCache, encodeVorbis } from 'src/build/Ffmpeg';
import type { BankSample } from 'src/reduce/Bank';
import { analyzeReference, compareRenders, type Difference } from 'src/reduce/Compare';

/** Loop repetitions appended when a sample is judged, so errors at the loop junction are heard too. */
const LoopRepeats = 2;

/** When a sample's encoding counts as inaudible: no frame above the mask by more than 1.5 dB, and total NMR at most −10 dB. */
export function inaudible(d: Difference): boolean {
    return d.audibleFrames === 0 || (d.maxNmrDb <= 1.5 && d.totalNmrDb <= -10);
}

/** A sample's playback as interleaved stereo float: the whole sample, then `LoopRepeats` passes of its loop. */
function playback(pcm: ArrayLike<number>, loopStart: number, loopEnd: number): Float32Array {
    const looped = loopEnd > loopStart && loopEnd <= pcm.length;
    const frames = pcm.length + (looped ? LoopRepeats * (loopEnd - loopStart) : 0);
    const out = new Float32Array(frames * 2);
    for (let f = 0; f < frames; f++) {
        const i = f < pcm.length ? f : loopStart + ((f - pcm.length) % (loopEnd - loopStart));
        out[2 * f] = out[2 * f + 1] = pcm[i] / 32768;
    }
    return out;
}

/**
 * The lowest of `qualities` (ascending) whose libvorbis encoding of the sample is {@link inaudible}
 * against the sample's own masking at its native rate, or the highest when none is.
 */
export function lowestInaudibleQuality(
    s: BankSample,
    qualities: ReadonlyArray<number>,
    cache: BuildCache
): { quality: number; difference: Difference | null } {
    if (s.pcm.length === 0) {
        return { quality: qualities[qualities.length - 1], difference: null };
    }
    const ref = analyzeReference(playback(s.pcm, s.loopStart, s.loopEnd), s.sampleRate);
    const decoder = new VorbisDecoder();
    let last: Difference | null = null;
    for (const q of qualities) {
        const decoded = decoder.decode(encodeVorbis(s.pcm, s.sampleRate, q, cache));
        last = compareRenders(ref, playback(decoded, s.loopStart, s.loopEnd));
        if (inaudible(last)) {
            return { quality: q, difference: last };
        }
    }
    return { quality: qualities[qualities.length - 1], difference: last };
}
