// MIDI scene for the transport benchmark: sustained notes on melodic channels (one program each), retriggered every second.
import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';

export const TPB = 1000;
export const TEMPO = 500_000; // 120 BPM: 1 tick = 0.5 ms
export const SONG_TICKS = 240_000; // 120 s

export function buildScene(notesPerChannel: number, programs: number[]): MidiEvent[] {
    const ev: MidiEvent[] = [];
    const channels: number[] = [];
    for (let c = 0; c < 16 && channels.length < programs.length; c++) {
        if (c !== 9) {
            channels.push(c);
        }
    }
    channels.forEach((ch, i) => {
        ev.push({ ticks: 0, type: 'programChange', channel: ch, program: programs[i] });
        ev.push({ ticks: 0, type: 'controlChange', channel: ch, cc: 7, value: 40 });
    });
    for (let t = 0; t < SONG_TICKS; t += 2000) {
        channels.forEach((ch, i) => {
            for (let n = 0; n < notesPerChannel; n++) {
                const key = 36 + ((i * 7 + n * 5 + t / 2000) % 48);
                ev.push({ ticks: t, type: 'noteOn', channel: ch, key, velocity: 70 });
                ev.push({ ticks: t + 1990, type: 'noteOff', channel: ch, key });
            }
        });
    }
    ev.sort((a, b) => a.ticks - b.ticks);
    return ev;
}
