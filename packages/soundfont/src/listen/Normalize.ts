import { spawnSync } from 'node:child_process';
import { wavFloat32 } from 'src/measure/Phrase';

/** How a render is brought to the listening level. */
export interface Normalization {
    gainDb: number;
    /**
     * `loudness`: the render reaches the target. `truePeak`: the gain stops where the true peak meets
     * the ceiling, so the render stays quieter than the target. `silent`: nothing above the R128
     * gate (no preset of the bank plays the song); the gain is 0.
     */
    boundBy: 'loudness' | 'truePeak' | 'silent';
}

/** ffmpeg's ebur128 reports this or less for signals entirely below the absolute gate. */
const SilenceLufs = -70;

/**
 * The single gain that brings a render of integrated loudness `lufs` and true peak `truePeak` to
 * `targetLufs`, lowered so the true peak stays at or below `ceilingDbtp`. No limiter or other
 * dynamics processing is applied, so the A/B compares the banks' own dynamics.
 */
export function normalization(
    lufs: number,
    truePeak: number,
    targetLufs: number = -16,
    ceilingDbtp: number = -1
): Normalization {
    if (!(lufs > SilenceLufs)) {
        return { gainDb: 0, boundBy: 'silent' };
    }
    const loudnessGain = targetLufs - lufs;
    const peakGain = ceilingDbtp - truePeak;
    return peakGain < loudnessGain
        ? { gainDb: Number(peakGain.toFixed(2)), boundBy: 'truePeak' }
        : { gainDb: Number(loudnessGain.toFixed(2)), boundBy: 'loudness' };
}

/** `samples` scaled by `gainDb`, as a new array. */
export function applyGain(samples: Float32Array, gainDb: number): Float32Array {
    const g = Math.pow(10, gainDb / 20);
    const out = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
        out[i] = samples[i] * g;
    }
    return out;
}

/** Interleaved stereo float samples as Ogg Vorbis (libvorbis `-q:a quality`). */
export function encodeOgg(samples: Float32Array, sampleRate: number, quality: number = 6): Uint8Array {
    const r = spawnSync(
        'ffmpeg',
        [
            '-hide_banner',
            '-nostdin',
            '-v',
            'error',
            '-f',
            'wav',
            '-i',
            'pipe:0',
            '-map_metadata',
            '-1',
            '-c:a',
            'libvorbis',
            '-q:a',
            String(quality),
            '-f',
            'ogg',
            'pipe:1'
        ],
        { input: wavFloat32(samples, sampleRate), maxBuffer: 1 << 30, timeout: 300_000 }
    );
    if (r.error) {
        throw new Error(`ffmpeg failed to run: ${r.error.message}`);
    }
    if (r.status !== 0) {
        throw new Error(`ffmpeg Vorbis encode exited ${r.status}: ${r.stderr.toString().slice(-2000)}`);
    }
    return new Uint8Array(r.stdout);
}
