import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { Sf2Builder } from 'test/test-helpers/Sf2Builder';

/**
 * Measurement helpers for the A4 volume-envelope audit (SF2 2.04 §8.1.2 gens 33–40, §9.1.7).
 *
 * Every bank plays a looped DC sample (value 16384), so the rendered left channel equals the
 * volume-envelope gain times a constant. Levels are reported relative to `refLevel`, the
 * steady-state output of the same DC zone with default generators, which cancels pan, CC7 and
 * velocity attenuation. The filter is bypassed at its default cutoff, and reverb/chorus are off
 * on a fresh `Synthesizer`, so no other stage shapes the measurement.
 * @internal
 */
export class A4VolEnvHelpers {
    /** Skip sentinel for delay/attack/hold/decay (SF2 §8.1.2 gens 33–36). */
    static readonly Skip: number = -32768;

    /**
     * One preset (program 0, bank 0) with one instrument zone playing the looped DC sample.
     * @param gens Flat `[oper, amount, oper, amount, …]` list applied to the instrument zone.
     */
    static dcBank(gens: Array<number>): ArrayBuffer {
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.constant(2000, 16384) });
        const zone = b.addSimplePreset('dc', 0, 0, s).gen(54, 1);
        for (let i = 0; i < gens.length; i += 2) {
            zone.gen(gens[i], gens[i + 1]);
        }
        return b.toArrayBuffer();
    }

    /**
     * Instrument with one looped DC zone per entry of `zoneGens`, zone `i` covering keys
     * `keyLo[i]..keyHi[i]`, wrapped in one preset (program 0, bank 0).
     */
    static layeredDcBank(zoneGens: Array<Array<number>>, keyLo: Array<number>, keyHi: Array<number>): ArrayBuffer {
        const b = new Sf2Builder();
        const s = b.addSample({ data: Sf2Builder.constant(2000, 16384) });
        const inst = b.addInstrument('layers');
        for (let z = 0; z < zoneGens.length; z++) {
            const zone = inst.addZone().keyRange(keyLo[z], keyHi[z]).gen(54, 1);
            const gens = zoneGens[z];
            for (let i = 0; i < gens.length; i += 2) {
                zone.gen(gens[i], gens[i + 1]);
            }
            zone.sampleId(s);
        }
        b.addPreset('layers', 0, 0).addZone().instrument(inst.index);
        return b.toArrayBuffer();
    }

    /** Fresh synthesizer at `sampleRate` with `buffer` loaded. */
    static synth(buffer: ArrayBuffer, sampleRate: number): Synthesizer {
        const s = new Synthesizer(sampleRate);
        s.loadSoundBank(buffer);
        return s;
    }

    /** Renders `frames` frames and returns the left channel. */
    static left(synth: Synthesizer, frames: number): Float32Array {
        const out = new Float32Array(frames * 2);
        synth.synthesize(out);
        const l = new Float32Array(frames);
        for (let i = 0; i < frames; i++) {
            l[i] = out[i * 2];
        }
        return l;
    }

    /** Renders `frames` frames and returns the right channel. */
    static right(synth: Synthesizer, frames: number): Float32Array {
        const out = new Float32Array(frames * 2);
        synth.synthesize(out);
        const r = new Float32Array(frames);
        for (let i = 0; i < frames; i++) {
            r[i] = out[i * 2 + 1];
        }
        return r;
    }

    /**
     * Key-on of `key` (velocity 127) at frame 0 and, when `offAt ≥ 0`, key-off at frame `offAt`;
     * returns `frames` frames of the left channel.
     */
    static renderNote(
        buffer: ArrayBuffer,
        sampleRate: number,
        key: number,
        offAt: number,
        frames: number
    ): Float32Array {
        const s = A4VolEnvHelpers.synth(buffer, sampleRate);
        s.noteOn(0, key, 127);
        const out = new Float32Array(frames);
        const head = offAt < 0 ? frames : offAt;
        const a = A4VolEnvHelpers.left(s, head);
        out.set(a, 0);
        if (offAt >= 0) {
            s.noteOff(0, key);
            const b = A4VolEnvHelpers.left(s, frames - offAt);
            out.set(b, offAt);
        }
        return out;
    }

    /** Steady-state left-channel output of the default-envelope DC zone at `sampleRate`. */
    static refLevel(sampleRate: number): number {
        const out = A4VolEnvHelpers.renderNote(A4VolEnvHelpers.dcBank([]), sampleRate, 60, -1, 3001);
        return Math.abs(out[3000]);
    }

    /** Level of `out[i]` relative to `ref`, in dB (−Infinity for silence). */
    static db(out: Float32Array, ref: number, i: number): number {
        return 20 * Math.log10(Math.abs(out[i]) / ref);
    }

    /** First frame ≥ `from` whose level is below `thresholdDb`, or −1. */
    static firstBelow(out: Float32Array, ref: number, thresholdDb: number, from: number): number {
        const lim = ref * Math.pow(10, thresholdDb / 20);
        for (let i = from; i < out.length; i++) {
            if (Math.abs(out[i]) < lim) {
                return i;
            }
        }
        return -1;
    }

    /** First frame ≥ `from` whose level is above `thresholdDb`, or −1. */
    static firstAbove(out: Float32Array, ref: number, thresholdDb: number, from: number): number {
        const lim = ref * Math.pow(10, thresholdDb / 20);
        for (let i = from; i < out.length; i++) {
            if (Math.abs(out[i]) > lim) {
                return i;
            }
        }
        return -1;
    }

    /** First frame with a non-zero sample, or −1. */
    static onset(out: Float32Array): number {
        for (let i = 0; i < out.length; i++) {
            if (out[i] !== 0) {
                return i;
            }
        }
        return -1;
    }

    /** Largest absolute sample in `out[from..to)`. */
    static peak(out: Float32Array, from: number, to: number): number {
        let m = 0;
        for (let i = from; i < to; i++) {
            const a = Math.abs(out[i]);
            if (a > m) {
                m = a;
            }
        }
        return m;
    }

    /** Duration of `tc` timecents in frames: 2^(tc/1200) s × rate (SF2 §8.1.2 "absolute timecents"). */
    static tcFrames(tc: number, sampleRate: number): number {
        return Math.pow(2, tc / 1200) * sampleRate;
    }
}
