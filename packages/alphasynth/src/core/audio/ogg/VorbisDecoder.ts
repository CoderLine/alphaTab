import type { IOggVorbisDecodeJob } from '@coderline/alphasynth/core/audio/IOggVorbisDecodeJob';
import type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
import { VorbisDecodeJob } from '@coderline/alphasynth/core/audio/ogg/VorbisDecodeJob';

/**
 * From-scratch OGG/Vorbis decoder implementing `IOggVorbisDecoder` (Vorbis I spec §4.3).
 *
 * Every decode is self-contained: the OGG container is parsed, the three Vorbis header
 * packets (identification, comment, setup) are processed, and the audio packets are decoded
 * via the IMDCT overlap-add pipeline. {@link beginDecode} exposes the work as a resumable
 * {@link VorbisDecodeJob}; {@link decode} runs one to completion.
 *
 * Spec reference: https://xiph.org/vorbis/doc/Vorbis_I_spec.html
 *
 * @internal
 */
export class VorbisDecoder implements IOggVorbisDecoder {
    /**
     * Decodes a single OGG/Vorbis stream into 16-bit signed PCM.
     *
     * @param data Raw OGG/Vorbis bytes for one sample.
     * @returns Decoded 16-bit signed PCM samples (mono; one frame per element).
     */
    decode(data: Uint8Array): Int16Array {
        const job = new VorbisDecodeJob(data);
        while (!job.isDone) {
            job.step(2147483647);
        }
        return job.result as Int16Array;
    }

    beginDecode(data: Uint8Array): IOggVorbisDecodeJob {
        return new VorbisDecodeJob(data);
    }
}
