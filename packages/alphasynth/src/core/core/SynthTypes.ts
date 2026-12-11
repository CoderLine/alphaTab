/**
 * SF2 generator identifiers (SF2 §8.1.3).
 *
 * Each value is the direct index into `IRegion.generators` (a `Float64Array`
 * of length `SynthConstants.GeneratorCount`). The same indices appear in the
 * raw `igen`/`pgen` binary records. Reserved/unused slots are kept so that
 * array indexing is always `generators[GeneratorType.X]` without offset math.
 *
 * Unit notes (abridged — see docs/reference/generators.md for full table):
 * - Timecents: unit where 1200 tc = 1 s × 2; 0 tc = 1 s.
 * - Absolute cents: `Hz = 8.176 × 2^(cents/1200)`.
 * - Centibels: `linear = 10^(-cB/200)`.
 *
 * @internal
 */
export enum GeneratorType {
    /** Fine sample start offset in samples, added to `shdr.start`. */
    StartAddrsOffset = 0,
    /** Fine sample end offset in samples, added to `shdr.end`. */
    EndAddrsOffset = 1,
    /** Fine loop-start offset in samples, added to `shdr.startLoop`. */
    StartloopAddrsOffset = 2,
    /** Fine loop-end offset in samples, added to `shdr.endLoop`. */
    EndloopAddrsOffset = 3,
    /** Coarse sample start offset in 32768-sample units, added to `shdr.start`. */
    StartAddrsCoarseOffset = 4,
    /** Modulation LFO pitch depth in cents. */
    ModLfoToPitch = 5,
    /** Vibrato LFO pitch depth in cents. */
    VibLfoToPitch = 6,
    /** Modulation envelope pitch depth in cents. */
    ModEnvToPitch = 7,
    /** Low-pass filter cutoff in absolute cents. Default 13500 (~20 kHz, fully open). */
    InitialFilterFc = 8,
    /** Low-pass filter resonance in centibels (0–960). */
    InitialFilterQ = 9,
    /** Modulation LFO filter-cutoff depth in cents. */
    ModLfoToFilterFc = 10,
    /** Modulation envelope filter-cutoff depth in cents. */
    ModEnvToFilterFc = 11,
    /** Coarse sample end offset in 32768-sample units, added to `shdr.end`. */
    EndAddrsCoarseOffset = 12,
    /** Modulation LFO volume depth in centibels (tremolo). */
    ModLfoToVolume = 13,
    Unused14 = 14,
    /** Chorus send level in 0.1 % units (0–1000). */
    ChorusEffectsSend = 15,
    /** Reverb send level in 0.1 % units (0–1000). */
    ReverbEffectsSend = 16,
    /** Stereo pan position in 0.1 % units (−500 = full left, +500 = full right). */
    Pan = 17,
    Unused18 = 18,
    Unused19 = 19,
    Unused20 = 20,
    /** Modulation LFO delay before onset in timecents. Default −12000 (~1 ms). */
    DelayModLFO = 21,
    /** Modulation LFO frequency in absolute cents. Default 0 (~8.2 Hz). */
    FreqModLFO = 22,
    /** Vibrato LFO delay before onset in timecents. Default −12000 (~1 ms). */
    DelayVibLFO = 23,
    /** Vibrato LFO frequency in absolute cents. Default 0 (~8.2 Hz). */
    FreqVibLFO = 24,
    /** Modulation envelope delay in timecents. Default −12000 (~1 ms). */
    DelayModEnv = 25,
    /** Modulation envelope attack in timecents. Default −12000 (~1 ms). */
    AttackModEnv = 26,
    /** Modulation envelope hold in timecents. */
    HoldModEnv = 27,
    /** Modulation envelope decay in timecents. */
    DecayModEnv = 28,
    /** Modulation envelope sustain level in 0.1 % (0 = full, 1000 = zero). */
    SustainModEnv = 29,
    /** Modulation envelope release in timecents. Default −12000 (~1 ms). */
    ReleaseModEnv = 30,
    /** Key-number scaling of mod-env hold, in timecents per key from MIDI 60. */
    KeynumToModEnvHold = 31,
    /** Key-number scaling of mod-env decay, in timecents per key from MIDI 60. */
    KeynumToModEnvDecay = 32,
    /** Volume envelope delay in timecents. Default −12000 (~1 ms). */
    DelayVolEnv = 33,
    /** Volume envelope attack in timecents. Default −12000 (~1 ms). */
    AttackVolEnv = 34,
    /** Volume envelope hold in timecents. */
    HoldVolEnv = 35,
    /** Volume envelope decay in timecents. */
    DecayVolEnv = 36,
    /**
     * Volume envelope sustain attenuation in centibels (0 = full volume, 1440 = silent).
     * Note: this is an attenuation value, not a level — higher means quieter.
     */
    SustainVolEnv = 37,
    /** Volume envelope release in timecents. Default −12000 (~1 ms). */
    ReleaseVolEnv = 38,
    /** Key-number scaling of vol-env hold, in timecents per key from MIDI 60. */
    KeynumToVolEnvHold = 39,
    /** Key-number scaling of vol-env decay, in timecents per key from MIDI 60. */
    KeynumToVolEnvDecay = 40,
    /**
     * Index into `inst[]` for the instrument this preset zone uses.
     * Zone-matching only: never copied into the resolved `IRegion.generators` array.
     */
    Instrument = 41,
    Unused42 = 42,
    /**
     * MIDI key range for zone matching, stored as packed `(hi << 8) | lo` bytes.
     * Default [0, 127]. Zone-matching only — not used by the voice engine.
     */
    KeyRange = 43,
    /**
     * MIDI velocity range for zone matching, stored as packed `(hi << 8) | lo` bytes.
     * Default [0, 127]. Zone-matching only — not used by the voice engine.
     */
    VelRange = 44,
    /** Coarse loop-start offset in 32768-sample units. */
    StartloopAddrsCoarseOffset = 45,
    /** MIDI key number override (0–127). Instrument zones only; preset zones ignore this. */
    Keynum = 46,
    /** Velocity override (0–127). Instrument zones only; preset zones ignore this. */
    Velocity = 47,
    /**
     * Initial volume attenuation in centibels.
     * ⚠ Implementation quirk (SF2 spec-test #11): multiply the raw generator value
     * by **0.4** before converting to linear gain — `actualCB = value × 0.4`.
     * This empirical factor corrects for widespread non-compliant soundfonts.
     */
    InitialAttenuation = 48,
    Unused49 = 49,
    /** Coarse loop-end offset in 32768-sample units. */
    EndloopAddrsCoarseOffset = 50,
    /** Coarse pitch offset in semitones (±120). */
    CoarseTune = 51,
    /** Fine pitch offset in cents (±99). */
    FineTune = 52,
    /**
     * Index into `shdr[]` for the sample this instrument zone plays.
     * Instrument zones only; preset zones ignore this.
     */
    SampleID = 53,
    /**
     * Loop behaviour flags; see `LoopMode`. Instrument zones only.
     * Bit 0 enables looping; bit 1 selects loop-until-release (value 3).
     */
    SampleModes = 54,
    Unused55 = 55,
    /**
     * Pitch scaling per MIDI key in cents/key. Default 100 (equal temperament).
     * Set to 0 for fixed-pitch drums; values other than 100 create stretched tuning.
     */
    ScaleTuning = 56,
    /**
     * Exclusive class for note stealing (0 = none, 1–127 = group).
     * All sounding voices in the same class are killed when a new note of that
     * class starts (e.g. open/closed hi-hat choke). Instrument zones only.
     */
    ExclusiveClass = 57,
    /**
     * MIDI key number used as the sample root pitch (overrides `shdr.originalPitch`).
     * Default −1 means "use the sample header". Instrument zones only.
     */
    OverridingRootKey = 58,
    Unused59 = 59,
    Unused60 = 60,
    /** Sentinel: total number of generator slots (not a valid generator index). */
    COUNT = 61
}

