/**
 * Shared MIDI event types and serialized event format used by the parser,
 * sequencer, and audio transport layers.
 */

/**
 * MIDI event types that the sequencer dispatches to the synthesizer.
 *
 * @internal
 */
export enum MidiEventType {
    NoteOff = 0,
    NoteOn = 1,
    ControlChange = 2,
    ProgramChange = 3,
    PitchBend = 4,
    /** Mid-song tempo change. param1 = microsecondsPerQuarterNote (MIDI FF 51 value). */
    TempoChange = 5,
    /**
     * Mid-song time-signature change. param1 = numerator (beats per bar),
     * param2 = denominatorExp (power-of-2 exponent: 2 = quarter, 3 = eighth).
     */
    TimeSignatureChange = 6,
    /**
     * Metronome beat click. param1 = MIDI percussion key (e.g. 37 strong,
     * 77 weak), param2 = velocity. Dispatched to
     * `ISynthesizer.triggerMetronomeBeat()`.
     */
    MetronomeClick = 7,
    /** Channel pressure (aftertouch). param1 = pressure (0–127). */
    ChannelPressure = 8,
    /** GM System On SysEx (F0 7E 7F 09 01 F7). Resets to GM defaults. */
    GmReset = 9,
    /** GS Reset SysEx (F0 41 10 42 12 40 00 7F 00 41 F7). Resets to GS defaults. */
    GsReset = 10,
    /**
     * GS percussion mode change (F0 41 10 42 12 40 1X 15 YY F7).
     * param1 = 1 (percussion) or 0 (melodic). channel = affected MIDI channel.
     */
    PercussionModeChange = 11,
    /** Universal real-time master volume (F0 7F 7F 04 01 LL MM F7). param1 = 14-bit volume. */
    MasterVolume = 12,
    /** GS Master Tuning SysEx (address 40 00 00). param1 = tuning in cents × 100 (offset by 10000). */
    MasterTuning = 13,
    /** GS Master Key Shift SysEx (address 40 00 05). param1 = semitones (signed, already decoded). */
    MasterKeyShift = 14,
    /** GS Reverb Type SysEx (address 40 01 30). param1 = reverb type (0–7). */
    ReverbType = 15,
    /** GS Chorus Type SysEx (address 40 01 38). param1 = chorus type (0–7). */
    ChorusType = 16
}

/**
 * A MIDI event serialized for transfer to the worklet.
 * `samplePosition` is pre-computed on the main thread at parse time;
 * the worklet sequencer never needs to do tick→sample math.
 * @record
 *
 * @internal
 */
export interface SerializedMidiEvent {
    /** Absolute sample position at which this event fires. */
    samplePosition: number;
    type: MidiEventType;
    /** MIDI channel index (0–15). */
    channel: number;
    /** key / cc number / program number / microseconds (context-dependent). */
    param1: number;
    /** velocity / cc value / pitch-bend LSB / denominatorExp (context-dependent). */
    param2: number;
}

/**
 * One preset + key filter to decode, serialized for cross-thread transfer.
 *
 * @record
 * @internal
 */
export interface SerializedDecodeRequest {
    midiBank: number;
    midiProgram: number;
    /** Keys actually played in the MIDI file, or `null` to decode all keys. */
    keys: Int32Array | null;
    /**
     * The velocity each entry of {@link keys} is played with, or `null` to decode every velocity
     * layer of the keys.
     */
    velocities: Int32Array | null;
}
