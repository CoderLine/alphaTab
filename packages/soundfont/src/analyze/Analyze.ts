import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Sf2SoundBank } from '@coderline/alphasynth/core/soundfont/Sf2SoundBank';
import { type NoteEnvelope, noteEnvelope, type PresetProgramming, presetProgramming } from 'src/analyze/Programming';
import { type AnalyzedSong, densestWindow, type SongPart, soloFile, tickSeconds } from 'src/analyze/SongParts';
import {
    bandFrames,
    type MaskingSummary,
    masking,
    type SpectrumSummary,
    type StereoSummary,
    stereo,
    summarizeSpectrum
} from 'src/analyze/Spectrum';
import { indexHtml, type ListeningRender } from 'src/listen/IndexPage';
import type { ListeningBank } from 'src/listen/Listen';
import { applyGain, encodeOgg, normalization } from 'src/listen/Normalize';
import { AlphaSynthEngine } from 'src/measure/Engine';
import { ebur128 } from 'src/measure/Loudness';
import { wavFloat32 } from 'src/measure/Phrase';

const BlockFrames = 128;

/** Level, spectrum and stereo image of one render. */
export interface SignalAnalysis {
    lufs: number;
    truePeak: number;
    spectrum: SpectrumSummary;
    stereo: StereoSummary;
    /** Reverb + chorus return relative to the dry signal, dB. */
    wetDb: number;
}

export interface PartAnalysis extends SignalAnalysis {
    part: string;
    /** Part loudness relative to the full mix, LU. */
    shareLu: number;
    masking: MaskingSummary;
    /** Mean active voices over the blocks where the part holds a note or still sounds. */
    voicesMean: number;
    /** Sounding voices per held MIDI note, summed over the window (release tails and layers raise it). */
    voicesPerHeldNote: number;
}

export interface SongBankAnalysis {
    bank: string;
    mix: SignalAnalysis;
    parts: Array<PartAnalysis>;
    /** Energy of mix − Σ solos relative to the mix, dB; checks that the parts add up to the mix. */
    residualDb: number;
}

export interface SongAnalysis {
    song: string;
    windowStart: number;
    windowSeconds: number;
    meanParts: number;
    parts: Array<SongPart>;
    banks: Array<SongBankAnalysis>;
}

export interface ProgramAnalysis {
    bank: number;
    program: number;
    key: number;
    programming: Record<string, PresetProgramming | null>;
    envelope: Record<string, NoteEnvelope>;
}

export interface AnalysisResult {
    windowSeconds: number;
    songs: Array<SongAnalysis>;
    programs: Array<ProgramAnalysis>;
}

export interface AnalysisOptions {
    banks: Array<ListeningBank>;
    songs: Array<AnalyzedSong>;
    windowSeconds?: number;
    prerollSeconds?: number;
    sampleRate?: number;
    /** Writes the full-mix windows of `excerptBanks` (all banks when omitted) as normalized Ogg files with an index page. */
    excerptsDir?: string;
    excerptBanks?: Array<string>;
    progress?: (line: string) => void;
}

function energy(samples: Float32Array): number {
    let e = 0;
    for (let i = 0; i < samples.length; i++) {
        e += samples[i] * samples[i];
    }
    return e;
}

function dbRatio(a: number, b: number): number {
    return 10 * Math.log10(Math.max(a, 1e-20) / Math.max(b, 1e-20));
}

async function signal(wet: Float32Array, dry: Float32Array, sampleRate: number): Promise<SignalAnalysis> {
    const loud = await ebur128(wavFloat32(wet, sampleRate));
    const diff = new Float32Array(wet.length);
    for (let i = 0; i < wet.length; i++) {
        diff[i] = wet[i] - dry[i];
    }
    return {
        lufs: loud.lufs,
        truePeak: loud.truePeak,
        spectrum: summarizeSpectrum(bandFrames(wet, sampleRate)),
        stereo: stereo(wet),
        wetDb: dbRatio(energy(diff), energy(dry))
    };
}

/** Held MIDI notes of `part` per 128-frame block of the window. */
function heldNotes(song: AnalyzedSong, part: SongPart, start: number, blocks: number, sampleRate: number): Int32Array {
    const toSeconds = tickSeconds(song.file);
    const channels = new Set(part.channels);
    const diff = new Int32Array(blocks + 1);
    const held = new Map<number, number>();
    const add = (on: number, off: number): void => {
        const a = Math.max(0, Math.floor(((toSeconds(on) - start) * sampleRate) / BlockFrames));
        const b = Math.min(blocks, Math.ceil(((toSeconds(off) - start) * sampleRate) / BlockFrames));
        if (b > a) {
            diff[a]++;
            diff[b]--;
        }
    };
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
            add(on, e.ticks);
        }
    }
    const out = new Int32Array(blocks);
    let level = 0;
    for (let i = 0; i < blocks; i++) {
        level += diff[i];
        out[i] = level;
    }
    return out;
}

