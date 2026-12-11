/**
 * Data structures produced by `MidiParser` from Standard MIDI File (SMF) data.
 * These types represent the parsed MIDI file before tick→sample conversion.
 */

/**
 * @record
 *
 * @internal
 */
export interface MidiTempoEvent {
    /** Absolute tick position of this tempo change. */
    ticks: number;
    /** Tempo in microseconds per beat (e.g. 500000 = 120 BPM). */
    microsecondsPerBeat: number;
}

/**
 * MIDI time signature meta-event (0xFF 0x58).
 * @record
 *
 * @internal
 */
export interface MidiTimeSigEvent {
    ticks: number;
    /** Numerator: beats per bar (e.g. 4 for 4/4). */
    numerator: number;
    /** Denominator as a power of 2 (e.g. 2 means quarter notes = 4/4 or 3/4). */
    denominatorPow: number;
}

/**
 * @internal
 */
export interface MidiNoteOnEvent {
    ticks: number;
    type: 'noteOn';
    channel: number;
    key: number;
    velocity: number;
}

/**
 * @internal
 */
export interface MidiNoteOffEvent {
    ticks: number;
    type: 'noteOff';
    channel: number;
    key: number;
}

/**
 * @internal
 */
export interface MidiControlChangeEvent {
    ticks: number;
    type: 'controlChange';
    channel: number;
    cc: number;
    value: number;
}

/**
 * @internal
 */
export interface MidiProgramChangeEvent {
    ticks: number;
    type: 'programChange';
    channel: number;
    program: number;
}

/**
 * @internal
 */
export interface MidiPitchBendEvent {
    ticks: number;
    type: 'pitchBend';
    channel: number;
    /** 14-bit value: 0–16383, centre = 8192. Matches the ISynthesizer.pitchBend() parameter. */
    value: number;
}

/**
 * Per-note pitch bend (MIDI 2.0 semantics) applied to the sounding and subsequent notes of one key on one channel.
 * It adds to the channel pitch bend and is cleared when that key receives a note-off.
 *
 * @internal
 */
export interface MidiNoteBendEvent {
    ticks: number;
    type: 'noteBend';
    channel: number;
    key: number;
    /** Unsigned 32-bit MIDI 2.0 pitch value: 0–4294967295, centre = 2147483648, scaled over the channel bend range like the 14-bit wheel. */
    value: number;
}

/**
 * @internal
 */
export interface MidiChannelPressureEvent {
    ticks: number;
    type: 'channelPressure';
    channel: number;
    /** Pressure value (0–127). */
    pressure: number;
}

/**
 * @internal
 */
export interface MidiGmResetEvent {
    ticks: number;
    type: 'gmReset';
    channel: number;
}

/**
 * @internal
 */
export interface MidiGsResetEvent {
    ticks: number;
    type: 'gsReset';
    channel: number;
}

/**
 * @internal
 */
export interface MidiPercussionModeEvent {
    ticks: number;
    type: 'percussionMode';
    channel: number;
    /** 1 = percussion (drum map 1), 2 = drum map 2, 0 = melodic. */
    mode: number;
}

/**
 * @internal
 */
export interface MidiMasterVolumeEvent {
    ticks: number;
    type: 'masterVolume';
    channel: number;
    /** 14-bit volume (0–16383). */
    volume: number;
}

/**
 * @internal
 */
export interface MidiMasterTuningEvent {
    ticks: number;
    type: 'masterTuning';
    channel: number;
    /** Tuning offset in cents (±100). */
    cents: number;
}

/**
 * @internal
 */
export interface MidiMasterKeyShiftEvent {
    ticks: number;
    type: 'masterKeyShift';
    channel: number;
    /** Transposition in semitones (−24 to +24). */
    semitones: number;
}

/**
 * @internal
 */
export interface MidiReverbTypeEvent {
    ticks: number;
    type: 'reverbType';
    channel: number;
    /** GS reverb type (0–7). */
    reverbType: number;
}

/**
 * @internal
 */
export interface MidiChorusTypeEvent {
    ticks: number;
    type: 'chorusType';
    channel: number;
    /** GS chorus type (0–7). */
    chorusType: number;
}

