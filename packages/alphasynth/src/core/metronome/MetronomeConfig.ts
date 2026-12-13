/**
 * Per-bar configuration for the metronome and count-in engine.
 *
 * Uses a single MIDI percussion key for all beats with velocity-based
 * accentuation. This is more compatible across soundfonts (key 33 is
 * present in most GM banks) and produces a consistent timbre where the
 * accent is conveyed through dynamics, not different percussion sounds.
 *
 * All fields are mutable so `MetronomeGenerator` can update them in-place on
 * `setTimeSignature` and `setMetronomeAccentPattern` calls.
 *
 * @internal
 */
export class MetronomeConfig {
    /**
     * Default MIDI percussion key for all metronome beats.
     * GM key 33 = Metronome Click — a short, clean click present in most
     * GM percussion banks including FluidR3 and GeneralUser GS, the default SoundFont.
     */
    static readonly DefaultKey: number = 33;

    /** Default MIDI velocity for the first (down) beat of each bar. */
    static readonly DefaultStrongVelocity: number = 120;

    /** Default MIDI velocity for medium-accent beats (compound meters). */
    static readonly DefaultMediumVelocity: number = 90;

    /** Default MIDI velocity for regular (weak) beats. */
    static readonly DefaultWeakVelocity: number = 70;

    /** Number of beats in one bar (time signature numerator). Default: 4. */
    beatsPerBar: number = 4;

    /**
     * Beat unit denominator value (not the MIDI exponent).
     * 4 = quarter note, 8 = eighth note, 2 = half note, etc.
     * Derived from the MIDI FF 58 `denominatorExp` field: `beatUnit = 1 << denominatorExp`.
     * Default: 4 (quarter note).
     */
    beatUnit: number = 4;

    /**
     * Per-beat accent levels; length must equal `beatsPerBar`.
     * Values: 3 = strong, 2 = medium, 1 = weak.
     * Default: strong on beat 0, weak on all other beats (4/4 pattern).
     */
    accentPattern: Int32Array = new Int32Array([3, 1, 1, 1]);

    /** MIDI percussion key used for all metronome clicks. */
    key: number = MetronomeConfig.DefaultKey;

    /** MIDI velocity for the down-beat (strong accent). */
    strongVelocity: number = MetronomeConfig.DefaultStrongVelocity;

    /** MIDI velocity for medium-accent beats. */
    mediumVelocity: number = MetronomeConfig.DefaultMediumVelocity;

    /** MIDI velocity for regular (weak) beats. */
    weakVelocity: number = MetronomeConfig.DefaultWeakVelocity;
}
