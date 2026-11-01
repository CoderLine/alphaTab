import type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { ChorusEffect } from '@coderline/alphasynth/core/effects/ChorusEffect';
import { DelayEffect } from '@coderline/alphasynth/core/effects/DelayEffect';
import { EffectsChain } from '@coderline/alphasynth/core/effects/EffectsChain';
import type { IEffect } from '@coderline/alphasynth/core/effects/IEffect';
import { ReverbEffect } from '@coderline/alphasynth/core/effects/ReverbEffect';
import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { Sf2Region } from '@coderline/alphasynth/core/soundfont/Sf2Region';
import { Channel } from '@coderline/alphasynth/core/synthesis/Channel';
import { Voice } from '@coderline/alphasynth/core/synthesis/Voice';
import { describe, expect, it } from 'vitest';

/**
 * Drives an {@link EffectsChain} over long buffers in `SynthConstants.ControlBlockSize` blocks,
 * the most it processes per call.
 *
 * @internal
 */
class EffectsChainBlocks {
    static process(
        chain: EffectsChain,
        dryL: Float32Array,
        dryR: Float32Array,
        reverbL: Float32Array,
        reverbR: Float32Array,
        chorusL: Float32Array,
        chorusR: Float32Array,
        delayL: Float32Array,
        delayR: Float32Array,
        count: number
    ): void {
        const block = SynthConstants.ControlBlockSize;
        for (let start = 0; start < count; start += block) {
            const end = Math.min(start + block, count);
            chain.processBlock(
                dryL.subarray(start, end),
                dryR.subarray(start, end),
                reverbL.subarray(start, end),
                reverbR.subarray(start, end),
                chorusL.subarray(start, end),
                chorusR.subarray(start, end),
                delayL.subarray(start, end),
                delayR.subarray(start, end),
                end - start
            );
        }
    }
}

/**
 * @internal
 */
class EffectsConstantSampleData implements ISampleData {
    private readonly _v: number;
    constructor(v: number = 0.5) {
        this._v = v;
    }
    getSample(_i: number): number {
        return this._v;
    }
    isReady(): boolean {
        return true;
    }
}

