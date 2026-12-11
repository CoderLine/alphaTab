/**
 * Engine-wide compile-time constants shared across the synthesis pipeline.
 * Centralising these avoids magic numbers in hot-path code and makes
 * tuning (e.g. block size, pool limits) a single-site change.
 *
 * @internal
 */
export class SynthConstants {
    /**
     * Number of samples processed per control-rate tick.
     * Envelopes, LFOs, and modulators are updated once per block rather than
     * once per sample, giving a control rate of `DefaultSampleRate / ControlBlockSize`
     * (~689 Hz at 44100 Hz). Must be a power of two.
     */
    static readonly ControlBlockSize: int32 = 64;

    /** Standard CD-quality sample rate used when no rate is specified by the host. */
    static readonly DefaultSampleRate: number = 44100;

    /** Initial voice-pool capacity. The pool grows in `VoicePoolGrowthBatch` steps up to `VoicePoolHardMax`. */
    static readonly DefaultVoicePoolSize: number = 128;

    /** Number of voices added each time the pool needs to grow. */
    static readonly VoicePoolGrowthBatch: number = 32;

    /** Absolute ceiling on simultaneously active voices; growth stops here. */
    static readonly VoicePoolHardMax: number = 512;

    /**
     * Size of the per-region generator array (SF2 §8.1.3).
     * Indices 0–60 cover all defined and reserved generator slots;
     * `GeneratorType.COUNT` equals this value.
     */
    static readonly GeneratorCount: number = 61;

    /** Number of MIDI channels per port (always 16 per the MIDI specification). */
    static readonly MidiChannelsPerPort: number = 16;

    /** Minimum playback speed multiplier. At 0.125 the song plays at 1/8th tempo. */
    static readonly MinPlaybackSpeed: number = 0.125;

    /** Maximum playback speed multiplier. At 8.0 the song plays at 8x tempo. */
    static readonly MaxPlaybackSpeed: number = 8.0;

    /**
     * Linear gain of the mix (dry signal and effect returns) at unity master volume, the reference level a
     * master volume of 1.0 stands for. A single voice at 0 cB attenuation plays its sample at full scale
     * (SF2 §8.1.3 gen 48) and a song sums many voices: at 0.25 a typical multi-track song plays at about
     * −23 LUFS and the densest songs measured peak 2.5 dB below full scale.
     */
    static readonly OutputGain: number = 0.25;
}
