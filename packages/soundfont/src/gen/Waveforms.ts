import type { Formant, WaveShape, WaveSpec, WaveStack } from 'src/manifest/Model';

/** A generated wave with the pitch and loop that follow from its integer period. */
export interface GeneratedWave {
    pcm: Int16Array;
    sampleRate: number;
    rootKey: number;
    /** `shdr.chPitchCorrection`: cents to add so the wave plays at `rootKey`. */
    pitchCorrection: number;
    loop: { start: number; end: number } | null;
    /** Partials of the base voice. */
    harmonics: number;
    /** Realised detune of each stack voice in cents, in `WaveSpec.stack.voices` order; empty without a stack. */
    voiceCents: Array<number>;
}

/** Frames before and after the loop: SF2 §7.10 asks for at least 8 valid points around it. */
const LoopMargin = 16;
/** Shortest loop; short periods repeat several cycles so the pitch error of rounding stays small. */
const MinLoopFrames = 256;
/** Upper limit of rendered partials relative to the playback rate, below the output Nyquist. */
const AudibleLimitHz = 20000;
const FadeSeconds = 0.01;
/** Partials below this amplitude (about -120 dB of a unit partial) stay below 16-bit resolution and are skipped. */
const PartialFloor = 1e-6;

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
        case 'impulse':
            return 2 / Math.PI;
    }
}

/** Scales the offset from a formant centre so `1 / (1 + x²)` is -3 dB at half the bandwidth. */
const HalfPowerScale = Math.sqrt(Math.SQRT2 - 1);

/**
 * Summed amplitude response of `formants` at `hz`: each resonance is -3 dB at half its bandwidth
 * from its centre and falls 12 dB per octave of distance far from it; 1 without formants.
 */
export function formantGain(formants: ReadonlyArray<Formant> | undefined, hz: number, scale: number = 1): number {
    if (formants === undefined || formants.length === 0) {
        return 1;
    }
    let sum = 0;
    for (const f of formants) {
        const x = ((hz - f.hz * scale) / (f.bandwidthHz * scale * 0.5)) * HalfPowerScale;
        sum += Math.pow(10, f.gainDb / 20) / (1 + x * x);
    }
    return sum;
}

/**
 * Renders a band-limited wave additively: every partial is an exact integer number of cycles per
 * loop, so the loop is seamless, and partials stop below `min(0.45 * sampleRate, 20 kHz / r)` where
 * `r` is the playback ratio at `maxKey`, so no partial aliases at the sample rate or the output rate.
 * The result is scaled to `peak` of full scale.
 */
export function generateWave(spec: WaveSpec, sampleRate: number): GeneratedWave {
    if (spec.stack !== undefined) {
        return generateStack(spec, spec.stack, sampleRate);
    }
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

    const limitHz = partialLimitHz(spec, sampleRate);
    const harmonics = Math.max(1, Math.floor(limitHz / actualHz));
    const duty = spec.duty ?? 0.25;

    const looped = spec.seconds === undefined;
    const frames = looped ? period + 2 * LoopMargin : Math.round(spec.seconds! * sampleRate);
    const signal = new Float64Array(frames);
    const step = (2 * Math.PI * cycles) / period;
    for (let h = 1; h <= harmonics; h++) {
        const a = partial(spec.shape, h, duty) * formantGain(spec.formants, h * actualHz);
        if (Math.abs(a) < PartialFloor) {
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
        harmonics,
        voiceCents: []
    };
}

function partialLimitHz(spec: WaveSpec, sampleRate: number): number {
    const ratio = Math.pow(2, (spec.maxKey - spec.rootKey) / 12);
    return Math.min(0.45 * sampleRate, AudibleLimitHz / Math.max(ratio, 1));
}

function rootOf(cycles: number, frames: number, sampleRate: number): { rootKey: number; pitchCorrection: number } {
    const exactKey = 69 + 12 * Math.log2((cycles * sampleRate) / frames / 440);
    const rootKey = Math.round(exactKey);
    return { rootKey, pitchCorrection: Math.round((rootKey - exactKey) * 100) };
}

/** Deterministic uniform noise in [-1, 1) (mulberry32). */
function noiseSource(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1;
    };
}

/**
 * Adds noise of period `period` through a parallel bank of band-pass resonators at `formants` (or
 * white without), at `level` times the RMS of the periodic part of `signal`. The resonators run
 * over the periodic noise three times so their state wraps around and the loop stays seamless.
 */