/**
 * Sample loop behaviour, stored in `GeneratorType.SampleModes` (SF2 §8.1.3 gen 54).
 * Value 2 is undefined by the spec and treated as `NoLoop`.
 *
 * @internal
 */
export enum LoopMode {
    /** Play from sample start to sample end once, then stop. */
    NoLoop = 0,
    /** Loop continuously between `loopStart` and `loopEnd` until voice ends. */
    Loop = 1,
    /**
     * Loop during note-on sustain; on note-off, stop looping and play through
     * to `sampleEnd` before the voice terminates.
     */
    LoopUntilRelease = 3
}

/**
 * DAHDSR envelope stage, advanced each control block by the volume and
 * modulation envelope processors (SF2 §8.1.1).
 *
 * @internal
 */
export enum EnvelopePhase {
    Delay = 0,
    Attack = 1,
    Hold = 2,
    Decay = 3,
    Sustain = 4,
    Release = 5,
    /** Voice has finished; amplitude is zero and the voice slot can be reclaimed. */
    Off = 6
}

/**
 * Sample interpolation quality used by the oscillator during pitch-shifted playback.
 * Higher modes improve alias rejection at the cost of CPU.
 *
 * @internal
 */
export enum InterpolationMode {
    /** Nearest-neighbour (no interpolation). Cheapest; audible aliasing above ~4 kHz. */
    None = 0,
    /** Linear interpolation between adjacent samples. Good balance of quality and cost. */
    Linear = 1,
    /** 4-point Catmull-Rom cubic spline. Reduces high-frequency aliasing at the cost of 4× more sample reads per output sample. */
    Cubic = 2
}

