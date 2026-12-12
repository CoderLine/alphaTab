import type { Song } from 'src/listen/Song';
import { SmfTicksPerQuarter, type TimedMidiEvent, writeSmf } from 'src/measure/Phrase';

/** Quarter-note ticks at the 120 bpm default tempo of the phrases. */
const Q = SmfTicksPerQuarter;

interface PhraseBuilder {
    events: Array<TimedMidiEvent>;
    note(tick: number, key: number, velocity: number, length: number): void;
    cc(tick: number, controller: number, value: number): void;
    bend(tick: number, value: number): void;
}

function builder(program: number): PhraseBuilder {
    const events: Array<TimedMidiEvent> = [
        { tick: 0, bytes: [0xb0, 0x00, 0x00] },
        { tick: 0, bytes: [0xc0, program & 0x7f] }
    ];
    return {
        events,
        note(tick, key, velocity, length) {
            events.push({ tick, bytes: [0x90, key, velocity] }, { tick: tick + length, bytes: [0x80, key, 0] });
        },
        cc(tick, controller, value) {
            events.push({ tick, bytes: [0xb0, controller, value] });
        },
        bend(tick, value) {
            events.push({ tick, bytes: [0xe0, value & 0x7f, (value >> 7) & 0x7f] });
        }
    };
}

/**
 * A solo line for lead programs on channel 1: staccato and legato runs over C3-C6 at mixed
 * velocities, a held note with a mod-wheel vibrato ramp and a whole-tone pitch bend.
 */
export function leadPhrase(program: number): Uint8Array {
    const p = builder(program);
    const riff = [60, 63, 65, 67, 70, 67, 65, 63];
    riff.forEach((k, i) => {
        p.note((i * Q) / 2, k, 70 + (i % 4) * 12, Q / 2 - 40);
    });
    const legato = [72, 74, 75, 77, 79, 82, 84, 79];
    legato.forEach((k, i) => {
        p.note(4 * Q + (i * Q) / 2, k, 96, Q / 2 + 20);
    });
    [48, 55, 60, 67].forEach((k, i) => {
        p.note(8 * Q + i * Q, k, 110, Q - 60);
    });
    const held = 12 * Q;
    p.note(held, 77, 100, 6 * Q);
    for (let i = 0; i <= 16; i++) {
        p.cc(held + Q + (i * Q) / 4, 1, Math.round((i * 100) / 16));
    }
    p.cc(held + 6 * Q, 1, 0);
    const bendAt = 19 * Q;
    p.note(bendAt, 74, 105, 3 * Q);
    for (let i = 0; i <= 8; i++) {
        p.bend(bendAt + Q / 2 + (i * Q) / 16, 8192 + Math.round((i * 8191) / 8));
    }
    p.bend(bendAt + 3 * Q + Q / 2, 8192);
    [86, 84, 82, 79, 77, 75, 72].forEach((k, i) => {
        p.note(23 * Q + (i * Q) / 4, k, 90, Q / 4 - 10);
    });
    p.note(25 * Q, 72, 100, 2 * Q);
    return writeSmf(p.events);
}

/**
 * A chord progression for pad programs on channel 1: Cmaj7, Am9, Fmaj7 (two bars each), Gsus4, G
 * (one bar each), then a low and a high voicing, released into each other, at velocities 60-110.
 */
export function padPhrase(program: number): Uint8Array {
    const p = builder(program);
    const chords: Array<{ keys: Array<number>; velocity: number; bars: number }> = [
        { keys: [48, 55, 59, 64], velocity: 80, bars: 2 },
        { keys: [45, 52, 59, 60, 67], velocity: 70, bars: 2 },
        { keys: [41, 48, 57, 64], velocity: 90, bars: 2 },
        { keys: [43, 50, 55, 60], velocity: 100, bars: 1 },
        { keys: [43, 50, 55, 59], velocity: 100, bars: 1 },
        { keys: [36, 43, 48], velocity: 110, bars: 2 },
        { keys: [72, 76, 79, 83], velocity: 60, bars: 2 }
    ];
    let tick = 0;
    for (const c of chords) {
        const span = c.bars * 4 * Q;
        for (const k of c.keys) {
            p.note(tick, k, c.velocity, span - Q / 8);
        }
        tick += span;
    }
    return writeSmf(p.events);
}

/** GM programs played as chords by `phraseSong`: pianos, organs, guitars, strings, ensembles, pads. */
function isChordal(program: number): boolean {
    return (
        program < 8 ||
        (program >= 16 && program < 32) ||
        (program >= 40 && program < 56) ||
        (program >= 88 && program < 96)
    );
}

/** The listening phrase of `program`, named by its program number. */
export function phraseSong(program: number): Song {
    return { name: String(program), midi: isChordal(program) ? padPhrase(program) : leadPhrase(program) };
}