function medianKey(keys: Array<number>): number {
    return keys.length > 0 ? keys[Math.floor(keys.length / 2)] : 60;
}

/** The densest `windowSeconds` of `song`, shortened to the song's end. */
export function analysisWindow(
    song: AnalyzedSong,
    windowSeconds: number
): { start: number; seconds: number; meanParts: number } {
    const w = densestWindow(song, windowSeconds);
    return { ...w, seconds: Math.min(windowSeconds, song.durationSeconds - w.start) };
}

/** Loudness of one part in a song's densest window. */
export interface PartLevel {
    part: string;
    /** Program most of the part's notes play with; `-1` for percussion. */
    program: number;
    keys: Array<number>;
    /** Solo loudness, LUFS. */
    lufs: number;
    /** Solo loudness relative to the full mix, LU. */
    shareLu: number;
}

export interface SongLevels {
    song: string;
    mixLufs: number;
    /** Parts that sound in the window (solo loudness above −70 LUFS). */
    parts: Array<PartLevel>;
}

/**
 * Loudness of the full mix and of every part solo in the densest window of each song, rendered as
 * the player does (GS reverb Hall 2 + chorus 1, no normalization), as {@link analyzeSongs} measures
 * `shareLu`.
 */
export async function songPartLevels(
    engine: AlphaSynthEngine,
    songs: Array<AnalyzedSong>,
    windowSeconds: number = 60,
    prerollSeconds: number = 3
): Promise<Array<SongLevels>> {
    const result: Array<SongLevels> = [];
    for (const song of songs) {
        const w = analysisWindow(song, windowSeconds);
        const mix = engine.renderWindow(song.file, w.start, w.seconds, prerollSeconds, true);
        const mixLufs = (await ebur128(wavFloat32(mix.samples, engine.sampleRate))).lufs;
        const parts: Array<PartLevel> = [];
        for (const part of song.parts) {
            const solo = engine.renderWindow(
                soloFile(song.file, part.channels),
                w.start,
                w.seconds,
                prerollSeconds,
                true
            );
            const lufs = (await ebur128(wavFloat32(solo.samples, engine.sampleRate))).lufs;
            if (lufs > -70) {
                parts.push({ part: part.name, program: part.program, keys: part.keys, lufs, shareLu: lufs - mixLufs });
            }
        }
        result.push({ song: song.name, mixLufs, parts });
    }
    return result;
}

/**
 * Renders the densest window of every song with every bank (GS reverb Hall 2 + chorus 1, no
 * normalization): the full mix and each part solo (other parts' notes removed, timing unchanged),
 * each with and without effects, and measures level, spectrum, stereo image, masking by the rest
 * of the mix and voice usage. Every melodic program the songs use is also read from each bank and
 * played as a single dry note at the median key its parts play.
 */
