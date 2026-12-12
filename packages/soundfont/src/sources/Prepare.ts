import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { probeSampleRate, run } from 'src/build/Ffmpeg';
import type { MasterSpec } from 'src/sources/Model';

/** Decoded audio at its native rate, one float channel each. */
export interface Audio {
    sampleRate: number;
    channels: Array<Float32Array>;
}

/** Decodes any ffmpeg-readable file to float PCM at its native sample rate. */
export function decodeSource(path: string): Audio {
    const probe = probeSampleRate(path);
    const out = run('ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-i', path, '-f', 'f32le', 'pipe:1']);
    const all = new Float32Array(out.buffer.slice(out.byteOffset, out.byteOffset + (out.byteLength & ~3)));
    const n = probe.channels;
    const frames = Math.floor(all.length / n);
    const channels: Array<Float32Array> = [];
    for (let c = 0; c < n; c++) {
        const ch = new Float32Array(frames);
        for (let i = 0; i < frames; i++) {
            ch[i] = all[i * n + c];
        }
        channels.push(ch);
    }
    return { sampleRate: probe.sampleRate, channels };
}

/** The per-frame mean of all channels. */
export function mixDown(channels: Array<Float32Array>): Float32Array {
    const out = new Float32Array(channels[0].length);
    for (const ch of channels) {
        for (let i = 0; i < out.length; i++) {
            out[i] += ch[i] / channels.length;
        }
    }
    return out;
}

/** First frame at which any channel reaches `thresholdDb` dBFS, or 0 when none does. */
export function detectOnset(channels: Array<Float32Array>, thresholdDb: number): number {
    const threshold = 10 ** (thresholdDb / 20);
    const frames = channels[0].length;
    for (let i = 0; i < frames; i++) {
        for (const ch of channels) {
            if (Math.abs(ch[i]) >= threshold) {
                return i;
            }
        }
    }
    return 0;
}

/**
 * Derives a master from decoded source audio: optional downmix, trim to `start`/`length`, DC removal
 * (per-channel mean of the kept span), gain, then linear fade-in and fade-out.
 */
export function deriveMaster(source: Audio, spec: MasterSpec, start: number): Audio {
    const input = spec.mono ? [mixDown(source.channels)] : source.channels;
    const end = Math.min(input[0].length, start + spec.length);
    const frames = Math.max(0, end - start);
    const gain = 10 ** ((spec.gainDb ?? 0) / 20);
    const fadeIn = Math.min(frames, spec.fadeInFrames ?? 0);
    const fadeOut = Math.min(frames, spec.fadeOutFrames);
    const channels = input.map(src => {
        const ch = src.slice(start, end);
        let mean = 0;
        for (let i = 0; i < frames; i++) {
            mean += ch[i];
        }
        mean = frames > 0 ? mean / frames : 0;
        for (let i = 0; i < frames; i++) {
            let g = gain;
            if (i < fadeIn) {
                g *= i / fadeIn;
            }
            const fromEnd = frames - 1 - i;
            if (fromEnd < fadeOut) {
                g *= fromEnd / fadeOut;
            }
            ch[i] = (ch[i] - mean) * g;
        }
        return ch;
    });
    return { sampleRate: source.sampleRate, channels };
}

/** 24-bit PCM WAV, rounded without dither so the same input always gives the same bytes; clips at full scale. */
export function wav24(audio: Audio): Uint8Array {
    const n = audio.channels.length;
    const frames = audio.channels[0].length;
    const dataBytes = frames * n * 3;
    const out = new Uint8Array(44 + dataBytes);
    const v = new DataView(out.buffer);
    const tag = (s: string, at: number): void => {
        for (let i = 0; i < 4; i++) {
            out[at + i] = s.charCodeAt(i);
        }
    };
    tag('RIFF', 0);
    v.setUint32(4, 36 + dataBytes, true);
    tag('WAVE', 8);
    tag('fmt ', 12);
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, n, true);
    v.setUint32(24, audio.sampleRate, true);
    v.setUint32(28, audio.sampleRate * n * 3, true);
    v.setUint16(32, n * 3, true);
    v.setUint16(34, 24, true);
    tag('data', 36);
    v.setUint32(40, dataBytes, true);
    let at = 44;
    for (let i = 0; i < frames; i++) {
        for (let c = 0; c < n; c++) {
            const s = Math.max(-8388608, Math.min(8388607, Math.round(audio.channels[c][i] * 8388608)));
            out[at++] = s & 0xff;
            out[at++] = (s >> 8) & 0xff;
            out[at++] = (s >> 16) & 0xff;
        }
    }
    return out;
}

export function writeMaster(path: string, audio: Audio): void {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, wav24(audio));
}

/** Peak of all channels in dBFS. */
export function peakDb(audio: Audio): number {
    let peak = 0;
    for (const ch of audio.channels) {
        for (let i = 0; i < ch.length; i++) {
            peak = Math.max(peak, Math.abs(ch[i]));
        }
    }
    return peak > 0 ? 20 * Math.log10(peak) : Number.NEGATIVE_INFINITY;
}
