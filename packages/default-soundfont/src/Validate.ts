import { spawnSync } from 'node:child_process';
import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { Sf2Reader } from '@coderline/alphasynth/core/soundfont/Sf2Reader';
import { type Bank, CompressedSampleFlag } from 'src/Bank';

/**
 * Checks that `bytes`, written from `bank`, loads in alphaSynth (`Sf2Reader.parse` and `validate`)
 * as an SF3 whose sample headers match `bank`: each compressed sample decodes to as many frames as
 * its source PCM, each raw sample holds its PCM unchanged.
 *
 * @throws Error listing every problem found.
 */
export function validateWithAlphaSynth(bytes: Uint8Array, bank: Bank): void {
    const raw = Sf2Reader.parse(bytes.slice().buffer as ArrayBuffer);
    Sf2Reader.validate(raw);
    const problems: Array<string> = [];
    if (!raw.isSf3) {
        problems.push('alphaSynth does not read the file as SF3');
    }
    if (raw.sampleHeaders.length !== bank.samples.length + 1) {
        problems.push(`${raw.sampleHeaders.length - 1} sample headers, expected ${bank.samples.length}`);
    }
    const decoder = new VorbisDecoder();
    bank.samples.forEach((s, i) => {
        const h = raw.sampleHeaders[i];
        const compressed = (h.sampleType & CompressedSampleFlag) !== 0;
        if (compressed !== (s.ogg !== null)) {
            problems.push(`${s.name}: compressed flag ${compressed}, expected ${s.ogg !== null}`);
        } else if (compressed) {
            const frames = decoder.decode(raw.smplRaw.subarray(h.start, h.end)).length;
            if (frames !== s.pcm.length) {
                problems.push(`${s.name}: decodes to ${frames} frames, source has ${s.pcm.length}`);
            }
        } else if (
            !raw.smplData.subarray(h.start, h.end).every((v, f) => v === s.pcm[f]) ||
            h.end - h.start !== s.pcm.length
        ) {
            problems.push(`${s.name}: stored PCM differs from the source`);
        }
    });
    if (problems.length > 0) {
        throw new Error(`alphaSynth validation failed:\n  ${problems.join('\n  ')}`);
    }
}

/**
 * Loads `file` in the `fluidsynth` CLI, which decodes every sample at load time, and returns its
 * warnings.
 *
 * @throws Error when fluidsynth cannot run or reports an error.
 */
export function validateWithFluidSynth(file: string): Array<string> {
    const r = spawnSync('fluidsynth', ['-q', '-n', '-i', '-F', '/dev/null', file], { timeout: 120_000 });
    if (r.error) {
        throw new Error(`fluidsynth failed to run: ${r.error.message}`);
    }
    const lines = `${r.stderr}${r.stdout}`.split('\n').filter(l => /^fluidsynth: |^Fatal/.test(l));
    const errors = lines.filter(l => !l.startsWith('fluidsynth: warning:'));
    if (errors.length > 0) {
        throw new Error(`fluidsynth rejects ${file}:\n  ${errors.join('\n  ')}`);
    }
    return lines;
}
