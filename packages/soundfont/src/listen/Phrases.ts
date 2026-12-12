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

/** Plays `keys` as a down strum (low to high) or up strum, `spread` ticks between strings. */
function strum(
    p: PhraseBuilder,
    tick: number,
    keys: Array<number>,
    velocity: number,
    length: number,
    up = false
): void {
    const ordered = up ? [...keys].reverse() : keys;
    const spread = 12;
    ordered.forEach((k, i) => {
        p.note(tick + i * spread, k, velocity - i * 2, length - i * spread);
    });
}

/**
 * A clean guitar phrase on channel 1: Am-F-C-G picked as ringing eighth-note arpeggios (two bars),
 * then two bars of a sixteenth-note funk strum on an E9 with muted (short) and open strokes.
 */
export function cleanGuitarPhrase(program: number): Uint8Array {
    const p = builder(program);
    const chords = [
        [45, 52, 57, 60, 64],
        [41, 48, 53, 57, 60, 65],
        [48, 52, 55, 60, 64],
        [43, 47, 50, 55, 59, 67]
    ];
    const e = Q / 2;
    chords.forEach((keys, c) => {
        const order = [0, 2, 3, 4, 3, 2, 1, 2].map(i => keys[Math.min(i, keys.length - 1)]);
        order.forEach((k, i) => {
            p.note(c * 2 * Q + i * (e / 2), k, 72 + (i % 4 === 0 ? 20 : 0), 2 * Q - i * (e / 2));
        });
    });
    let tick = 8 * Q;
    for (const keys of chords) {
        for (let i = 0; i < 4; i++) {
            strum(p, tick + i * Q, keys, 64 + i * 12, 2 * Q);
        }
        tick += 4 * Q;
    }
    const e9 = [52, 56, 62, 66];
    const s = Q / 4;
    const pattern = 'X.xxX.x.xX.xX.xx';
    for (let bar = 0; bar < 2; bar++) {
        [...pattern].forEach((c, i) => {
            if (c !== '.') {
                const open = c === 'X';
                strum(p, tick + i * s, e9, open ? 100 : 70, open ? s * 2 - 10 : s / 2, i % 2 === 1);
            }
        });
        tick += 4 * Q;
    }
    strum(p, tick, e9, 105, 4 * Q);
    return writeSmf(p.events);
}

/**
 * A distortion guitar phrase on channel 1: an E5 palm-muted eighth-note chug with accented G5 and A5
 * power chords (two bars, repeated), then a minor-pentatonic single-note line ending on a held note
 * with a whole-tone bend and a bend vibrato.
 */
export function distortionGuitarPhrase(program: number): Uint8Array {
    const p = builder(program);
    const e5 = [40, 47, 52];
    const g5 = [43, 50, 55];
    const a5 = [45, 52, 57];
    const e = Q / 2;
    let tick = 0;
    for (let rep = 0; rep < 2; rep++) {
        for (let i = 0; i < 6; i++) {
            strum(p, tick + i * e, e5, 85 + (i % 2 === 0 ? 15 : 0), e / 2);
        }
        strum(p, tick + 6 * e, g5, 115, e * 2 - 20);
        strum(p, tick + 8 * e, e5, 95, e / 2);
        strum(p, tick + 9 * e, e5, 85, e / 2);
        strum(p, tick + 10 * e, a5, 118, e * 6 - 20);
        tick += 8 * Q;
    }
    const line = [52, 55, 57, 59, 62, 64, 67, 69, 71, 74, 76, 74, 71, 69, 67, 64];
    line.forEach((k, i) => {
        p.note(tick + i * (Q / 4), k, 90 + (i % 4) * 8, Q / 4 - 15);
    });
    tick += 4 * Q;
    p.note(tick, 69, 110, 6 * Q);
    for (let i = 0; i <= 8; i++) {
        p.bend(tick + Q + (i * Q) / 16, 8192 + Math.round((i * 8191) / 8));
    }
    for (let i = 0; i < 24; i++) {
        p.bend(tick + 2 * Q + (i * Q) / 6, 16383 - (i % 2 === 0 ? 0 : 1400));
    }
    p.bend(tick + 6 * Q + Q / 2, 8192);
    return writeSmf(p.events);
}

/**
 * A vocal phrase for the choir and voice programs on channel 1: a legato melody over A3-G5 in
 * mixed note lengths and dynamics, as a song's vocal line, then four-part chords (bass to soprano)
 * of a cadence, two bars each.
 */
export function voicePhrase(program: number): Uint8Array {
    const p = builder(program);
    const melody: Array<[number, number, number]> = [
        [64, 1, 70],
        [67, 1, 76],
        [72, 2, 84],
        [71, 1, 80],
        [69, 0.5, 74],
        [67, 0.5, 72],
        [69, 2, 78],
        [65, 1, 66],
        [64, 1, 64],
        [62, 1, 70],
        [64, 0.5, 74],
        [65, 0.5, 78],
        [67, 3, 88],
        [74, 1, 96],
        [79, 2, 104],
        [77, 1, 92],
        [76, 1, 86],
        [72, 4, 76],
        [57, 2, 60],
        [60, 2, 66]
    ];
    let tick = 0;
    for (const [key, beats, velocity] of melody) {
        p.note(tick, key, velocity, beats * Q + Q / 16);
        tick += beats * Q;
    }
    tick += Q;
    const chords: Array<{ keys: Array<number>; velocity: number }> = [
        { keys: [48, 55, 64, 72], velocity: 70 },
        { keys: [53, 57, 65, 69], velocity: 80 },
        { keys: [43, 55, 62, 71], velocity: 96 },
        { keys: [48, 55, 64, 72], velocity: 84 }
    ];
    for (const c of chords) {
        for (const k of c.keys) {
            p.note(tick, k, c.velocity, 8 * Q - Q / 8);
        }
        tick += 8 * Q;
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

/**
 * The listening phrase of `program`, named by its program number: guitar phrases for 24-31, the
 * vocal phrase for 52-54, else chords or a lead line.
 */
export function phraseSong(program: number): Song {
    const midi =
        program >= 52 && program <= 54
            ? voicePhrase(program)
            : program >= 24 && program <= 28
              ? cleanGuitarPhrase(program)
              : program >= 29 && program <= 31
                ? distortionGuitarPhrase(program)
                : isChordal(program)
                  ? padPhrase(program)
                  : leadPhrase(program);
    return { name: String(program), midi };
}