describe('EffectsTests', () => {
    const Sr = 44100;

    /**
     * Builds a test region with all required IRegion fields. sampleRate MUST be set
     * so Oscillator.sampleRateRatio is not NaN — NaN * 0 = NaN (not 0) in IEEE 754,
     * which would contaminate send buffers even when the send level is zero.
     */
    function makeRegion(genOverrides?: Array<[GeneratorType, number]>): IRegion {
        if (genOverrides === undefined) {
            genOverrides = [];
        }
        const gens = new Float64Array(61);
        gens[GeneratorType.InitialFilterFc] = 13500; // fully open
        gens[GeneratorType.ScaleTuning] = 100;
        gens[GeneratorType.OverridingRootKey] = -1;
        gens[GeneratorType.Keynum] = -1;
        gens[GeneratorType.Velocity] = -1;
        gens[GeneratorType.DelayModLFO] = -12000;
        gens[GeneratorType.FreqModLFO] = 0;
        gens[GeneratorType.DelayVibLFO] = -12000;
        gens[GeneratorType.FreqVibLFO] = 0;
        gens[GeneratorType.DelayModEnv] = -12000;
        gens[GeneratorType.AttackModEnv] = -12000;
        gens[GeneratorType.HoldModEnv] = -12000;
        gens[GeneratorType.DecayModEnv] = -12000;
        gens[GeneratorType.ReleaseModEnv] = -12000;
        gens[GeneratorType.DelayVolEnv] = -12000; // ~1 ms (43 samples at 44100 Hz)
        gens[GeneratorType.AttackVolEnv] = -12000; // ~1 ms attack
        gens[GeneratorType.HoldVolEnv] = -12000;
        gens[GeneratorType.DecayVolEnv] = -12000;
        gens[GeneratorType.ReleaseVolEnv] = -12000;
        gens[GeneratorType.SampleModes] = LoopMode.Loop;

        for (let i = 0; i < genOverrides.length; i++) {
            gens[genOverrides[i][0]] = genOverrides[i][1];
        }

        const mods: Array<IModulator> = [];
        return new Sf2Region(gens, 0, 4096, 0, 4095, 0, 127, 0, 127, mods, new EffectsConstantSampleData(), Sr, 60, 0);
    }

    /**
     * Creates a voice that is already past its envelope delay phase.
     * DelayVolEnv = -12000 means ~43 samples of silence before attack begins.
     * To get non-zero output we pre-advance the voice by 100 samples.
     */
    function makeReadyVoice(reverbSend: number, chorusSend: number, delaySendCC94: number = 0): Voice {
        const voice = new Voice();
        const ch = new Channel(0);
        if (delaySendCC94 > 0) {
            ch.ccValues[94] = delaySendCC94;
        }
        voice.noteOn(
            0,
            60,
            100,
            makeRegion([
                [GeneratorType.ReverbEffectsSend, reverbSend],
                [GeneratorType.ChorusEffectsSend, chorusSend]
            ]),
            Sr,
            ch
        );
        // Advance past the delay phase (43 samples) into the attack phase.
        const discard = new Float32Array(100);
        const zero = new Float32Array(100);
        voice.processBlock(discard, discard, zero, zero, zero, zero, zero, zero, 0, 100);
        return voice;
    }

    // ---- ReverbEffect tests ----

    describe('ReverbEffect', () => {
        it('implements IEffect interface', () => {
            const fx: IEffect = new ReverbEffect();
            expect(fx).toBeInstanceOf(ReverbEffect);
            const silence = new Float32Array(1);
            fx.processStereo(silence, silence, new Float32Array(1), new Float32Array(1), 1);
            fx.reset();
        });

        it('produces zero output when input is silent', () => {
            const reverb = new ReverbEffect();
            const sendL = new Float32Array(64);
            const sendR = new Float32Array(64);
            const outL = new Float32Array(64);
            const outR = new Float32Array(64);

            reverb.processStereo(sendL, sendR, outL, outR, 64);

            expect(outL.every(s => s === 0)).toBe(true);
            expect(outR.every(s => s === 0)).toBe(true);
        });

        it('produces non-zero output after the shortest comb delay fills', () => {
            const reverb = new ReverbEffect();
            // Shortest comb filter is 1116 samples at 44100 Hz; feed 1200 to be safe.
            const count = 1200;
            const sendL = new Float32Array(count).fill(0.5);
            const sendR = new Float32Array(count).fill(0.5);
            const outL = new Float32Array(count);
            const outR = new Float32Array(count);

            reverb.processStereo(sendL, sendR, outL, outR, count);

            expect(outL.some(s => s !== 0)).toBe(true);
            expect(outR.some(s => s !== 0)).toBe(true);
        });

        it('output decays to near-zero after input stops', () => {
            const reverb = new ReverbEffect();
            const warmup = 5000;

            const warmL = new Float32Array(warmup).fill(0.5);
            const warmR = new Float32Array(warmup).fill(0.5);
            const discardL = new Float32Array(warmup);
            const discardR = new Float32Array(warmup);
            reverb.processStereo(warmL, warmR, discardL, discardR, warmup);

            // Feed 4 seconds of silence — more than enough to drain all comb delays.
            const tailLen = Sr * 4;
            const silenceL = new Float32Array(tailLen);
            const silenceR = new Float32Array(tailLen);
            const tailOutL = new Float32Array(tailLen);
            const tailOutR = new Float32Array(tailLen);
            reverb.processStereo(silenceL, silenceR, tailOutL, tailOutR, tailLen);

            // Last 100 samples must be essentially silent.
            let sumSq = 0;
            for (let i = tailLen - 100; i < tailLen; i++) {
                sumSq += tailOutL[i] * tailOutL[i] + tailOutR[i] * tailOutR[i];
            }
            const rms = Math.sqrt(sumSq / 200);
            expect(rms).toBeLessThan(1e-6);
        });

        it('reset() silences all delay lines immediately', () => {
            const reverb = new ReverbEffect();

            const warmL = new Float32Array(5000).fill(0.5);
            const warmR = new Float32Array(5000).fill(0.5);
            const junk = new Float32Array(5000);
            reverb.processStereo(warmL, warmR, junk, junk, 5000);

            reverb.reset();

            const outL = new Float32Array(64);
            const outR = new Float32Array(64);
            reverb.processStereo(new Float32Array(64), new Float32Array(64), outL, outR, 64);

            expect(outL.every(s => s === 0)).toBe(true);
            expect(outR.every(s => s === 0)).toBe(true);
        });

        it('L and R outputs differ due to stereo spread', () => {
            const reverb = new ReverbEffect();
            const count = 2000;
            const sendL = new Float32Array(count).fill(0.5);
            const sendR = new Float32Array(count).fill(0.5);
            const outL = new Float32Array(count);
            const outR = new Float32Array(count);

            reverb.processStereo(sendL, sendR, outL, outR, count);

            let differ = false;
            for (let i = 0; i < count; i++) {
                if (outL[i] !== outR[i]) {
                    differ = true;
                    break;
                }
            }
            expect(differ).toBe(true);
        });

        it('higher roomSize gives longer reverb tail', () => {
            const smallRoom = new ReverbEffect(Sr, 0.1, 0.5);
            const largeRoom = new ReverbEffect(Sr, 0.9, 0.5);
            const warmup = 5000;

            const sig = new Float32Array(warmup).fill(0.5);
            const junk = new Float32Array(warmup);
            smallRoom.processStereo(sig, sig, junk, junk, warmup);
            largeRoom.processStereo(
                new Float32Array(warmup).fill(0.5),
                new Float32Array(warmup).fill(0.5),
                junk,
                junk,
                warmup
            );

            const tailLen = Sr;
            const silL = new Float32Array(tailLen);
            const silR = new Float32Array(tailLen);
            const smallTailL = new Float32Array(tailLen);
            const largeTailL = new Float32Array(tailLen);

            const tailJunk = new Float32Array(tailLen);
            smallRoom.processStereo(silL, silR, smallTailL, tailJunk, tailLen);
            largeRoom.processStereo(silL, silR, largeTailL, tailJunk, tailLen);

            let smallEnergy = 0;
            let largeEnergy = 0;
            const halfLen = tailLen >> 1;
            for (let i = halfLen; i < tailLen; i++) {
                smallEnergy += smallTailL[i] * smallTailL[i];
                largeEnergy += largeTailL[i] * largeTailL[i];
            }

            expect(largeEnergy).toBeGreaterThan(smallEnergy);
        });

        it('processes partial block without error', () => {
            const reverb = new ReverbEffect();
            const outL = new Float32Array(10);
            const outR = new Float32Array(10);
            expect(() =>
                reverb.processStereo(new Float32Array(10).fill(0.1), new Float32Array(10).fill(0.1), outL, outR, 10)
            ).not.toThrow();
        });
    });

    // ---- ChorusEffect tests ----

    describe('ChorusEffect', () => {
        it('implements IEffect interface', () => {
            const fx: IEffect = new ChorusEffect();
            expect(fx).toBeInstanceOf(ChorusEffect);
            const silence = new Float32Array(1);
            fx.processStereo(silence, silence, new Float32Array(1), new Float32Array(1), 1);
            fx.reset();
        });

        it('produces zero output when input is silent', () => {
            const chorus = new ChorusEffect();
            const outL = new Float32Array(64);
            const outR = new Float32Array(64);

            chorus.processStereo(new Float32Array(64), new Float32Array(64), outL, outR, 64);

            expect(outL.every(s => s === 0)).toBe(true);
            expect(outR.every(s => s === 0)).toBe(true);
        });

        it('produces non-zero output after minimum base delay has filled', () => {
            const chorus = new ChorusEffect();
            // Shortest base delay is ~6.8 ms * 44100 = ~300 samples; feed 500 to be safe.
            const count = 500;
            const inL = new Float32Array(count).fill(0.5);
            const inR = new Float32Array(count).fill(0.5);
            const outL = new Float32Array(count);
            const outR = new Float32Array(count);

            chorus.processStereo(inL, inR, outL, outR, count);

            expect(outL.some(s => s !== 0)).toBe(true);
        });

        it('reset() clears the delay buffer', () => {
            const chorus = new ChorusEffect();

            const junk = new Float32Array(1000);
            chorus.processStereo(new Float32Array(1000).fill(0.5), new Float32Array(1000).fill(0.5), junk, junk, 1000);

            chorus.reset();

            const outL = new Float32Array(64);
            const outR = new Float32Array(64);
            chorus.processStereo(new Float32Array(64), new Float32Array(64), outL, outR, 64);

            expect(outL.every(s => s === 0)).toBe(true);
            expect(outR.every(s => s === 0)).toBe(true);
        });

        it('L and R outputs differ due to LFO stereo offset (non-constant input)', () => {
            const chorus = new ChorusEffect();
            // A time-varying input is required: with a constant value (e.g. 0.5) the delay
            // buffer is uniform, so reads at any position give the same result regardless of
            // LFO phase — defeating the L/R difference test. Use a linear ramp so the
            // buffer has distinct values at each position.
            const count = 1200;
            const ramp = new Float32Array(count);
            for (let i = 0; i < count; i++) {
                ramp[i] = (i / count) * 0.8;
            }
            const outL = new Float32Array(count);
            const outR = new Float32Array(count);

            // Two passes so the delay buffer is loaded before we measure.
            const junk = new Float32Array(count);
            chorus.processStereo(ramp, ramp, junk, junk, count);
            chorus.processStereo(ramp, ramp, outL, outR, count);

            let differ = false;
            for (let i = 300; i < count; i++) {
                if (Math.abs(outL[i] - outR[i]) > 1e-9) {
                    differ = true;
                    break;
                }
            }
            expect(differ).toBe(true);
        });

        it('output stays within reasonable amplitude bounds (no runaway feedback)', () => {
            const chorus = new ChorusEffect();
            const count = Sr * 2;
            const inL = new Float32Array(count).fill(1.0);
            const inR = new Float32Array(count).fill(1.0);
            const outL = new Float32Array(count);
            const outR = new Float32Array(count);

            chorus.processStereo(inL, inR, outL, outR, count);

            const maxAbs = outL.reduce((m, s) => Math.max(m, Math.abs(s)), 0);
            expect(maxAbs).toBeLessThanOrEqual(2.0);
        });

        it('different sample rates construct without error', () => {
            expect(() => new ChorusEffect(22050)).not.toThrow();
            expect(() => new ChorusEffect(48000)).not.toThrow();
            expect(() => new ChorusEffect(96000)).not.toThrow();
        });
    });

    // ---- DelayEffect tests ----

    describe('DelayEffect', () => {
        it('implements IEffect interface', () => {
            const fx: IEffect = new DelayEffect();
            expect(fx).toBeInstanceOf(DelayEffect);
            const silence = new Float32Array(1);
            fx.processStereo(silence, silence, new Float32Array(1), new Float32Array(1), 1);
            fx.reset();
        });

        it('produces zero output when input is silent', () => {
            const delay = new DelayEffect();
            const outL = new Float32Array(64);
            const outR = new Float32Array(64);

            delay.processStereo(new Float32Array(64), new Float32Array(64), outL, outR, 64);

            expect(outL.every(s => s === 0)).toBe(true);
            expect(outR.every(s => s === 0)).toBe(true);
        });

        it('impulse appears at the correct sample offset', () => {
            // Default delay time is ~340ms = ~14994 samples at 44100 Hz.
            const delaySamples = Math.round(0.34 * Sr);
            const delay = new DelayEffect(Sr);

            // Feed one impulse at sample 0, then enough silence for the echo to arrive.
            const count = delaySamples + 100;
            const sendL = new Float32Array(count);
            const sendR = new Float32Array(count);
            sendL[0] = 1.0;
            const outL = new Float32Array(count);
            const outR = new Float32Array(count);

            delay.processStereo(sendL, sendR, outL, outR, count);

            // The left output should have the impulse at exactly delaySamples offset.
            expect(outL[delaySamples]).not.toBe(0);
            // Before the delay time, output should be zero (except at the very first sample
            // which reads from the write position before the delay has filled).
            let allZeroBefore = true;
            for (let i = 1; i < delaySamples; i++) {
                if (outL[i] !== 0) {
                    allZeroBefore = false;
                    break;
                }
            }
            expect(allZeroBefore).toBe(true);
        });

        it('feedback produces multiple decaying echoes', () => {
            const delaySamples = Math.round(0.34 * Sr);
            const delay = new DelayEffect(Sr);

            // Feed one impulse, wait for 3 echoes.
            const count = delaySamples * 3 + 100;
            const sendL = new Float32Array(count);
            sendL[0] = 1.0;
            const outL = new Float32Array(count);
            const outR = new Float32Array(count);

            delay.processStereo(sendL, new Float32Array(count), outL, outR, count);

            // Ping-pong: first echo appears in left channel, second in right (via cross-feed).
            // The right channel gets the cross-fed signal at 2*delaySamples.
            const echo1L = Math.abs(outL[delaySamples]);
            const echo2R = Math.abs(outR[delaySamples * 2]);

            expect(echo1L).toBeGreaterThan(0);
            expect(echo2R).toBeGreaterThan(0);
            // Second echo should be quieter than first (decaying due to feedback < 1).
            expect(echo2R).toBeLessThan(echo1L);
        });

        it('reset() clears all state', () => {
            const delay = new DelayEffect();

            // Warm up with signal.
            const junk = new Float32Array(20000);
            delay.processStereo(
                new Float32Array(20000).fill(0.5),
                new Float32Array(20000).fill(0.5),
                junk,
                junk,
                20000
            );

            delay.reset();

            // After reset, silent input should produce silent output.
            const outL = new Float32Array(64);
            const outR = new Float32Array(64);
            delay.processStereo(new Float32Array(64), new Float32Array(64), outL, outR, 64);

            expect(outL.every(s => s === 0)).toBe(true);
            expect(outR.every(s => s === 0)).toBe(true);
        });

        it('output stays within reasonable amplitude bounds (no runaway feedback)', () => {
            const delay = new DelayEffect();
            const count = Sr * 2;
            const inL = new Float32Array(count).fill(1.0);
            const inR = new Float32Array(count).fill(1.0);
            const outL = new Float32Array(count);
            const outR = new Float32Array(count);

            delay.processStereo(inL, inR, outL, outR, count);

            const maxAbs = outL.reduce((m, s) => Math.max(m, Math.abs(s)), 0);
            // With feedback=0.35 and damping, output should stay bounded well below 2.
            expect(maxAbs).toBeLessThanOrEqual(2.0);
        });

        it('different sample rates construct without error', () => {
            expect(() => new DelayEffect(22050)).not.toThrow();
            expect(() => new DelayEffect(48000)).not.toThrow();
            expect(() => new DelayEffect(96000)).not.toThrow();
        });
    });

    // ---- EffectsChain tests ----

    describe('EffectsChain', () => {
        it('constructs without error', () => {
            expect(() => new EffectsChain(Sr)).not.toThrow();
        });

        it('reset() does not throw', () => {
            const chain = new EffectsChain(Sr);
            expect(() => chain.reset()).not.toThrow();
        });

        it('zero send buses leave dry buffers unchanged', () => {
            const chain = new EffectsChain(Sr);
            const count = 64;
            // Use 0.25 — exactly representable in float32 — so the float32/float64 identity
            // comparison (`s === 0.25`) is reliable. 0.3 is not exactly representable.
            const dryL = new Float32Array(count).fill(0.25);
            const dryR = new Float32Array(count).fill(0.5);
            const zeroBus = new Float32Array(count);

            chain.processBlock(dryL, dryR, zeroBus, zeroBus, zeroBus, zeroBus, zeroBus, zeroBus, count);

            expect(dryL.every(s => s === 0.25)).toBe(true);
            expect(dryR.every(s => s === 0.5)).toBe(true);
        });

        it('non-zero reverb send bus adds to dry output after delay fills', () => {
            const chain = new EffectsChain(Sr);
            chain.setReverbType(3); // Hall 1 — enables reverb processing
            // Process enough samples to fill the shortest comb delay (1116 samples).
            const count = 1200;
            const dryL = new Float32Array(count);
            const dryR = new Float32Array(count);
            const reverbSend = new Float32Array(count).fill(0.5);
            const zeroBus = new Float32Array(count);

            EffectsChainBlocks.process(
                chain,
                dryL,
                dryR,
                reverbSend,
                reverbSend,
                zeroBus,
                zeroBus,
                zeroBus,
                zeroBus,
                count
            );

            const hasReverb = dryL.some(s => s !== 0) || dryR.some(s => s !== 0);
            expect(hasReverb).toBe(true);
        });

        it('non-zero chorus send bus adds to dry output after delay fills', () => {
            const chain = new EffectsChain(Sr);
            chain.setChorusType(0); // Chorus 1 — enables chorus processing
            // Pre-warm chorus delay lines (~300–362 samples minimum).
            const warmup = 600;
            const junkDry = new Float32Array(warmup);
            const chorusSend = new Float32Array(warmup).fill(0.5);
            const zeroBus = new Float32Array(warmup);
            EffectsChainBlocks.process(
                chain,
                junkDry,
                junkDry,
                zeroBus,
                zeroBus,
                chorusSend,
                chorusSend,
                zeroBus,
                zeroBus,
                warmup
            );

            const count = 64;
            const dryL = new Float32Array(count);
            const dryR = new Float32Array(count);
            const send = new Float32Array(count).fill(0.5);
            const zero = new Float32Array(count);
            chain.processBlock(dryL, dryR, zero, zero, send, send, zero, zero, count);

            const hasChorus = dryL.some(s => s !== 0) || dryR.some(s => s !== 0);
            expect(hasChorus).toBe(true);
        });

        it('non-zero delay send bus adds to dry output after delay fills', () => {
            const chain = new EffectsChain(Sr);
            // Default delay is ~340ms = ~14994 samples. Feed enough to fill it.
            const count = 16000;
            const dryL = new Float32Array(count);
            const dryR = new Float32Array(count);
            const delaySend = new Float32Array(count).fill(0.5);
            const zeroBus = new Float32Array(count);

            EffectsChainBlocks.process(
                chain,
                dryL,
                dryR,
                zeroBus,
                zeroBus,
                zeroBus,
                zeroBus,
                delaySend,
                delaySend,
                count
            );

            const hasDelay = dryL.some(s => s !== 0) || dryR.some(s => s !== 0);
            expect(hasDelay).toBe(true);
        });

        it('reset() clears effects so dry output returns to zero with zero sends', () => {
            const chain = new EffectsChain(Sr);
            chain.setReverbType(3);
            chain.setChorusType(0);
            const warmup = 5000;
            const junk = new Float32Array(warmup);
            const send = new Float32Array(warmup).fill(0.5);
            EffectsChainBlocks.process(chain, junk, junk, send, send, send, send, send, send, warmup);

            chain.reset();

            const count = 64;
            const dryL = new Float32Array(count);
            const dryR = new Float32Array(count);
            const zero = new Float32Array(count);
            chain.processBlock(dryL, dryR, zero, zero, zero, zero, zero, zero, count);

            expect(dryL.every(s => s === 0)).toBe(true);
            expect(dryR.every(s => s === 0)).toBe(true);
        });
    });

    // ---- Spec-test #17: reverb sends ----

    describe('Spec-test #17: reverb send routing', () => {
        it('voice with ReverbEffectsSend=1000 accumulates to reverb send bus', () => {
            const voice = makeReadyVoice(1000, 0);

            const dryL = new Float32Array(64);
            const dryR = new Float32Array(64);
            const reverbL = new Float32Array(64);
            const reverbR = new Float32Array(64);
            const chorusL = new Float32Array(64);
            const chorusR = new Float32Array(64);

            const delayL = new Float32Array(64);
            const delayR = new Float32Array(64);

            voice.processBlock(dryL, dryR, reverbL, reverbR, chorusL, chorusR, delayL, delayR, 0, 64);

            expect(voice.reverbSend).toBeCloseTo(1.0, 5);
            expect(reverbL.some(s => s !== 0)).toBe(true);
            expect(reverbR.some(s => s !== 0)).toBe(true);
            // Chorus send must be zero with chorusSend=0
            expect(chorusL.every(s => s === 0)).toBe(true);
        });

        it('voice with ReverbEffectsSend=0 does not write to reverb send bus', () => {
            const voice = makeReadyVoice(0, 0);

            const reverbL = new Float32Array(64);
            const reverbR = new Float32Array(64);

            voice.processBlock(
                new Float32Array(64),
                new Float32Array(64),
                reverbL,
                reverbR,
                new Float32Array(64),
                new Float32Array(64),
                new Float32Array(64),
                new Float32Array(64),
                0,
                64
            );

            expect(reverbL.every(s => s === 0)).toBe(true);
            expect(reverbR.every(s => s === 0)).toBe(true);
        });

        it('reverb send level is proportional to ReverbEffectsSend generator', () => {
            const voiceHalf = makeReadyVoice(500, 0);
            const voiceFull = makeReadyVoice(1000, 0);

            const rHalfL = new Float32Array(64);
            const rFullL = new Float32Array(64);
            const zero = new Float32Array(64);

            voiceHalf.processBlock(
                new Float32Array(64),
                new Float32Array(64),
                rHalfL,
                zero,
                zero,
                zero,
                zero,
                zero,
                0,
                64
            );
            voiceFull.processBlock(
                new Float32Array(64),
                new Float32Array(64),
                rFullL,
                zero,
                zero,
                zero,
                zero,
                zero,
                0,
                64
            );

            // Full-send voice should contribute roughly 2× the half-send voice.
            const sumHalf = rHalfL.reduce((a, s) => a + Math.abs(s), 0);
            const sumFull = rFullL.reduce((a, s) => a + Math.abs(s), 0);
            if (sumHalf > 0) {
                expect(sumFull / sumHalf).toBeCloseTo(2.0, 1);
            }
        });

        it('reverb send bus accumulates from multiple voices', () => {
            const v1 = makeReadyVoice(1000, 0);
            const v2 = makeReadyVoice(1000, 0);

            // Use a 1-sample block; voices are already past their delay phase (makeReadyVoice
            // pre-advances 100 samples), so they produce signal immediately.
            const reverbL = new Float32Array(1);
            const zero = new Float32Array(1);
            v1.processBlock(new Float32Array(1), new Float32Array(1), reverbL, zero, zero, zero, zero, zero, 0, 1);
            const afterV1 = reverbL[0];
            v2.processBlock(new Float32Array(1), new Float32Array(1), reverbL, zero, zero, zero, zero, zero, 0, 1);

            // Both voices contribute to the same buffer — value must have increased.
            expect(afterV1).toBeGreaterThan(0);
            expect(reverbL[0]).toBeGreaterThan(afterV1);
        });
    });

    // ---- Delay send routing (CC94) ----

    describe('Delay send routing (CC94)', () => {
        it('voice with CC94=127 accumulates to delay send bus', () => {
            const voice = makeReadyVoice(0, 0, 127);

            const dryL = new Float32Array(64);
            const dryR = new Float32Array(64);
            const zero = new Float32Array(64);
            const delayL = new Float32Array(64);
            const delayR = new Float32Array(64);

            voice.processBlock(dryL, dryR, zero, zero, zero, zero, delayL, delayR, 0, 64);

            expect(voice.delaySend).toBeCloseTo(1.0, 2);
            expect(delayL.some(s => s !== 0)).toBe(true);
            expect(delayR.some(s => s !== 0)).toBe(true);
        });

        it('voice with CC94=0 does not write to delay send bus', () => {
            const voice = makeReadyVoice(0, 0, 0);

            const delayL = new Float32Array(64);
            const delayR = new Float32Array(64);

            voice.processBlock(
                new Float32Array(64),
                new Float32Array(64),
                new Float32Array(64),
                new Float32Array(64),
                new Float32Array(64),
                new Float32Array(64),
                delayL,
                delayR,
                0,
                64
            );

            expect(delayL.every(s => s === 0)).toBe(true);
            expect(delayR.every(s => s === 0)).toBe(true);
        });

        it('delay send level is proportional to CC94 value', () => {
            const voiceHalf = makeReadyVoice(0, 0, 64);
            const voiceFull = makeReadyVoice(0, 0, 127);

            const dHalfL = new Float32Array(64);
            const dFullL = new Float32Array(64);
            const zero = new Float32Array(64);

            voiceHalf.processBlock(
                new Float32Array(64),
                new Float32Array(64),
                zero,
                zero,
                zero,
                zero,
                dHalfL,
                zero,
                0,
                64
            );
            voiceFull.processBlock(
                new Float32Array(64),
                new Float32Array(64),
                zero,
                zero,
                zero,
                zero,
                dFullL,
                zero,
                0,
                64
            );

            const sumHalf = dHalfL.reduce((a, s) => a + Math.abs(s), 0);
            const sumFull = dFullL.reduce((a, s) => a + Math.abs(s), 0);
            if (sumHalf > 0) {
                // CC94=127 ≈ 2× the send of CC94=64 (actually 127/64 ≈ 1.98).
                expect(sumFull / sumHalf).toBeCloseTo(127 / 64, 1);
            }
        });

        it('delay send does not affect reverb or chorus send buses', () => {
            const voice = makeReadyVoice(0, 0, 127);

            const reverbL = new Float32Array(64);
            const chorusL = new Float32Array(64);
            const zero = new Float32Array(64);

            voice.processBlock(
                new Float32Array(64),
                new Float32Array(64),
                reverbL,
                zero,
                chorusL,
                zero,
                new Float32Array(64),
                zero,
                0,
                64
            );

            expect(reverbL.every(s => s === 0)).toBe(true);
            expect(chorusL.every(s => s === 0)).toBe(true);
        });
    });

    // ---- Spec-test #18: chorus sends ----

    describe('Spec-test #18: chorus send routing', () => {
        it('voice with ChorusEffectsSend=1000 accumulates to chorus send bus', () => {
            const voice = makeReadyVoice(0, 1000);

            const dryL = new Float32Array(64);
            const dryR = new Float32Array(64);
            const reverbL = new Float32Array(64);
            const reverbR = new Float32Array(64);
            const chorusL = new Float32Array(64);
            const chorusR = new Float32Array(64);

            const delayL2 = new Float32Array(64);
            const delayR2 = new Float32Array(64);

            voice.processBlock(dryL, dryR, reverbL, reverbR, chorusL, chorusR, delayL2, delayR2, 0, 64);

            expect(voice.chorusSend).toBeCloseTo(1.0, 5);
            expect(chorusL.some(s => s !== 0)).toBe(true);
            expect(chorusR.some(s => s !== 0)).toBe(true);
            // Reverb send must be zero with reverbSend=0
            expect(reverbL.every(s => s === 0)).toBe(true);
        });

        it('voice with ChorusEffectsSend=0 does not write to chorus send bus', () => {
            const voice = makeReadyVoice(0, 0);

            const chorusL = new Float32Array(64);
            const chorusR = new Float32Array(64);

            voice.processBlock(
                new Float32Array(64),
                new Float32Array(64),
                new Float32Array(64),
                new Float32Array(64),
                chorusL,
                chorusR,
                new Float32Array(64),
                new Float32Array(64),
                0,
                64
            );

            expect(chorusL.every(s => s === 0)).toBe(true);
            expect(chorusR.every(s => s === 0)).toBe(true);
        });

        it('chorus send level is proportional to ChorusEffectsSend generator', () => {
            const voiceHalf = makeReadyVoice(0, 500);
            const voiceFull = makeReadyVoice(0, 1000);

            const cHalfL = new Float32Array(64);
            const cFullL = new Float32Array(64);
            const zero = new Float32Array(64);

            voiceHalf.processBlock(
                new Float32Array(64),
                new Float32Array(64),
                zero,
                zero,
                cHalfL,
                zero,
                zero,
                zero,
                0,
                64
            );
            voiceFull.processBlock(
                new Float32Array(64),
                new Float32Array(64),
                zero,
                zero,
                cFullL,
                zero,
                zero,
                zero,
                0,
                64
            );

            const sumHalf = cHalfL.reduce((a, s) => a + Math.abs(s), 0);
            const sumFull = cFullL.reduce((a, s) => a + Math.abs(s), 0);
            if (sumHalf > 0) {
                expect(sumFull / sumHalf).toBeCloseTo(2.0, 1);
            }
        });

        it('send bus receives panned contributions (pan=+500 routes mostly to right)', () => {
            // Note: pan is re-evaluated in updateParameters each processBlock call,
            // so we override the generator and then call processBlock.
            const voice = makeReadyVoice(0, 1000);
            voice.region.generators[GeneratorType.Pan] = 500;

            // Re-advance to let updateParameters pick up the new pan value.
            const discard = new Float32Array(64);
            const zero = new Float32Array(64);
            voice.processBlock(discard, discard, zero, zero, zero, zero, zero, zero, 0, 64);

            const chorusL = new Float32Array(64);
            const chorusR = new Float32Array(64);
            voice.processBlock(
                new Float32Array(64),
                new Float32Array(64),
                zero,
                zero,
                chorusL,
                chorusR,
                zero,
                zero,
                0,
                64
            );

            // With full-right pan, the right chorus send should dominate the left.
            const sumL = chorusL.reduce((a, s) => a + Math.abs(s), 0);
            const sumR = chorusR.reduce((a, s) => a + Math.abs(s), 0);
            expect(sumR).toBeGreaterThan(sumL);
        });
    });

    // ---- Parametric effects (GS type selection) ----

    describe('ReverbEffect.setParameters', () => {
        it('changes output characteristics when roomSize differs', () => {
            const reverbSmall = new ReverbEffect(Sr);
            const reverbLarge = new ReverbEffect(Sr);
            reverbSmall.setParameters(0.2, 0.5, 1.0);
            reverbLarge.setParameters(0.9, 0.5, 1.0);

            const warmup = 5000;
            const sig = new Float32Array(warmup).fill(0.5);
            const junk = new Float32Array(warmup);
            reverbSmall.processStereo(sig, sig, junk, junk, warmup);
            reverbLarge.processStereo(
                new Float32Array(warmup).fill(0.5),
                new Float32Array(warmup).fill(0.5),
                junk,
                junk,
                warmup
            );

            // Measure tail energy: large room should have more.
            const tailLen = Sr;
            const silL = new Float32Array(tailLen);
            const silR = new Float32Array(tailLen);
            const smallTailL = new Float32Array(tailLen);
            const largeTailL = new Float32Array(tailLen);
            const tailJunk = new Float32Array(tailLen);
            reverbSmall.processStereo(silL, silR, smallTailL, tailJunk, tailLen);
            reverbLarge.processStereo(silL, silR, largeTailL, tailJunk, tailLen);

            let smallEnergy = 0;
            let largeEnergy = 0;
            const halfLen = tailLen >> 1;
            for (let i = halfLen; i < tailLen; i++) {
                smallEnergy += smallTailL[i] * smallTailL[i];
                largeEnergy += largeTailL[i] * largeTailL[i];
            }
            expect(largeEnergy).toBeGreaterThan(smallEnergy);
        });

        it('width=0 produces identical L and R output', () => {
            const reverb = new ReverbEffect(Sr);
            reverb.setParameters(0.5, 0.5, 0.0);

            const count = 2000;
            const sendL = new Float32Array(count).fill(0.5);
            const sendR = new Float32Array(count).fill(0.5);
            const outL = new Float32Array(count);
            const outR = new Float32Array(count);
            reverb.processStereo(sendL, sendR, outL, outR, count);

            for (let i = 0; i < count; i++) {
                expect(outL[i]).toBeCloseTo(outR[i], 10);
            }
        });

        it('default parameters produce same output as unmodified constructor', () => {
            const reverbDefault = new ReverbEffect(Sr);
            const reverbExplicit = new ReverbEffect(Sr);
            reverbExplicit.setParameters(0.5, 0.5, 1.0);

            const count = 2000;
            const sendL = new Float32Array(count).fill(0.3);
            const sendR = new Float32Array(count).fill(0.3);
            const outDefaultL = new Float32Array(count);
            const outDefaultR = new Float32Array(count);
            const outExplicitL = new Float32Array(count);
            const outExplicitR = new Float32Array(count);

            reverbDefault.processStereo(sendL, sendR, outDefaultL, outDefaultR, count);
            reverbExplicit.processStereo(sendL, sendR, outExplicitL, outExplicitR, count);

            for (let i = 0; i < count; i++) {
                expect(outExplicitL[i]).toBeCloseTo(outDefaultL[i], 10);
                expect(outExplicitR[i]).toBeCloseTo(outDefaultR[i], 10);
            }
        });
    });

    describe('ChorusEffect.setParameters', () => {
        it('changing rate alters the modulation pattern', () => {
            const chorusSlow = new ChorusEffect(Sr);
            const chorusFast = new ChorusEffect(Sr);
            chorusSlow.setParameters(0.3, 0.5, 0.0);
            chorusFast.setParameters(2.0, 0.5, 0.0);

            // Use a ramp input so the delay buffer has distinct values.
            const count = 2000;
            const ramp = new Float32Array(count);
            for (let i = 0; i < count; i++) {
                ramp[i] = (i / count) * 0.8;
            }
            const outSlowL = new Float32Array(count);
            const outFastL = new Float32Array(count);
            const junk = new Float32Array(count);

            chorusSlow.processStereo(ramp, ramp, outSlowL, junk, count);
            chorusFast.processStereo(ramp, ramp, outFastL, junk, count);

            // After the delay fills, the outputs should differ.
            let differ = false;
            for (let i = 500; i < count; i++) {
                if (Math.abs(outSlowL[i] - outFastL[i]) > 1e-6) {
                    differ = true;
                    break;
                }
            }
            expect(differ).toBe(true);
        });

        it('feedback produces louder sustained output than no feedback', () => {
            const chorusNoFB = new ChorusEffect(Sr);
            const chorusFB = new ChorusEffect(Sr);
            chorusNoFB.setParameters(0.77, 0.5, 0.0);
            chorusFB.setParameters(0.77, 0.5, 0.5);

            const count = 4000;
            const sig = new Float32Array(count).fill(0.5);
            const outNoFBL = new Float32Array(count);
            const outFBL = new Float32Array(count);
            const junk = new Float32Array(count);

            chorusNoFB.processStereo(sig, sig, outNoFBL, junk, count);
            chorusFB.processStereo(sig, sig, outFBL, junk, count);

            // Compare energy in the second half (after delay lines fill).
            let energyNoFB = 0;
            let energyFB = 0;
            for (let i = count >> 1; i < count; i++) {
                energyNoFB += outNoFBL[i] * outNoFBL[i];
                energyFB += outFBL[i] * outFBL[i];
            }
            expect(energyFB).toBeGreaterThan(energyNoFB);
        });

        it('depth=0 produces nearly constant output (no modulation)', () => {
            const chorus = new ChorusEffect(Sr);
            chorus.setParameters(0.77, 0.0, 0.0);

            const count = 2000;
            const sig = new Float32Array(count).fill(0.5);
            const outL = new Float32Array(count);
            const junk = new Float32Array(count);
            chorus.processStereo(sig, sig, outL, junk, count);

            // After the delay fills, output should be nearly constant.
            let maxDiff = 0;
            for (let i = 500; i < count - 1; i++) {
                const diff = Math.abs(outL[i + 1] - outL[i]);
                if (diff > maxDiff) {
                    maxDiff = diff;
                }
            }
            expect(maxDiff).toBeLessThan(1e-6);
        });
    });

    describe('EffectsChain GS type selection', () => {
        /** Processes totalSamples through an EffectsChain in 64-sample blocks,
         *  matching the synthesizer's block size. Returns accumulated dry L output. */
        function processInBlocks(
            chain: EffectsChain,
            totalSamples: number,
            reverbLevel: number,
            chorusLevel: number
        ): Float32Array {
            const bs = 64;
            const result = new Float32Array(totalSamples);
            const dryL = new Float32Array(bs);
            const dryR = new Float32Array(bs);
            const revSendL = new Float32Array(bs);
            const revSendR = new Float32Array(bs);
            const choSendL = new Float32Array(bs);
            const choSendR = new Float32Array(bs);
            const zeroBus = new Float32Array(bs);
            for (let off = 0; off < totalSamples; off += bs) {
                const count = Math.min(bs, totalSamples - off);
                dryL.fill(0);
                dryR.fill(0);
                revSendL.fill(reverbLevel);
                revSendR.fill(reverbLevel);
                // Use a ramp-like value for chorus so delay reads are position-dependent.
                for (let i = 0; i < count; i++) {
                    choSendL[i] = chorusLevel * ((off + i) / totalSamples);
                    choSendR[i] = choSendL[i];
                }
                chain.processBlock(dryL, dryR, revSendL, revSendR, choSendL, choSendR, zeroBus, zeroBus, count);
                for (let i = 0; i < count; i++) {
                    result[off + i] = dryL[i];
                }
            }
            return result;
        }

        it('setReverbType changes reverb output', () => {
            const chain1 = new EffectsChain(Sr);
            const chain2 = new EffectsChain(Sr);
            chain1.setReverbType(0); // Room 1 (roomSize=0.3)
            chain2.setReverbType(4); // Hall 2 (roomSize=0.85)

            // Process enough blocks for the comb filters to fill (~1116 samples).
            const totalSamples = 5120; // 80 blocks of 64
            const out1 = processInBlocks(chain1, totalSamples, 0.5, 0.0);
            const out2 = processInBlocks(chain2, totalSamples, 0.5, 0.0);

            let differ = false;
            for (let i = 1200; i < totalSamples; i++) {
                if (Math.abs(out1[i] - out2[i]) > 1e-9) {
                    differ = true;
                    break;
                }
            }
            expect(differ).toBe(true);
        });

        it('setChorusType changes chorus output', () => {
            const chain1 = new EffectsChain(Sr);
            const chain2 = new EffectsChain(Sr);
            chain1.setChorusType(0); // Chorus 1 (rate=0.5, depth=0.3)
            chain2.setChorusType(5); // Flanger (rate=0.3, depth=0.8, feedback=0.7)

            const totalSamples = 2048; // 32 blocks of 64
            const out1 = processInBlocks(chain1, totalSamples, 0.0, 0.5);
            const out2 = processInBlocks(chain2, totalSamples, 0.0, 0.5);

            let differ = false;
            for (let i = 500; i < totalSamples; i++) {
                if (Math.abs(out1[i] - out2[i]) > 1e-9) {
                    differ = true;
                    break;
                }
            }
            expect(differ).toBe(true);
        });

        it('out-of-range type values are silently ignored', () => {
            const chain = new EffectsChain(Sr);
            expect(() => chain.setReverbType(-1)).not.toThrow();
            expect(() => chain.setReverbType(99)).not.toThrow();
            expect(() => chain.setChorusType(-1)).not.toThrow();
            expect(() => chain.setChorusType(99)).not.toThrow();
        });
    });
});
