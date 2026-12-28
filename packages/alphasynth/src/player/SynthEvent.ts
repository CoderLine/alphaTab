import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';

/**
 * Internal event used by the sequencer during playback. Wraps a `MidiEvent`
 * with its pre-computed absolute sample position for sample-accurate dispatch.
 *
 * Created during {@link MidiSequencer.load} by converting each MIDI event's
 * tick position to a sample position using the tempo map. Not part of the
 * public API — only used inside the worker.
 *
 * @record
 *
 * @internal
 */
export interface SynthEvent {
    /** Absolute sample position at which this event fires (computed from tick via tempo map). */
    samplePosition: number;
    /** The original MIDI event with all its typed fields. */
    midiEvent: MidiEvent;
}
