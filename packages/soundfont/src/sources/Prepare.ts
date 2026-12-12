import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { probeSampleRate, run } from 'src/build/Ffmpeg';
import type { LoopCrossfade, MasterSpec } from 'src/sources/Model';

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

/**
 * Sums decoded files of one sample rate at their gains. The result is as long as the longest part and
 * has the channels of the widest; a mono part feeds every channel at its full gain.
 *
 * @throws Error when the parts differ in sample rate.
 */
export function mixSources(parts: Array<{ audio: Audio; gainDb: number }>): Audio {
    const sampleRate = parts[0].audio.sampleRate;
    if (parts.some(p => p.audio.sampleRate !== sampleRate)) {
        throw new Error(
            `cannot mix sources of different sample rates (${parts.map(p => p.audio.sampleRate).join(', ')})`
        );
    }
    const width = Math.max(...parts.map(p => p.audio.channels.length));
    const frames = Math.max(...parts.map(p => p.audio.channels[0].length));
    const channels = Array.from({ length: width }, () => new Float32Array(frames));
    for (const { audio, gainDb } of parts) {
        const gain = 10 ** (gainDb / 20);
        channels.forEach((out, c) => {
            const src = audio.channels[c % audio.channels.length];
            for (let i = 0; i < src.length; i++) {
                out[i] += src[i] * gain;
            }
        });
    }
    return { sampleRate, channels };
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

/**
 * Normalised correlation of the `frames` frames before `a` with the `frames` frames before `b`
 * over all channels. A crossfade between them changes the level at its midpoint by
 * `10 log10((1 + c) / 2)` dB when linear and `10 log10(1 + c)` dB when equal-power.
 */
export function segmentCorrelation(audio: Audio, a: number, b: number, frames: number): number {
    let xy = 0;
    let xx = 0;
    let yy = 0;
    for (const ch of audio.channels) {
        for (let i = 1; i <= frames; i++) {
            xy += ch[a - i] * ch[b - i];
            xx += ch[a - i] * ch[a - i];
            yy += ch[b - i] * ch[b - i];
        }
    }
    return xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : 0;
}

/** Length in frames of `crossfade` on the loop `[start, end)` after clamping. */
export function crossfadeFrames(audio: Audio, start: number, end: number, crossfade: LoopCrossfade): number {
    return Math.max(0, Math.min(Math.round(crossfade.seconds * audio.sampleRate), end - start, start));
}

/**
 * Applies `crossfade` to the loop `[start, end)` of `audio` in place (see `LoopCrossfade`).
 *
 * @returns the crossfade length in frames.
 */
export function crossfadeLoop(audio: Audio, start: number, end: number, crossfade: LoopCrossfade): number {
    const n = crossfadeFrames(audio, start, end, crossfade);
    const equalPower =
        crossfade.curve === 'equalPower' ||
        (crossfade.curve === 'auto' && segmentCorrelation(audio, start, end, n) < Math.SQRT2 - 1);
    for (const ch of audio.channels) {
        for (let i = 0; i < n; i++) {
            const t = (i + 1) / n;
            const fadeIn = equalPower ? Math.sin((t * Math.PI) / 2) : t;
            const fadeOut = equalPower ? Math.cos((t * Math.PI) / 2) : 1 - t;
            const at = end - n + i;
            ch[at] = ch[at] * fadeOut + ch[start - n + i] * fadeIn;
        }
        for (let i = 0; end + i < ch.length && start + i < end; i++) {
            ch[end + i] = ch[start + i];
        }
    }
    return n;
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

/**
 * Brick-wall look-ahead limiter, in place: every channel is scaled by one gain curve that keeps all
 * frames at least `reductionDb` below the input peak. The gain ramps down linearly over the
 * `lookaheadSeconds` before a peak and recovers exponentially with `releaseSeconds`.
 */
export function limitPeaks(
    audio: Audio,
    reductionDb: number,
    lookaheadSeconds: number = 0.002,
    releaseSeconds: number = 0.08
): void {
    const frames = audio.channels[0].length;
    const level = new Float32Array(frames);
    let peak = 0;
    for (const ch of audio.channels) {
        for (let i = 0; i < frames; i++) {
            level[i] = Math.max(level[i], Math.abs(ch[i]));
            peak = Math.max(peak, level[i]);
        }
    }
    if (peak === 0 || reductionDb <= 0) {
        return;
    }
    const threshold = peak * 10 ** (-reductionDb / 20);
    const look = Math.max(1, Math.round(lookaheadSeconds * audio.sampleRate));
    const required = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
        required[i] = level[i] > threshold ? threshold / level[i] : 1;
    }
    const held = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
        let g = 1;
        for (let k = i; k < Math.min(frames, i + look + 1); k++) {
            g = Math.min(g, required[k]);
        }
        held[i] = g;
    }
    const recover = 1 - Math.exp(-1 / (releaseSeconds * audio.sampleRate));
    let sum = look + 1;
    let gain = 1;
    for (let i = 0; i < frames; i++) {
        sum += held[i] - (i > look ? held[i - look - 1] : 1);
        const ramped = sum / (look + 1);
        gain = ramped < gain ? ramped : gain + (ramped - gain) * recover;
        for (const ch of audio.channels) {
            ch[i] *= gain;
        }
    }
}
