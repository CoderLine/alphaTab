import type { IOggVorbisDecodeJob } from '@coderline/alphasynth/core/audio/IOggVorbisDecodeJob';
import type { DecodedSampleData } from '@coderline/alphasynth/core/soundfont/DecodedSampleData';

/**
 * Describes which samples to decode from an SF3 sound bank.
 *
 * Pass to `ISynthesizer.decodeSamples` / `Sf2SoundBank.decodeSamplesForPreset`
 * to request on-demand OGG/Vorbis decoding. Decoding is synchronous; the
 * samples decoded by a call are available for playback when it returns.
 * With {@link maxStreams} or {@link maxPackets} set, a call does a bounded amount of
 * work and reports what is left in {@link pendingStreams}; repeating the same request
 * resumes where the previous call stopped, including in the middle of a stream.
 *
 * @internal
 */
export class SampleDecodeRequest {
    /** MIDI bank number of the preset to decode (0–127 melodic, 128 percussion). */
    midiBank: number = 0;
    /** MIDI program number of the preset to decode (0–127). */
    midiProgram: number = 0;
    /**
     * Specific MIDI keys to decode, or `null` to decode all keys in the preset.
     * When non-null, only regions that cover at least one key in this array
     * are decoded.
     */
    keys: Int32Array | null = null;
    /**
     * The velocity each entry of {@link keys} is played with, or `null` for every velocity. When
     * non-null, a region is decoded only if one (key, velocity) pair lies in its key and velocity range.
     */
    velocities: Int32Array | null = null;
    /**
     * Upper bound of OGG streams one call decodes; 0 decodes everything the
     * request covers. Bounds the time a single call blocks its thread.
     */
    maxStreams: number = 0;
    /**
     * Upper bound of decode work units (audio packets; stream setup counts as a few) one call
     * spends; 0 is unbounded. A stream in progress is carried over to the next call, so a call
     * overshoots the bound only by the indivisible setup of a stream.
     */
    maxPackets: number = 0;
    /** Output: work units spent by the last call. */
    spentPackets: number = 0;
    /** Output: streams decoded by the last call. */
    decodedStreams: number = 0;
    /** Output: covered streams the last call left undecoded because of {@link maxStreams}. */
    pendingStreams: number = 0;
    /**
     * Resume state owned by the decoding call chain: the stream in progress.
     * @internal
     */
    resumeJob: IOggVorbisDecodeJob | null = null;
    /**
     * Resume state: the sample the {@link resumeJob} decodes into.
     * @internal
     */
    resumeSample: DecodedSampleData | null = null;
}