function addBreath(
    signal: Float64Array,
    period: number,
    sampleRate: number,
    formants: ReadonlyArray<Formant>,
    level: number
): void {
    const random = noiseSource(period);
    const white = new Float64Array(period);
    for (let i = 0; i < period; i++) {
        white[i] = random();
    }
    const noise = new Float64Array(period);
    const bands = formants.filter(f => f.hz < 0.45 * sampleRate);
    if (bands.length === 0) {
        noise.set(white);
    }
    for (const f of bands) {
        const w0 = (2 * Math.PI * f.hz) / sampleRate;
        const alpha = Math.sin(w0) / (2 * (f.hz / f.bandwidthHz));
        const a0 = 1 + alpha;
        const b0 = alpha / a0;
        const a1 = (-2 * Math.cos(w0)) / a0;
        const a2 = (1 - alpha) / a0;
        const gain = Math.pow(10, f.gainDb / 20);
        let x1 = 0;
        let x2 = 0;
        let y1 = 0;
        let y2 = 0;
        for (let pass = 0; pass < 3; pass++) {
            for (let i = 0; i < period; i++) {
                const x = white[i];
                const y = b0 * x - b0 * x2 - a1 * y1 - a2 * y2;
                x2 = x1;
                x1 = x;
                y2 = y1;
                y1 = y;
                if (pass === 2) {
                    noise[i] += gain * y;
                }
            }
        }
    }
    let voiced = 0;
    let noisy = 0;
    for (let i = 0; i < period; i++) {
        voiced += signal[LoopMargin + i] ** 2;
        noisy += noise[i] ** 2;
    }
    const scale = level * Math.sqrt(voiced / (noisy || 1));
    for (let n = 0; n < signal.length; n++) {
        signal[n] += scale * noise[(((n - LoopMargin) % period) + period) % period];
    }
}

function scaleToPcm(signal: Float64Array, peak: number): Int16Array {
    let max = 0;
    for (let n = 0; n < signal.length; n++) {
        max = Math.max(max, Math.abs(signal[n]));
    }
    const scale = (32767 * peak) / (max || 1);
    const pcm = new Int16Array(signal.length);
    for (let n = 0; n < signal.length; n++) {
        pcm[n] = Math.round(signal[n] * scale);
    }
    return pcm;
}

/**
 * A detuned stack as one loop of `L` frames: voice `i` runs `k_i` whole cycles per loop, so its
 * partial `h` sits exactly on bin `h * k_i` of an `L`-point period and is read from one sine/cosine
 * table without phase drift. Partials follow the band limit of `generateWave` per voice.
 */
function generateStack(spec: WaveSpec, stack: WaveStack, sampleRate: number): GeneratedWave {
    if (spec.seconds !== undefined) {
        throw new Error('a wave stack is always looped; omit seconds');
    }
    const period = Math.round(stack.loopSeconds * sampleRate);
    const baseCycles = Math.max(1, Math.round((period * keyToHz(spec.rootKey)) / sampleRate));
    const voices = [
        { shape: spec.shape, duty: spec.duty, cycles: baseCycles, level: 1, phase: 0, formantScale: 1 },
        ...stack.voices.map(v => {
            let cycles = Math.round(baseCycles * Math.pow(2, v.cents / 1200));
            if (v.cents !== 0 && cycles === baseCycles) {
                cycles += Math.sign(v.cents);
            }
            return {
                shape: v.shape,
                duty: v.duty,
                cycles: Math.max(1, cycles),
                level: v.level ?? 1,
                phase: v.phase ?? 0,
                formantScale: v.formantScale ?? 1
            };
        })
    ];
    const limitHz = partialLimitHz(spec, sampleRate);
    const sin = new Float64Array(period);
    const cos = new Float64Array(period);
    for (let i = 0; i < period; i++) {
        sin[i] = Math.sin((2 * Math.PI * i) / period);
        cos[i] = Math.cos((2 * Math.PI * i) / period);
    }
    const frames = period + 2 * LoopMargin;
    const signal = new Float64Array(frames);
    let baseHarmonics = 0;
    for (const v of voices) {
        const hz = (v.cycles * sampleRate) / period;
        const harmonics = Math.max(1, Math.floor(limitHz / hz));
        baseHarmonics = baseHarmonics || harmonics;
        for (let h = 1; h <= harmonics; h++) {
            const a =
                partial(v.shape, h, v.duty ?? 0.25) * v.level * formantGain(spec.formants, h * hz, v.formantScale);
            if (Math.abs(a) < PartialFloor) {
                continue;
            }
            const bin = h * v.cycles;
            const phi = 2 * Math.PI * h * v.phase;
            const s = a * Math.cos(phi);
            const c = a * Math.sin(phi);
            let idx = (((-bin * LoopMargin) % period) + period) % period;
            for (let n = 0; n < frames; n++) {
                signal[n] += s * sin[idx] + c * cos[idx];
                idx += bin;
                if (idx >= period) {
                    idx -= period;
                }
            }
        }
    }
    if (stack.breath !== undefined && stack.breath > 0) {
        addBreath(signal, period, sampleRate, spec.formants ?? [], stack.breath);
    }
    const { rootKey, pitchCorrection } = rootOf(baseCycles, period, sampleRate);
    return {
        pcm: scaleToPcm(signal, spec.peak ?? 0.9),
        sampleRate,
        rootKey,
        pitchCorrection,
        loop: { start: LoopMargin, end: LoopMargin + period },
        harmonics: baseHarmonics,
        voiceCents: voices.slice(1).map(v => Number((1200 * Math.log2(v.cycles / baseCycles)).toFixed(2)))
    };
}
