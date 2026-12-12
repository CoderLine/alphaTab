import type { WaveShape, WaveSpec } from 'src/manifest/Model';

/** A generated wave with the pitch and loop that follow from its integer period. */
export interface GeneratedWave {
    pcm: Int16Array;
    sampleRate: number;
    rootKey: number;
    /** `shdr.chPitchCorrection`: cents to add so the wave plays at `rootKey`. */
    pitchCorrection: number;
    loop: { start: number; end: number } | null;
    harmonics: number;
}

/** Frames before and after the loop: SF2 §7.10 asks for at least 8 valid points around it. */
const LoopMargin = 16;
/** Shortest loop; short periods repeat several cycles so the pitch error of rounding stays small. */
const MinLoopFrames = 256;
/** Upper limit of rendered partials relative to the playback rate, below the output Nyquist. */
const AudibleLimitHz = 20000;
const FadeSeconds = 0.01;

function keyToHz(key: number): number {
    return 440 * Math.pow(2, (key - 69) / 12);
}

/** Amplitude of partial `h` (1-based) of a unit-peak-scaled Fourier series. */
function partial(shape: WaveShape, h: number, duty: number): number {
    switch (shape) {
        case 'sine':
            return h === 1 ? 1 : 0;
        case 'saw':
            return ((h % 2 === 1 ? 1 : -1) * 2) / (Math.PI * h);
        case 'square':
            return h % 2 === 1 ? 4 / (Math.PI * h) : 0;
        case 'triangle':
            return h % 2 === 1 ? ((((h - 1) / 2) % 2 === 0 ? 1 : -1) * 8) / (Math.PI * Math.PI * h * h) : 0;
        case 'pulse':
            return (2 / (Math.PI * h)) * Math.sin(Math.PI * h * duty);
    }
}

/**
 * Renders a band-limited wave additively: every partial is an exact integer number of cycles per
 * loop, so the loop is seamless, and partials stop below `min(0.45 * sampleRate, 20 kHz / r)` where
 * `r` is the playback ratio at `maxKey`, so no partial aliases at the sample rate or the output rate.
 * The result is scaled to `peak` of full scale.
 */
export function generateWave(spec: WaveSpec, sampleRate: number): GeneratedWave {
    const target = keyToHz(spec.rootKey);
    let cycles = 1;
    while (Math.round((cycles * sampleRate) / target) < MinLoopFrames) {
        cycles++;
    }
    const period = Math.round((cycles * sampleRate) / target);
    const actualHz = (cycles * sampleRate) / period;
    const exactKey = 69 + 12 * Math.log2(actualHz / 440);
    const rootKey = Math.round(exactKey);
    const pitchCorrection = Math.round((rootKey - exactKey) * 100);

    const ratio = Math.pow(2, (spec.maxKey - spec.rootKey) / 12);
    const limitHz = Math.min(0.45 * sampleRate, AudibleLimitHz / Math.max(ratio, 1));
    const harmonics = Math.max(1, Math.floor(limitHz / actualHz));
    const duty = spec.duty ?? 0.25;

    const looped = spec.seconds === undefined;
    const frames = looped ? period + 2 * LoopMargin : Math.round(spec.seconds! * sampleRate);
    const signal = new Float64Array(frames);
    const step = (2 * Math.PI * cycles) / period;
    for (let h = 1; h <= harmonics; h++) {
        const a = partial(spec.shape, h, duty);
        if (a === 0) {
            continue;
        }
        const w = step * h;
        for (let n = 0; n < frames; n++) {
            signal[n] += a * Math.sin(w * (n - LoopMargin));
        }
    }

    let max = 0;
    for (let n = 0; n < frames; n++) {
        max = Math.max(max, Math.abs(signal[n]));
    }
    const scale = (32767 * (spec.peak ?? 0.9)) / (max || 1);
    const fade = looped ? 0 : Math.min(frames, Math.round(FadeSeconds * sampleRate));
    const pcm = new Int16Array(frames);
    for (let n = 0; n < frames; n++) {
        const gain = n >= frames - fade ? (frames - n) / fade : 1;
        pcm[n] = Math.round(signal[n] * scale * gain);
    }
    return {
        pcm,
        sampleRate,
        rootKey,
        pitchCorrection,
        loop: looped ? { start: LoopMargin, end: LoopMargin + period } : null,
        harmonics
    };
}
