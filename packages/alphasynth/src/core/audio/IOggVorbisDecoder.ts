import type { IOggVorbisDecodeJob } from '@coderline/alphasynth/core/audio/IOggVorbisDecodeJob';

/**
 * Decoder contract for OGG/Vorbis streams embedded in SF3 sound banks.
 *
 * Implementations receive a raw OGG/Vorbis byte stream for one sample and
 * must return the decoded 16-bit signed PCM samples as an `Int16Array`.
 * The returned array length must match the number of decoded sample frames.
 *
 * The engine decodes through `beginDecode` (resumable, bounded work per step) from
 * `Sf2SoundBank.decodeSamplesForPreset`; neither method is called on the audio render
 * thread, so heap allocation inside them is acceptable.
 *
 * @internal
 */
export interface IOggVorbisDecoder {
    /**
     * Decodes a single OGG/Vorbis stream into 16-bit signed PCM.
     *
     * @param data Raw OGG/Vorbis bytes for one sample (from the SF3 `smpl` chunk).
     * @returns Decoded 16-bit signed PCM samples (mono; one frame per element).
     */
    decode(data: Uint8Array): Int16Array;

    /**
     * Starts a resumable decode of one OGG/Vorbis stream; stepping the job to completion
     * yields the same PCM as {@link decode}. `data` must stay unmodified until the job is done.
     *
     * @param data Raw OGG/Vorbis bytes for one sample.
     */
    beginDecode(data: Uint8Array): IOggVorbisDecodeJob;
}
