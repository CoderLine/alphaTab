import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';

/**
 * Consumer contract for the MIDI-event subscription feature, an alternative
 * to subscribing to `SynthPlayer.midiEventsPlayed`.
 *
 * Implementations receive the batches of `SynthPlayer.midiEventsPlayed`:
 * events the output has played, filtered by the mask installed via
 * `SynthPlayer.setMidiEventsFilter`. Listener callbacks are invoked on the
 * main thread; the batch array may be retained.
 *
 * @internal
 */
export interface MidiEventsListener {
    onEvents(events: Array<MidiEvent>): void;
}