export async function analyzeSongs(options: AnalysisOptions): Promise<AnalysisResult> {
    const sampleRate = options.sampleRate ?? 44100;
    const windowSeconds = options.windowSeconds ?? 60;
    const preroll = options.prerollSeconds ?? 3;
    const log = options.progress ?? ((): void => {});
    const windows = options.songs.map(s => analysisWindow(s, windowSeconds));
    const songs: Array<SongAnalysis> = options.songs.map((s, i) => ({
        song: s.name,
        windowStart: windows[i].start,
        windowSeconds: windows[i].seconds,
        meanParts: windows[i].meanParts,
        parts: s.parts,
        banks: []
    }));
    const programKeys = new Map<number, Array<number>>();
    for (const s of options.songs) {
        for (const p of s.parts) {
            if (!p.percussion) {
                programKeys.set(p.program, [...(programKeys.get(p.program) ?? []), ...p.keys]);
            }
        }
    }
    const programs: Array<ProgramAnalysis> = [...programKeys.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([program, keys]) => ({
            bank: 0,
            program,
            key: medianKey([...keys].sort((a, b) => a - b)),
            programming: {},
            envelope: {}
        }));
    const excerpts: Array<ListeningRender> = [];
    for (const bank of options.banks) {
        const bytes = bank.paths.map(p => new Uint8Array(readFileSync(p)));
        const engine = new AlphaSynthEngine(bytes, sampleRate, false);
        const soundBanks = bytes.map(b => Sf2SoundBank.load(b.slice().buffer as ArrayBuffer));
        for (const p of programs) {
            p.programming[bank.label] = presetProgramming(soundBanks, p.bank, p.program, p.key, 100);
        }
        for (let si = 0; si < options.songs.length; si++) {
            const song = options.songs[si];
            const w = windows[si];
            const mixWet = engine.renderWindow(song.file, w.start, w.seconds, preroll, true);
            const mixDry = engine.renderWindow(song.file, w.start, w.seconds, preroll, false);
            const mix = await signal(mixWet.samples, mixDry.samples, sampleRate);
            const residual = Float32Array.from(mixWet.samples);
            const parts: Array<PartAnalysis> = [];
            for (const part of song.parts) {
                const file = soloFile(song.file, part.channels);
                const wet = engine.renderWindow(file, w.start, w.seconds, preroll, true);
                const dry = engine.renderWindow(file, w.start, w.seconds, preroll, false);
                const rest = new Float32Array(wet.samples.length);
                for (let i = 0; i < rest.length; i++) {
                    rest[i] = mixWet.samples[i] - wet.samples[i];
                    residual[i] -= wet.samples[i];
                }
                const s = await signal(wet.samples, dry.samples, sampleRate);
                const held = heldNotes(song, part, w.start, wet.voices.length, sampleRate);
                let voiceSum = 0;
                let heldSum = 0;
                let busy = 0;
                for (let b = 0; b < wet.voices.length; b++) {
                    voiceSum += wet.voices[b];
                    heldSum += held[b];
                    if (wet.voices[b] > 0 || held[b] > 0) {
                        busy++;
                    }
                }
                parts.push({
                    part: part.name,
                    ...s,
                    shareLu: s.lufs - mix.lufs,
                    masking: masking(bandFrames(wet.samples, sampleRate), bandFrames(rest, sampleRate)),
                    voicesMean: busy > 0 ? voiceSum / busy : 0,
                    voicesPerHeldNote: heldSum > 0 ? voiceSum / heldSum : 0
                });
            }
            songs[si].banks.push({
                bank: bank.label,
                mix,
                parts,
                residualDb: dbRatio(energy(residual), energy(mixWet.samples))
            });
            log(
                `${song.name.padEnd(26)} ${bank.label.padEnd(14)} ${w.start.toFixed(1)}+${w.seconds.toFixed(1)} s  mix ${mix.lufs.toFixed(1)} LUFS  parts ${parts.length}`
            );
            if (options.excerptsDir && (!options.excerptBanks || options.excerptBanks.includes(bank.label))) {
                excerpts.push(
                    await writeExcerpt(options.excerptsDir, song.name, bank.label, mixWet.samples, sampleRate)
                );
            }
        }
        for (const p of programs) {
            if (p.programming[bank.label]) {
                p.envelope[bank.label] = noteEnvelope(engine, p.bank, p.program, p.key);
            }
        }
    }
    if (options.excerptsDir) {
        const labels = options.banks
            .map(b => b.label)
            .filter(l => !options.excerptBanks || options.excerptBanks.includes(l));
        writeFileSync(
            join(options.excerptsDir, 'index.html'),
            indexHtml(
                'Densest 60 s windows',
                songs.map(s => s.song),
                labels.map(label => ({ label })),
                excerpts
            )
        );
    }
    return { windowSeconds, songs, programs };
}

async function writeExcerpt(
    dir: string,
    song: string,
    bank: string,
    samples: Float32Array,
    sampleRate: number
): Promise<ListeningRender> {
    const raw = await ebur128(wavFloat32(samples, sampleRate));
    const norm = normalization(raw.lufs, raw.truePeak);
    const ogg = encodeOgg(applyGain(samples, norm.gainDb), sampleRate);
    const file = `${song}/${bank}.ogg`.replace(/[^A-Za-z0-9._/-]+/g, '_');
    mkdirSync(join(dir, song.replace(/[^A-Za-z0-9._-]+/g, '_')), { recursive: true });
    writeFileSync(join(dir, file), ogg);
    const encoded = await ebur128(ogg, 'ogg');
    return {
        song,
        bank,
        file,
        seconds: Number((samples.length / 2 / sampleRate).toFixed(2)),
        rawLufs: raw.lufs,
        rawTruePeak: raw.truePeak,
        normalization: norm,
        lufs: encoded.lufs,
        truePeak: encoded.truePeak,
        nanSamples: 0
    };
}
