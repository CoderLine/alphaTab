import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { type BuildCache, decodeMaster, decodeVorbisWithFfmpeg, encodeVorbis, sha256 } from 'src/build/Ffmpeg';
import { repackVorbisStream } from 'src/build/Repack';
import { generateWave } from 'src/gen/Waveforms';
import { isGeneratedSample, type OutputName, type OutputSpec, type SampleSpec } from 'src/manifest/Model';
import type { PooledSample } from 'src/sf2/BankBuilder';

/** A sample rendered for one output, with what provenance needs. */
export interface RenderedSample {
    sample: PooledSample;
    spec: SampleSpec;
    quality: number;
    /** sha256 of the master file, or of the generator spec for own-work waves. */
    masterSha256: string;
    masterPath: string | null;
}

/** Renders a sample at the output's rate; channels carry no Ogg stream yet. */
export function renderSample(
    spec: SampleSpec,
    output: OutputName,
    defaults: OutputSpec,
    mastersRoot: string,
    cache: BuildCache
): RenderedSample {
    const options = spec.outputs?.[output] ?? {};
    const rate = options.sampleRate ?? defaults.sampleRate;
    const quality = options.quality ?? defaults.quality;
    if (isGeneratedSample(spec)) {
        const wave = generateWave(spec.wave, rate);
        return {
            sample: {
                id: spec.id,
                name: spec.name,
                sampleRate: rate,
                rootKey: wave.rootKey,
                pitchCorrection: wave.pitchCorrection,
                loop: wave.loop,
                channels: [{ pcm: wave.pcm, ogg: null }]
            },
            spec,
            quality,
            masterSha256: sha256(JSON.stringify(spec.wave)),
            masterPath: null
        };
    }
    const path = resolve(mastersRoot, spec.file);
    const masterSha256 = sha256(readFileSync(path));
    const decoded = decodeMaster(path, rate, cache, masterSha256);
    const scale = rate / decoded.masterRate;
    const frames = decoded.channels[0].length;
    const loop = spec.loop
        ? {
              start: Math.min(frames, Math.round(spec.loop.start * scale)),
              end: Math.min(frames, Math.round(spec.loop.end * scale))
          }
        : null;
    return {
        sample: {
            id: spec.id,
            name: spec.name,
            sampleRate: rate,
            rootKey: spec.rootKey,
            pitchCorrection: spec.fineTune ?? 0,
            loop,
            channels: (options.mono ? [meanChannel(decoded.channels)] : decoded.channels).map(pcm => ({ pcm, ogg: null }))
        },
        spec,
        quality,
        masterSha256,
        masterPath: path
    };
}

/** The mean of a stereo pair, scaled so its peak equals the pair's peak (a mono master is returned as is). */
function meanChannel(channels: Array<Int16Array>): Int16Array {
    if (channels.length === 1) {
        return channels[0];
    }
    const mean = new Float64Array(channels[0].length);
    let pairPeak = 0;
    let meanPeak = 0;
    for (let i = 0; i < mean.length; i++) {
        mean[i] = (channels[0][i] + channels[1][i]) / 2;
        pairPeak = Math.max(pairPeak, Math.abs(channels[0][i]), Math.abs(channels[1][i]));
        meanPeak = Math.max(meanPeak, Math.abs(mean[i]));
    }
    const gain = meanPeak > 0 ? pairPeak / meanPeak : 1;
    const out = new Int16Array(mean.length);
    for (let i = 0; i < out.length; i++) {
        out[i] = Math.max(-32768, Math.min(32767, Math.round(mean[i] * gain)));
    }
    return out;
}

/**
 * The storage rule: a channel is kept as a (re-packed) Ogg Vorbis stream only when that stream is
 * smaller than its raw 16-bit PCM; otherwise it stays PCM.
 *
 * @throws Error when the re-packed stream does not decode to the same PCM as the encoder's stream.
 */
export function decideStorage(rendered: RenderedSample, cache: BuildCache): void {
    rendered.sample.channels.forEach((c, ch) => {
        const encoded = encodeVorbis(c.pcm, rendered.sample.sampleRate, rendered.quality, cache);
        const ogg = repackVorbisStream(encoded);
        if (ogg !== encoded && !samePcm(encoded, ogg)) {
            throw new Error(`re-packed Vorbis stream of ${rendered.spec.id} channel ${ch} decodes differently`);
        }
        c.ogg = ogg.length < c.pcm.length * 2 ? ogg : null;
    });
}

/** The bank must sound the same in every player, so equivalence is checked with alphaSynth's decoder and both ffmpeg decoders. */
function samePcm(a: Uint8Array, b: Uint8Array): boolean {
    const decoder = new VorbisDecoder();
    if (!sameArray(decoder.decode(a), decoder.decode(b))) {
        return false;
    }
    return (
        sameArray(decodeVorbisWithFfmpeg(a, 'vorbis'), decodeVorbisWithFfmpeg(b, 'vorbis')) &&
        sameArray(decodeVorbisWithFfmpeg(a, 'libvorbis'), decodeVorbisWithFfmpeg(b, 'libvorbis'))
    );
}

function sameArray(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
    if (a.length !== b.length) {
        return false;
    }
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) {
            return false;
        }
    }
    return true;
}