/**
 * Mid-song tempo change, synthesized by the sequencer from the tempo map.
 * Not present in the wire format (MidiFile.events) — created internally during
 * sequencer load.
 *
 * @internal
 */
export interface MidiTempoChangeEvent {
    ticks: number;
    type: 'tempoChange';
    /** Always 0 (tempo changes are global, not per-channel). */
    channel: number;
    /** Tempo in microseconds per beat (e.g. 500000 = 120 BPM). */
    microsecondsPerBeat: number;
}

/**
 * Mid-song time signature change, synthesized by the sequencer from the time
 * signature map. Not present in the wire format — created internally during
 * sequencer load.
 *
 * @internal
 */
export interface MidiTimeSignatureChangeEvent {
    ticks: number;
    type: 'timeSignatureChange';
    /** Always 0 (time signature changes are global, not per-channel). */
    channel: number;
    /** Beats per bar (e.g. 4 for 4/4). */
    numerator: number;
    /** Denominator as a power of 2 (e.g. 2 = quarter notes). */
    denominatorPow: number;
}

/**
 * Metronome beat click. The sequencer generates one per beat of the
 * time-signature map unless the loaded events contain clicks of their own:
 * then exactly those clicks play (alphaTab places them bar by bar, so pick-up
 * bars keep their beats) and the count-in aligns to them. Create explicit
 * clicks with `MidiSequencer.metronomeClick`. Never reaches a MIDI channel.
 *
 * @internal
 */
export interface MidiMetronomeClickEvent {
    ticks: number;
    type: 'metronomeClick';
    /** Always 0 (metronome is global, not per-channel). */
    channel: number;
    /** MIDI percussion key of the click sample. */
    key: number;
    /** Velocity (0–127); accented beats use a higher velocity. */
    velocity: number;
    /** 0-based beat within the bar (0 = downbeat), alphaTab's metronome counter. */
    beatInBar: number;
    /** Length of the beat in ticks. */
    durationTicks: number;
}

/**
 * Application event carried through the sequencer: never rendered, reported
 * through `SynthPlayer.midiEventsPlayed` when the output plays its tick (e.g.
 * alphaTab's `AlphaTabRest` markers). `id` and `value` are opaque to the synthesizer.
 *
 * @internal
 */
export interface MidiUserEvent {
    ticks: number;
    type: 'userEvent';
    /** Channel the event belongs to (informational). */
    channel: number;
    /** Application-defined event kind. */
    id: number;
    /** Application-defined payload. */
    value: number;
}

/**
 * @discriminated type
 *
 * @internal
 */
export type MidiEvent =
    | MidiNoteOnEvent
    | MidiNoteOffEvent
    | MidiControlChangeEvent
    | MidiProgramChangeEvent
    | MidiPitchBendEvent
    | MidiNoteBendEvent
    | MidiChannelPressureEvent
    | MidiGmResetEvent
    | MidiGsResetEvent
    | MidiPercussionModeEvent
    | MidiMasterVolumeEvent
    | MidiMasterTuningEvent
    | MidiMasterKeyShiftEvent
    | MidiReverbTypeEvent
    | MidiChorusTypeEvent
    | MidiTempoChangeEvent
    | MidiTimeSignatureChangeEvent
    | MidiMetronomeClickEvent
    | MidiUserEvent;

/**
 * Parsed representation of a Standard MIDI File (format 0 or 1).
 * @record
 *
 * @internal
 */
export interface MidiFile {
    format: number;
    ticksPerBeat: number;
    /** Tempo map sorted by tick ascending. First entry is the initial tempo. */
    tempoMap: MidiTempoEvent[];
    /** Time signature events sorted by tick ascending. */
    timeSigMap: MidiTimeSigEvent[];
    /** All tracks merged and sorted by tick ascending. Channel indices are absolute (port remapped). */
    events: MidiEvent[];
    /** Tick position of the last event. */
    durationTicks: number;
    /** Number of MIDI ports detected from Port Prefix meta-events (0xFF 0x21). Minimum 1. */
    portCount: number;
}
