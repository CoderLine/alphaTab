import type { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { Channel } from '@coderline/alphasynth/core/synthesis/Channel';
import type { ChannelTransposition } from '@coderline/alphasynth/player/ChannelTransposition';
import type { SerializedDecodeRequest } from '@coderline/alphasynth/player/MidiEventType';
import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';

/**
 * Derives the SF3 sample-decode requests a MIDI event list needs.
 *
 * The worker runs it on every MIDI load and one-time preview; hosts use it to
 * request presets for events the worker has not seen (`SynthPlayer.decodeSamples`).
 *
 * @internal
 */
export class DecodeRequestPlanner {
    private static readonly _percussionBank: number = 128;

    /**
     * One request per (bank, program) played on a channel that plays a note, restricted to the
     * (key, velocity) pairs the preset plays: a zone no played note selects is not decoded. Keys are
     * shifted by `transposition` as the sequencer shifts them before the synthesizer selects zones.
     *
     * @param events Events with absolute channel indices.
     * @param portCount Number of 16-channel ports the events address.
     * @param bankSelectMode How the synthesizer combines CC0 and CC32 into banks.
     * @param transposition Key shift per channel the events play with, or `null` for none.
     * @param programOverrides Programs by channel played instead of the bank and program of the events.
     */
    static fromEvents(
        events: Array<MidiEvent>,
        portCount: number,
        bankSelectMode: BankSelectMode,
        transposition: ChannelTransposition | null,
        programOverrides: Map<number, number>
    ): Array<SerializedDecodeRequest> {
        const channelCount = (portCount < 1 ? 1 : portCount) * 16;
        const bankMsb = new Int32Array(channelCount);
        const bankLsb = new Int32Array(channelCount);
        const percussion = new Uint8Array(channelCount);
        const programs = new Int32Array(channelCount);
        const shifts = new Int32Array(channelCount);
        for (let ch = 9; ch < channelCount; ch += 16) {
            percussion[ch] = 1;
        }
        if (transposition !== null) {
            for (let ch = 0; ch < channelCount; ch++) {
                shifts[ch] = transposition.keyShift(ch);
            }
        }
        const presets = new Map<number, Set<number>>();
        for (const ev of events) {
            if (ev.type === 'controlChange' && (ev.cc === 0 || ev.cc === 32)) {
                if (ev.channel >= 0 && ev.channel < channelCount) {
                    if (ev.cc === 0) {
                        bankMsb[ev.channel] = ev.value;
                    } else {
                        bankLsb[ev.channel] = ev.value;
                    }
                }
            } else if (ev.type === 'programChange') {
                if (ev.channel >= 0 && ev.channel < channelCount) {
                    programs[ev.channel] = ev.program;
                }
            } else if (ev.type === 'percussionMode') {
                if (ev.channel >= 0 && ev.channel < channelCount) {
                    percussion[ev.channel] = ev.mode !== 0 ? 1 : 0;
                }
            } else if (ev.type === 'noteOn') {
                if (ev.velocity <= 0 || ev.channel < 0 || ev.channel >= channelCount) {
                    continue;
                }
                const key = ev.key + shifts[ev.channel];
                if (key < 0 || key > 127) {
                    continue;
                }
                const liveProgram = programOverrides.get(ev.channel) ?? -1;
                let bank = 0;
                if (percussion[ev.channel] !== 0) {
                    bank = DecodeRequestPlanner._percussionBank;
                } else if (liveProgram < 0) {
                    bank = Channel.melodicBank(bankSelectMode, bankMsb[ev.channel], bankLsb[ev.channel]);
                }
                const preset = bank * 256 + (liveProgram >= 0 ? liveProgram : programs[ev.channel]);
                let notes = presets.get(preset);
                if (notes === undefined) {
                    notes = new Set<number>();
                    presets.set(preset, notes);
                }
                notes.add(key * 128 + (ev.velocity > 127 ? 127 : ev.velocity));
            }
        }
        const requests: Array<SerializedDecodeRequest> = [];
        for (const [preset, notes] of presets) {
            const keys = new Int32Array(notes.size);
            const velocities = new Int32Array(notes.size);
            let i = 0;
            for (const note of notes) {
                keys[i] = Math.floor(note / 128);
                velocities[i] = note % 128;
                i++;
            }
            requests.push({
                midiBank: Math.floor(preset / 256),
                midiProgram: preset % 256,
                keys,
                velocities
            });
        }
        return requests;
    }
}
