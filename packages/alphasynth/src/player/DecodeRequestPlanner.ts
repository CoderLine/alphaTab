import type { SerializedDecodeRequest } from '@coderline/alphasynth/player/MidiEventType';
import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';

/**
 * Derives the SF3 sample-decode requests a MIDI event list needs.
 *
 * The worker runs it on every MIDI load and one-time preview; hosts use it to
 * request presets for events the worker has not seen (`SynthPlayer.decodeSamples`).
 *
 * @public
 */
export class DecodeRequestPlanner {
    private static readonly _percussionBank: number = 128;

    /**
     * One request per (bank, program) selected on a channel that plays a note.
     * Percussion presets (channel 9 of each port, or channels switched by a
     * percussion-mode event) are restricted to the keys played; melodic
     * presets decode all keys.
     *
     * @param events Events with absolute channel indices.
     * @param portCount Number of 16-channel ports the events address.
     */
    static fromEvents(events: Array<MidiEvent>, portCount: number): Array<SerializedDecodeRequest> {
        const channelCount = (portCount < 1 ? 1 : portCount) * 16;
        const banks = new Int32Array(channelCount);
        const programs = new Int32Array(channelCount);
        for (let ch = 9; ch < channelCount; ch += 16) {
            banks[ch] = DecodeRequestPlanner._percussionBank;
        }
        const presets = new Map<number, Set<number> | null>();
        for (const ev of events) {
            if (ev.type === 'controlChange' && ev.cc === 0) {
                if (ev.channel >= 0 && ev.channel < channelCount && ev.channel % 16 !== 9) {
                    banks[ev.channel] = ev.value;
                }
            } else if (ev.type === 'programChange') {
                if (ev.channel >= 0 && ev.channel < channelCount) {
                    programs[ev.channel] = ev.program;
                }
            } else if (ev.type === 'percussionMode') {
                if (ev.mode !== 0 && ev.channel >= 0 && ev.channel < channelCount) {
                    banks[ev.channel] = DecodeRequestPlanner._percussionBank;
                }
            } else if (ev.type === 'noteOn') {
                if (ev.velocity <= 0 || ev.channel < 0 || ev.channel >= channelCount) {
                    continue;
                }
                const bank = banks[ev.channel];
                const preset = bank * 256 + programs[ev.channel];
                if (bank === DecodeRequestPlanner._percussionBank) {
                    let keys = presets.get(preset) ?? null;
                    if (keys === null) {
                        keys = new Set<number>();
                        presets.set(preset, keys);
                    }
                    keys.add(ev.key);
                } else {
                    presets.set(preset, null);
                }
            }
        }
        const requests: Array<SerializedDecodeRequest> = [];
        for (const [preset, keys] of presets) {
            requests.push({
                midiBank: Math.floor(preset / 256),
                midiProgram: preset % 256,
                keys: keys !== null ? Int32Array.from(keys) : null
            });
        }
        return requests;
    }
}
