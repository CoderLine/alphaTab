import { MidiParser } from '@coderline/alphasynth/player/MidiParser';
import type { MidiEvent, MidiFile } from '@coderline/alphasynth/player/MidiTypes';
import { TickSampleConverter } from '@coderline/alphasynth/player/TickSampleConverter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { Logger } from '@coderline/alphatab/Logger';
import { LogLevel } from '@coderline/alphatab/LogLevel';
import { Settings } from '@coderline/alphatab/Settings';
import { scoreToMidi } from 'src/listen/Song';

/** Tracks of a song that share MIDI channels, rendered and measured together. */
export interface SongPart {
    name: string;
    channels: Array<number>;
    /** Program most of the part's notes play with; `-1` for percussion. */
    program: number;
    percussion: boolean;
    /** Keys the part plays, sorted. */
    keys: Array<number>;
    notes: number;
}

export interface AnalyzedSong {
    name: string;
    file: MidiFile;
    parts: Array<SongPart>;
    durationSeconds: number;
}

/** Seconds per tick position of `file`, from its tempo map. */
export function tickSeconds(file: MidiFile): (tick: number) => number {
    const converter = new TickSampleConverter(
        TickSampleConverter.sanitizeTempoMap(file.tempoMap),
        file.ticksPerBeat,
        1000
    );
    return tick => converter.ticksToSamples(tick) / 1000;
}

/**
 * Loads a score through alphaTab's importer and MIDI generator and groups the channels that carry
 * notes into parts: a channel belongs to the tracks with it as primary channel, else to those with it
 * as secondary channel; channels of overlapping tracks form one part.
 */
export function loadAnalyzedSong(name: string, score: Uint8Array): AnalyzedSong {
    Logger.logLevel = LogLevel.Error;
    const s = ScoreLoader.loadScoreFromBytes(score, new Settings());
    const midi = scoreToMidi(score);
    const file = MidiParser.parse(midi.slice().buffer as ArrayBuffer);
    const primary = new Map<number, Array<number>>();
    const secondary = new Map<number, Array<number>>();
    for (const t of s.tracks) {
        primary.set(t.playbackInfo.primaryChannel, [...(primary.get(t.playbackInfo.primaryChannel) ?? []), t.index]);
        secondary.set(t.playbackInfo.secondaryChannel, [
            ...(secondary.get(t.playbackInfo.secondaryChannel) ?? []),
            t.index
        ]);
    }
    const tracks = (ch: number): Array<number> => primary.get(ch) ?? secondary.get(ch) ?? [-1 - ch];
    const channelKeys = new Map<number, Set<number>>();
    const channelNotes = new Map<number, number>();
    const current = new Map<number, number>();
    const programNotes = new Map<number, Map<number, number>>();
    for (const e of file.events) {
        if (e.type === 'noteOn' && e.velocity > 0) {
            const keys = channelKeys.get(e.channel) ?? new Set<number>();
            keys.add(e.key);
            channelKeys.set(e.channel, keys);
            channelNotes.set(e.channel, (channelNotes.get(e.channel) ?? 0) + 1);
            const counts = programNotes.get(e.channel) ?? new Map<number, number>();
            const program = current.get(e.channel) ?? 0;
            counts.set(program, (counts.get(program) ?? 0) + 1);
            programNotes.set(e.channel, counts);
        } else if (e.type === 'programChange') {
            current.set(e.channel, e.program);
        }
    }
    const groups: Array<{ tracks: Set<number>; channels: Set<number> }> = [];
    for (const ch of [...channelKeys.keys()].sort((a, b) => a - b)) {
        const own = tracks(ch);
        const group = groups.find(g => own.some(t => g.tracks.has(t)));
        if (group) {
            group.channels.add(ch);
            for (const t of own) {
                group.tracks.add(t);
            }
        } else {
            groups.push({ tracks: new Set(own), channels: new Set([ch]) });
        }
    }
    const trackName = (t: number): string => (t < 0 ? `Channel ${-t}` : s.tracks[t].name.trim() || `Track ${t + 1}`);
    const parts = groups.map(g => {
        const channels = [...g.channels];
        const percussion = channels.some(c => c % 16 === 9);
        const keys = new Set<number>();
        const counts = new Map<number, number>();
        let notes = 0;
        for (const c of channels) {
            for (const [program, n] of programNotes.get(c) ?? []) {
                counts.set(program, (counts.get(program) ?? 0) + n);
            }
            for (const k of channelKeys.get(c) ?? []) {
                keys.add(k);
            }
            notes += channelNotes.get(c) ?? 0;
        }
        return {
            name: [...g.tracks].map(trackName).join(' + '),
            channels,
            program: percussion ? -1 : [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0],
            percussion,
            keys: [...keys].sort((a, b) => a - b),
            notes
        };
    });
    const seconds = tickSeconds(file);
    return { name, file, parts, durationSeconds: seconds(file.durationTicks) };
}

/** `file` with the note events of channels outside `channels` removed; all other events stay. */
export function soloFile(file: MidiFile, channels: ReadonlyArray<number>): MidiFile {
    const keep = new Set(channels);
    const isNote = (e: MidiEvent): boolean => e.type === 'noteOn' || e.type === 'noteOff' || e.type === 'noteBend';
    return {
        ...file,
        events: file.events.filter(e => !isNote(e) || keep.has((e as { channel: number }).channel))
    };
}

const GridSeconds = 0.1;

/**
 * Start of the `seconds` long window with the most simultaneously sounding parts (a part sounds
 * while one of its notes is held), averaged on a 100 ms grid; the earliest of equal windows.
 */
export function densestWindow(song: AnalyzedSong, seconds: number): { start: number; meanParts: number } {
    const toSeconds = tickSeconds(song.file);
    const cells = Math.ceil(song.durationSeconds / GridSeconds) + 1;
    const density = new Float64Array(cells);
    for (const part of song.parts) {
        const channels = new Set(part.channels);
        const sounding = new Uint8Array(cells);
        const held = new Map<number, number>();
        for (const e of song.file.events) {
            if ((e.type !== 'noteOn' && e.type !== 'noteOff') || !channels.has(e.channel)) {
                continue;
            }
            const id = e.channel * 128 + e.key;
            if (e.type === 'noteOn' && e.velocity > 0) {
                if (!held.has(id)) {
                    held.set(id, e.ticks);
                }
                continue;
            }
            const on = held.get(id);
            if (on !== undefined) {
                held.delete(id);
                const a = Math.floor(toSeconds(on) / GridSeconds);
                const b = Math.max(a + 1, Math.ceil(toSeconds(e.ticks) / GridSeconds));
                sounding.fill(1, a, Math.min(b, cells));
            }
        }
        for (let i = 0; i < cells; i++) {
            density[i] += sounding[i];
        }
    }
    const width = Math.min(cells, Math.round(seconds / GridSeconds));
    let sum = 0;
    for (let i = 0; i < width; i++) {
        sum += density[i];
    }
    let best = sum;
    let bestStart = 0;
    for (let i = width; i < cells; i++) {
        sum += density[i] - density[i - width];
        if (sum > best + 1e-9) {
            best = sum;
            bestStart = i - width + 1;
        }
    }
    return { start: bestStart * GridSeconds, meanParts: best / Math.max(width, 1) };
}
