import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { Sf2Reader } from '@coderline/alphasynth/core/soundfont/Sf2Reader';
import { runTool } from 'src/build/Ffmpeg';
import { AlphaSynthEngine } from 'src/measure/Engine';
import { checkPhrase, phraseToMidi, readWav, signalStats } from 'src/measure/Phrase';
import { CompressedSampleFlag, type SampleHeaderInfo } from 'src/sf2/BankBuilder';

export interface PresetRender {
    bank: number;
    program: number;
    rmsDb: number;
    peakDb: number;
}

export interface ValidationReport {
    file: string;
    alphaSynth: Array<PresetRender>;
    fluidSynth: Array<PresetRender>;
    problems: Array<string>;
}

export class ValidationError extends Error {
    readonly report: ValidationReport;

    constructor(report: ValidationReport) {
        super(`Validation failed for ${report.file}:\n  ${report.problems.join('\n  ')}`);
        this.report = report;
    }
}

/**
 * Loads `bytes` with alphaSynth (`Sf2Reader.parse` + `validate`, `Sf2SoundBank` via `Synthesizer`),
 * decodes every Ogg stream and checks it against the frames written, then renders a short phrase per
 * preset (audible, no NaN). Problems are appended to `report.problems`.
 */
export function validateWithAlphaSynth(
    bytes: Uint8Array,
    headers: Array<SampleHeaderInfo>,
    report: ValidationReport
): void {
    const buffer = bytes.slice().buffer as ArrayBuffer;
    let raw: ReturnType<typeof Sf2Reader.parse>;
    try {
        raw = Sf2Reader.parse(buffer);
        Sf2Reader.validate(raw);
    } catch (e) {
        report.problems.push(`alphaSynth rejects the file: ${(e as Error).message}`);
        return;
    }
    const compressed = headers.filter(h => h.compressed).length;
    if (raw.isSf3 !== compressed > 0) {
        report.problems.push(`alphaSynth isSf3=${raw.isSf3} but ${compressed} compressed samples were written`);
    }
    const decoder = new VorbisDecoder();
    headers.forEach((h, i) => {
        const shdr = raw.sampleHeaders[i];
        const flagged = (shdr.sampleType & CompressedSampleFlag) !== 0;
        if (flagged !== h.compressed) {
            report.problems.push(`shdr ${i} (${shdr.name}): compressed flag ${flagged}, expected ${h.compressed}`);
            return;
        }
        if (h.compressed) {
            const pcm = decoder.decode(raw.smplRaw.subarray(shdr.start, shdr.end));
            if (pcm.length !== h.frames) {
                report.problems.push(`shdr ${i} (${shdr.name}): decodes to ${pcm.length} frames, wrote ${h.frames}`);
            }
        } else if (shdr.end - shdr.start !== h.frames) {
            report.problems.push(`shdr ${i} (${shdr.name}): ${shdr.end - shdr.start} points, wrote ${h.frames}`);
        }
    });

    const engine = new AlphaSynthEngine(bytes);
    for (const p of engine.presets) {
        const r = engine.render(p.bank, p.program, checkPhrase());
        const stats = signalStats(r.samples);
        report.alphaSynth.push({ bank: p.bank, program: p.program, rmsDb: stats.rmsDb, peakDb: stats.peakDb });
        if (r.nanSamples > 0) {
            report.problems.push(`alphaSynth ${p.bank}:${p.program}: ${r.nanSamples} NaN samples`);
        }
        if (!Number.isFinite(stats.rmsDb)) {
            report.problems.push(`alphaSynth ${p.bank}:${p.program}: silent`);
        }
    }
}

/**
 * FluidSynth assigns bank 0 program 0 (bank 128 on channel 10) to every channel at start-up and warns
 * when the bank lacks it; only the warning for the preset under test is about the bank's content.
 */
function isDefaultChannelNotice(line: string, preset: { bank: number; program: number }): boolean {
    const m = /No preset found on channel \d+ \[bank=(\d+) prog=(\d+)\]/.exec(line);
    return m !== null && !(Number(m[1]) === preset.bank && Number(m[2]) === preset.program);
}

/**
 * Renders a short phrase per preset with the `fluidsynth` CLI (effects off, gain 1). Any output on
 * stderr (warnings, errors) is a problem, as is a silent render.
 */
export function validateWithFluidSynth(
    file: string,
    presets: Array<{ bank: number; program: number }>,
    workDir: string,
    report: ValidationReport
): void {
    mkdirSync(workDir, { recursive: true });
    try {
        for (const p of presets) {
            const mid = join(workDir, `p${p.bank}-${p.program}.mid`);
            const wav = join(workDir, `p${p.bank}-${p.program}.wav`);
            writeFileSync(mid, phraseToMidi(checkPhrase(), p.bank, p.program));
            const r = runTool('fluidsynth', [
                '-q',
                '-ni',
                '-R',
                '0',
                '-C',
                '0',
                '-g',
                '1',
                '-r',
                '44100',
                '-F',
                wav,
                file,
                mid
            ]);
            const messages = (r.stderr + r.stdout)
                .split('\n')
                .filter(line => line.trim().length > 0 && !isDefaultChannelNotice(line, p))
                .join('\n');
            if (r.status !== 0) {
                report.problems.push(`fluidsynth ${p.bank}:${p.program}: exit ${r.status} ${messages}`);
                continue;
            }
            if (messages.length > 0) {
                report.problems.push(`fluidsynth ${p.bank}:${p.program}: ${messages.slice(0, 2000)}`);
            }
            const stats = signalStats(readWav(new Uint8Array(readFileSync(wav))));
            report.fluidSynth.push({ bank: p.bank, program: p.program, rmsDb: stats.rmsDb, peakDb: stats.peakDb });
            if (!Number.isFinite(stats.rmsDb) || stats.nanSamples > 0) {
                report.problems.push(`fluidsynth ${p.bank}:${p.program}: silent render`);
            }
        }
    } finally {
        rmSync(workDir, { recursive: true, force: true });
    }
}