/**
 * How Bank Select MSB (CC0) and LSB (CC32) of a melodic channel combine into the bank number matched
 * against SF2 `phdr.wBank` (SF2 §7.2). Percussion channels select bank 128 in every mode.
 *
 * @internal
 */
export enum BankSelectMode {
    /** Roland GS: the bank is CC0; CC32 is ignored (FluidSynth `synth.midi-bank-select = gs`). */
    Gs = 0,
    /**
     * MMA 14-bit: the bank is CC0 × 128 + CC32 (0–16383). Both bytes are kept independently, so their
     * order does not matter and a byte not sent since the last controller reset counts as 0
     * (FluidSynth `synth.midi-bank-select = mma`).
     */
    Mma = 1
}

/**
 * Value of `shdr.sampleType` (SF2 §7.10), indicating whether a sample header
 * describes a mono sample or one channel of a stereo pair.
 * The `Rom*` variants flag samples stored in ROM (read-only hardware memory);
 * they are parsed but not synthesised by a software engine.
 *
 * @internal
 */
export enum SampleLinkType {
    Mono = 1,
    /** Right channel of a stereo pair; `shdr.sampleLink` points to the left channel. */
    Right = 2,
    /** Left channel of a stereo pair; `shdr.sampleLink` points to the right channel. */
    Left = 4,
    Linked = 8,
    RomMono = 0x8001,
    RomRight = 0x8002,
    RomLeft = 0x8004,
    RomLinked = 0x8008
}

/**
 * Modulator output transform applied after curve evaluation (SF2 §8.2.1,
 * `sfModTransOper` field). Only two values are defined; all others are reserved.
 *
 * @internal
 */
export enum TransformType {
    Linear = 0,
    /** Take the absolute value of the modulator output before accumulating. */
    AbsoluteValue = 2
}

/**
 * Source format of a loaded sound bank, set by `Sf2Reader` during parsing.
 * Determines how sample data is stored and whether deferred decoding is needed.
 *
 * @internal
 */
export enum SoundBankFormat {
    /** SF2: raw 16-bit PCM in the `smpl` chunk; samples are immediately playable. */
    SF2 = 0,
    /**
     * SF3: OGG/Vorbis-compressed streams in the `smpl` chunk.
     * `ISampleData.isReady()` returns `false` until decoding completes.
     */
    SF3 = 1,
    /** DLS (DownLoadable Sounds); not yet supported. */
    DLS = 2
}
