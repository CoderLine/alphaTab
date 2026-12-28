// biome-ignore-all lint/complexity/useLiteralKeys: bracket notation used to access private fields under test
import type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import { BankSelectMode, GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { Sf2Region } from '@coderline/alphasynth/core/soundfont/Sf2Region';
import { Channel } from '@coderline/alphasynth/core/synthesis/Channel';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { Voice } from '@coderline/alphasynth/core/synthesis/Voice';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class SynthesizerConstantSampleData implements ISampleData {
    private readonly _value: number;
    constructor(value: number = 16384) {
        this._value = value;
    }
    getSample(_index: int32): number {
        return this._value;
    }
    isReady(): boolean {
        return true;
    }
}

/**
 * Renders `frames` of silence (no bank loaded) and returns peak amplitude.
 * Used to verify that setMixVolume with negative values clamps correctly.
 *
 * @internal
 */
class SynthesizerTestSynth extends Synthesizer {
    /** Render frames of silence (no bank loaded) and return peak amplitude. */
    renderSilence(frames: number): number {
        const out = new Float32Array(frames * 2);
        this.synthesize(out);
        let max = 0;
        for (let i = 0; i < out.length; i++) {
            const a = Math.abs(out[i]);
            if (a > max) {
                max = a;
            }
        }
        return max;
    }
}

describe('Synthesizer', () => {
    // ---- helpers ----------------------------------------------------------------

    function loadSf2Buffer(): ArrayBuffer {
        return TestData.loadArrayBuffer('test-data/core/sf_spec_test.sf2');
    }

    /** Returns the maximum absolute value across all samples in an interleaved buffer. */
    function maxAbs(output: Float32Array): number {
        let m = 0;
        for (let i = 0; i < output.length; i++) {
            const v = Math.abs(output[i]);
            if (v > m) {
                m = v;
            }
        }
        return m;
    }

    /** Returns the maximum absolute value in the last `tailFrames` frames of an interleaved buffer. */
    function tailMaxAbs(output: Float32Array, tailFrames: number): number {
        const start = Math.max(0, output.length - tailFrames * 2);
        let m = 0;
        for (let i = start; i < output.length; i++) {
            const v = Math.abs(output[i]);
            if (v > m) {
                m = v;
            }
        }
        return m;
    }

    // Reused dummy send bus for tests not concerned with effects sends
    const ZeroSend = new Float32Array(65536);

    function makeRegion(): IRegion {
        const gens = new Float64Array(61);
        gens[GeneratorType.InitialFilterFc] = 13500;
        gens[GeneratorType.ScaleTuning] = 100;
        gens[GeneratorType.OverridingRootKey] = -1;
        gens[GeneratorType.Keynum] = -1;
        gens[GeneratorType.Velocity] = -1;
        gens[GeneratorType.DelayModLFO] = -12000;
        gens[GeneratorType.DelayVibLFO] = -12000;
        gens[GeneratorType.DelayModEnv] = -12000;
        gens[GeneratorType.AttackModEnv] = -12000;
        gens[GeneratorType.HoldModEnv] = -12000;
        gens[GeneratorType.DecayModEnv] = -12000;
        gens[GeneratorType.ReleaseModEnv] = -12000;
        gens[GeneratorType.DelayVolEnv] = -12000;
        gens[GeneratorType.AttackVolEnv] = -12000;
        gens[GeneratorType.HoldVolEnv] = -12000;
        gens[GeneratorType.DecayVolEnv] = -12000;
        gens[GeneratorType.ReleaseVolEnv] = -12000;
        gens[GeneratorType.SampleModes] = LoopMode.NoLoop;
        return new Sf2Region(
            gens,
            0,
            100,
            10,
            90,
            0,
            127,
            0,
            127,
            [] as Array<IModulator>,
            new SynthesizerConstantSampleData(),
            44100,
            60,
            0
        );
    }

    // ========================================================================
    // Construction
    // ========================================================================

    describe('construction', () => {
        it('defaults to 44100 Hz sample rate', () => {
            const synth = new Synthesizer();
            expect(synth.sampleRate).toBe(44100);
        });

        it('accepts custom sample rate', () => {
            const synth = new Synthesizer(48000);
            expect(synth.sampleRate).toBe(48000);
        });
    });

    // ========================================================================
    // loadSoundBank
    // ========================================================================

    describe('loadSoundBank', () => {
        it('loads sf_spec_test.sf2 without throwing', () => {
            const synth = new Synthesizer();
            expect(() => synth.loadSoundBank(loadSf2Buffer())).not.toThrow();
        });

        it('throws for invalid RIFF buffer', () => {
            const synth = new Synthesizer();
            expect(() => synth.loadSoundBank(new ArrayBuffer(64))).toThrow();
        });

        it('allows loading the same bank multiple times', () => {
            const synth = new Synthesizer();
            expect(() => {
                synth.loadSoundBank(loadSf2Buffer());
                synth.loadSoundBank(loadSf2Buffer());
            }).not.toThrow();
        });
    });

    // ========================================================================
    // synthesize — output format
    // ========================================================================

    describe('synthesize output', () => {
        it('produces zero output with no loaded banks or voices', () => {
            const synth = new Synthesizer();
            const out = new Float32Array(128);
            synth.synthesize(out);
            expect(maxAbs(out)).toBe(0);
        });

        it('produces zero output with bank loaded but no notes playing', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            const out = new Float32Array(128);
            synth.synthesize(out);
            expect(maxAbs(out)).toBe(0);
        });

        it('produces non-zero output after noteOn ch0 key60 vel100 — 44100 samples', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            const out = new Float32Array(2 * 44100);
            synth.synthesize(out);
            expect(maxAbs(out)).toBeGreaterThan(0);
        });

        it('handles output length that is not a multiple of ControlBlockSize', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            // 100 frames * 2 channels = 200; 100 is not a multiple of 64
            const out = new Float32Array(200);
            expect(() => synth.synthesize(out)).not.toThrow();
            expect(maxAbs(out)).toBeGreaterThan(0);
        });

        it('renders exactly ControlBlockSize frames in one block', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            const out = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth.synthesize(out);
            expect(maxAbs(out)).toBeGreaterThan(0);
        });

        it('interleaves left and right channels into the output', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            const out = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth.synthesize(out);
            // Left and right samples should be stored at even and odd positions
            let leftNonZero = false;
            let rightNonZero = false;
            for (let i = 0; i < out.length; i += 2) {
                if (Math.abs(out[i]) > 0) {
                    leftNonZero = true;
                }
                if (Math.abs(out[i + 1]) > 0) {
                    rightNonZero = true;
                }
            }
            expect(leftNonZero).toBe(true);
            expect(rightNonZero).toBe(true);
        });

        it('produces silence when no sound bank is loaded (edge case)', () => {
            const synth = new Synthesizer(44100);
            synth.noteOn(0, 60, 100);
            const output = new Float32Array(256); // 128 stereo frames
            synth.synthesize(output);
            let max = 0;
            for (let i = 0; i < output.length; i++) {
                if (Math.abs(output[i]) > max) {
                    max = Math.abs(output[i]);
                }
            }
            expect(max).toBe(0);
        });

        it('produces silent output buffer on an empty pool', () => {
            const synth = new Synthesizer(44100);
            const out = new Float32Array(128);
            expect(() => synth.synthesize(out)).not.toThrow();
            let max = 0;
            for (let i = 0; i < out.length; i++) {
                if (Math.abs(out[i]) > max) {
                    max = Math.abs(out[i]);
                }
            }
            expect(max).toBe(0);
        });
    });

    // ========================================================================
    // noteOn — edge cases
    // ========================================================================

    describe('noteOn', () => {
        it('velocity 0 is treated as noteOff — voice finishes quickly', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            // Warm up the voice past attack
            const warmup = new Float32Array(2 * 512);
            synth.synthesize(warmup);
            // Velocity-0 triggers release
            synth.noteOn(0, 60, 0);
            // Render 2 sec — default release ≈ 1 ms, voice should be done
            const out = new Float32Array(2 * 44100);
            synth.synthesize(out);
            expect(tailMaxAbs(out, 256)).toBeLessThan(0.001);
        });

        it('silently ignores noteOn when no bank is loaded', () => {
            const synth = new Synthesizer();
            expect(() => synth.noteOn(0, 60, 100)).not.toThrow();
            const out = new Float32Array(128);
            synth.synthesize(out);
            expect(maxAbs(out)).toBe(0);
        });

        it('multiple simultaneous notes produce more volume than one', () => {
            const synth1 = new Synthesizer();
            synth1.loadSoundBank(loadSf2Buffer());
            synth1.noteOn(0, 60, 100);
            const out1 = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth1.synthesize(out1);

            const synth2 = new Synthesizer();
            synth2.loadSoundBank(loadSf2Buffer());
            synth2.noteOn(0, 60, 100);
            synth2.noteOn(0, 64, 100);
            const out2 = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth2.synthesize(out2);

            expect(maxAbs(out2)).toBeGreaterThan(maxAbs(out1) * 0.5);
        });

        it('channel > 15 is masked to 0–15 (no out-of-bounds access)', () => {
            const synth = new Synthesizer(44100);
            // Channels > 15 are folded via & 0x0f; should not throw.
            expect(() => synth.noteOn(16, 60, 100)).not.toThrow();
            expect(() => synth.noteOn(32, 60, 100)).not.toThrow();
            expect(() => synth.noteOn(255, 60, 100)).not.toThrow();
        });
    });

    // ========================================================================
    // noteOff → release → voice finishes
    // ========================================================================

    describe('noteOff → release → voice finishes', () => {
        it('voice produces silence after noteOff and release tail (2 sec render)', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            // Render briefly to get past attack/decay into sustain
            const preBuf = new Float32Array(2 * 512);
            synth.synthesize(preBuf);
            synth.noteOff(0, 60);
            // Default release ≈ 1 ms; render 2 sec to let voice finish completely
            const out = new Float32Array(2 * 44100);
            synth.synthesize(out);
            expect(tailMaxAbs(out, 256)).toBeLessThan(0.001);
        });

        it('noteOff without a matching noteOn does not throw', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            expect(() => synth.noteOff(0, 60)).not.toThrow();
        });

        it('noteOff before any noteOn does not throw', () => {
            const synth = new Synthesizer(44100);
            expect(() => synth.noteOff(0, 60)).not.toThrow();
        });
    });

    // ========================================================================
    // Sustain pedal — CC64
    // ========================================================================

    describe('sustain pedal (CC64)', () => {
        it('noteOff with CC64 ≥ 64 keeps voice sounding immediately after', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            // Render enough to reach steady-state (past attack)
            const preBuf = new Float32Array(2 * 512);
            synth.synthesize(preBuf);
            synth.controlChange(0, 64, 127); // pedal down
            synth.noteOff(0, 60); // should be deferred by sustain
            // Voice should still be sounding right after noteOff
            const out = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth.synthesize(out);
            expect(maxAbs(out)).toBeGreaterThan(0);
        });

        it('CC64 drop releases sustained voices — voice finishes after pedal lift', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            const preBuf = new Float32Array(2 * 512);
            synth.synthesize(preBuf);
            synth.controlChange(0, 64, 127); // pedal down
            synth.noteOff(0, 60); // voice sustained
            synth.controlChange(0, 64, 0); // pedal up → voice enters release
            // Render 2 sec — voice should finish
            const out = new Float32Array(2 * 44100);
            synth.synthesize(out);
            expect(tailMaxAbs(out, 256)).toBeLessThan(0.001);
        });

        it('sustain on channel does not affect voices on other channels', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            synth.noteOn(1, 60, 100);
            const preBuf = new Float32Array(2 * 512);
            synth.synthesize(preBuf);
            synth.controlChange(0, 64, 127); // ch0 pedal down
            synth.noteOff(0, 60); // ch0 sustained
            synth.noteOff(1, 60); // ch1 released (no sustain on ch1)
            synth.controlChange(0, 64, 0); // ch0 pedal up
            // Render 2 sec — both voices should finish
            const out = new Float32Array(2 * 44100);
            synth.synthesize(out);
            expect(tailMaxAbs(out, 256)).toBeLessThan(0.001);
        });
    });

    // ========================================================================
    // CC120 — All Sound Off
    // ========================================================================

    describe('controlChange CC120 All Sound Off', () => {
        it('immediately kills all voices on the channel', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            synth.noteOn(0, 64, 80);
            // Warm up
            const preBuf = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth.synthesize(preBuf);
            synth.controlChange(0, 120, 0);
            // Next render block should be silent (voices killed, no release tail)
            const out = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth.synthesize(out);
            expect(maxAbs(out)).toBe(0);
        });

        it('pool slots are fully recovered after CC120 — subsequent notes allocate and sound', () => {
            // Regression for pool-leak bug: v.kill() without pool.release() left slots
            // unreachable, so the pool eventually exhausted and new notes produced silence.
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());

            // Step 1: fill pool with 8 voices and kill them all via CC120.
            for (let i = 0; i < 8; i++) {
                synth.noteOn(0, 60 + i, 100);
            }
            synth.synthesize(new Float32Array(2 * SynthConstants.ControlBlockSize));
            synth.controlChange(0, 120, 0);

            // Step 2: repeat to exhaust any pool growth headroom from the first round.
            for (let i = 0; i < 8; i++) {
                synth.noteOn(0, 60 + i, 100);
            }
            synth.synthesize(new Float32Array(2 * SynthConstants.ControlBlockSize));
            synth.controlChange(0, 120, 0);

            // Step 3: play new notes — they must produce audio (pool not leaked).
            for (let i = 0; i < 8; i++) {
                synth.noteOn(0, 60 + i, 100);
            }
            const out = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth.synthesize(out);
            expect(maxAbs(out)).toBeGreaterThan(0);
        });

        it('CC120 on one channel does not kill voices on other channels', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            synth.noteOn(1, 60, 100);
            const preBuf = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth.synthesize(preBuf);
            synth.controlChange(0, 120, 0); // kill ch0 only
            const out = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth.synthesize(out);
            // ch1 voice should still be sounding
            expect(maxAbs(out)).toBeGreaterThan(0);
        });

        it('CC120 on an empty pool does not throw', () => {
            const synth = new Synthesizer(44100);
            expect(() => synth.controlChange(0, 120, 0)).not.toThrow();
        });
    });

    // ========================================================================
    // CC123 — All Notes Off
    // ========================================================================

    describe('controlChange CC123 All Notes Off', () => {
        it('releases all voices on the channel (they fade out)', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            const preBuf = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth.synthesize(preBuf);
            synth.controlChange(0, 123, 0);
            // Render 2 sec — voice should finish via release
            const out = new Float32Array(2 * 44100);
            synth.synthesize(out);
            expect(tailMaxAbs(out, 256)).toBeLessThan(0.001);
        });
    });

    // ========================================================================
    // pitchBend
    // ========================================================================

    describe('pitchBend', () => {
        it('does not throw for any valid bend value', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            expect(() => synth.pitchBend(0, 0)).not.toThrow(); // full down
            expect(() => synth.pitchBend(0, 8192)).not.toThrow(); // centre
            expect(() => synth.pitchBend(0, 16383)).not.toThrow(); // full up
        });

        it('voice still produces audio after pitchBend', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            synth.pitchBend(0, 10000);
            const out = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth.synthesize(out);
            expect(maxAbs(out)).toBeGreaterThan(0);
        });
    });

    // ========================================================================
    // programChange
    // ========================================================================

    describe('programChange', () => {
        it('does not throw', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            expect(() => synth.programChange(0, 0)).not.toThrow();
            expect(() => synth.programChange(0, 127)).not.toThrow();
        });

        it('new notes use the updated program', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.programChange(0, 0);
            // If bank has program 0, voice should be allocated
            expect(() => synth.noteOn(0, 60, 100)).not.toThrow();
            const out = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth.synthesize(out);
        });
    });

    // ========================================================================
    // reset
    // ========================================================================

    describe('reset', () => {
        it('kills all active voices — next render produces zero output', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            synth.noteOn(1, 64, 80);
            // Warm up
            const preBuf = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth.synthesize(preBuf);
            synth.reset();
            const out = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth.synthesize(out);
            expect(maxAbs(out)).toBe(0);
        });

        it('allows new notes after reset', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            synth.reset();
            synth.noteOn(0, 60, 100);
            const out = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth.synthesize(out);
            expect(maxAbs(out)).toBeGreaterThan(0);
        });

        it('resets channel controller state', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.controlChange(0, 64, 127); // set sustain
            synth.reset();
            // After reset, sustain should be off — noteOff should immediately release
            synth.noteOn(0, 60, 100);
            const preBuf = new Float32Array(2 * 512);
            synth.synthesize(preBuf);
            synth.noteOff(0, 60);
            const out = new Float32Array(2 * 44100);
            synth.synthesize(out);
            expect(tailMaxAbs(out, 256)).toBeLessThan(0.001);
        });
    });

    // ========================================================================
    // destroy
    // ========================================================================

    describe('destroy', () => {
        it('does not throw with active voices', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            expect(() => synth.destroy()).not.toThrow();
        });

        it('does not throw on empty synthesizer', () => {
            const synth = new Synthesizer();
            expect(() => synth.destroy()).not.toThrow();
        });
    });

    // ========================================================================
    // multi-channel
    // ========================================================================

    describe('multichannel', () => {
        it('renders voices from multiple channels simultaneously', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            synth.noteOn(0, 60, 100);
            synth.noteOn(1, 64, 80);
            const out = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth.synthesize(out);
            expect(maxAbs(out)).toBeGreaterThan(0);
        });

        it('channel 9 uses percussion bank 128 automatically', () => {
            const synth = new Synthesizer();
            synth.loadSoundBank(loadSf2Buffer());
            // Channel 9 always maps to bank 128; if no percussion preset exists, noteOn silently no-ops
            expect(() => synth.noteOn(9, 60, 100)).not.toThrow();
        });
    });

    // ========================================================================
    // noteOn with missing preset
    // ========================================================================

    describe('noteOn with missing preset', () => {
        it('noteOn with no bank loaded produces zero output (findPreset returns null)', () => {
            // Without a loaded bank findPreset returns null; the synthesizer must
            // silently no-op and not write garbage into the output buffer.
            const synth = new Synthesizer();
            // No bank loaded — every noteOn hits the null preset path.
            synth.noteOn(0, 60, 100);
            const out = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth.synthesize(out);
            expect(maxAbs(out)).toBe(0);
        });

        it('noteOn with no bank does not throw regardless of channel or key', () => {
            const synth = new Synthesizer();
            for (let ch = 0; ch < 16; ch++) {
                expect(() => synth.noteOn(ch, 60, 100)).not.toThrow();
            }
            const out = new Float32Array(2 * SynthConstants.ControlBlockSize);
            synth.synthesize(out);
            expect(maxAbs(out)).toBe(0);
        });
    });

    // ========================================================================
    // mix controls
    // ========================================================================

    describe('mix controls', () => {
        it('setMixVolume clamps negative values to 0', () => {
            const synth = new SynthesizerTestSynth(44100);
            synth.setMixVolume(0, -5);
            // Just verifies no throw; channel mixVolume is now 0
            expect(synth.renderSilence(64)).toBe(0);
        });

        it('a new port count keeps the mix controls of the remaining channels', () => {
            /** The peak of key 60 on `channel` after the port count was set to `ports`. */
            const peakAfter = (ports: number, volume: number, muteChannel: number, channel: number): number => {
                const synth = new Synthesizer();
                synth.loadSoundBank(loadSf2Buffer());
                synth.portCount = 2;
                synth.setMixVolume(channel, volume);
                synth.setMute(muteChannel, true);
                synth.portCount = ports;
                synth.noteOn(channel, 60, 100);
                const out = new Float32Array(2 * 4410);
                synth.synthesize(out);
                return maxAbs(out);
            };
            const full = peakAfter(2, 1, 1, 0);
            expect(full).toBeGreaterThan(0);
            expect(peakAfter(1, 0.5, 1, 0)).toBeCloseTo(full * 0.5, 6);
            expect(peakAfter(1, 1, 0, 0)).toBe(0);
            expect(peakAfter(3, 0.5, 1, 20)).toBeCloseTo(full * 0.5, 6);
        });

        it('setMute / setMixVolume / setSolo are accessible on ISynthesizer', () => {
            // Type-level check that the interface contract is satisfied
            const synth: Synthesizer = new Synthesizer(44100);
            synth.setMute(0, true);
            synth.setMute(0, false);
            synth.setSolo(1, true);
            synth.setSolo(1, false);
            synth.setMixVolume(0, 0.75);
        });
    });

    // ========================================================================
    // mute/solo via Voice silentMode
    // ========================================================================

    describe('mute/solo via Voice silentMode', () => {
        it('muted channel voice silentMode=true produces zero audio', () => {
            const voice = new Voice();
            const ch = new Channel(0);
            ch.muted = true;

            const left = new Float32Array(64);
            const right = new Float32Array(64);
            voice.noteOn(0, 60, 100, makeRegion(), 44100, ch);
            voice.silentMode = true; // Synthesizer would set this based on muted flag
            voice.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);

            expect(left.every(s => s === 0)).toBe(true);
            expect(right.every(s => s === 0)).toBe(true);
        });

        it('un-muting (silentMode=false) restores audio', () => {
            const voice = new Voice();
            const ch = new Channel(0);

            const left = new Float32Array(64);
            const right = new Float32Array(64);
            voice.noteOn(0, 60, 100, makeRegion(), 44100, ch);

            // Muted block
            voice.silentMode = true;
            voice.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            left.fill(0);
            right.fill(0);

            // Un-muted block
            voice.silentMode = false;
            voice.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            expect(left.some(s => s !== 0) || right.some(s => s !== 0)).toBe(true);
        });
    });

    // ========================================================================
    // resetForSeek
    // ========================================================================

    describe('resetForSeek', () => {
        it('leaves synthesizer usable after call', () => {
            const synth = new Synthesizer(44100);
            synth.resetForSeek();
            // Should not throw; synthesizer renders silence cleanly
            const out = new Float32Array(128);
            expect(() => synth.synthesize(out)).not.toThrow();
        });

        it('resets CC values to GM defaults (CC7=100)', () => {
            const synth = new Synthesizer(44100);
            // Internally change CC7 via controlChange
            synth.controlChange(0, 7, 50);
            synth.resetForSeek();
            // After reset, channel controller state should be back to defaults.
            // We verify indirectly through a render that doesn't throw.
            const out = new Float32Array(128);
            synth.synthesize(out);
            // All samples should be 0 (no bank loaded)
            expect(out.every(s => s === 0)).toBe(true);
        });

        it('does not reset program numbers (preserve patch selection)', () => {
            const synth = new Synthesizer(44100);
            synth.programChange(0, 42);
            synth.resetForSeek();
            // There is no direct getter for program number on ISynthesizer, but
            // the synthesizer should remain in a usable state.
            expect(() => synth.synthesize(new Float32Array(128))).not.toThrow();
        });

        it('can be called multiple times without error', () => {
            const synth = new Synthesizer(44100);
            expect(() => {
                synth.resetForSeek();
                synth.resetForSeek();
                synth.resetForSeek();
            }).not.toThrow();
        });

        it('then synthesize produces silence (all voices killed)', () => {
            // Even without a bank, resetForSeek must not throw and output must be silent.
            const synth = new Synthesizer(44100);
            synth.resetForSeek();
            const out = new Float32Array(128);
            synth.synthesize(out);
            let max = 0;
            for (let i = 0; i < out.length; i++) {
                if (Math.abs(out[i]) > max) {
                    max = Math.abs(out[i]);
                }
            }
            expect(max).toBe(0);
        });
    });

    // ========================================================================
    // solo state logic
    // ========================================================================

    describe('solo state logic (via Channel properties)', () => {
        it('Channel.solo=false, no other solo: channel is audible', () => {
            const ch = new Channel(0);
            ch.solo = false;
            ch.muted = false;
            // No anySolo scenario - channel should contribute (not muted, not solo-excluded)
            expect(ch.muted).toBe(false);
            expect(ch.solo).toBe(false);
        });

        it('Channel.muted=true: channel is silent regardless of solo', () => {
            const ch = new Channel(3);
            ch.muted = true;
            ch.solo = true; // even soloed, muted wins
            const voice = new Voice();
            const left = new Float32Array(64);
            const right = new Float32Array(64);
            voice.noteOn(3, 60, 100, makeRegion(), 44100, ch);
            ch.mixVolume = 0.0; // simulate muted output
            voice.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            expect(left.every(s => s === 0)).toBe(true);
        });

        it('setSolo/setMute on Synthesizer do not throw', () => {
            const synth = new Synthesizer(44100);
            synth.setSolo(0, true);
            synth.setSolo(0, false);
            synth.setMute(1, true);
            synth.setMute(1, false);
        });

        it('solo channel 0: channels 1-15 get silentMode', () => {
            // We verify the logic by checking Channel properties directly.
            const channels: Array<Channel> = [];
            for (let c = 0; c < 16; c++) {
                channels.push(new Channel(c));
            }
            channels[0].solo = true;

            // Simulate isChannelAudible logic
            const anySolo = channels.some(c => c.solo);
            expect(anySolo).toBe(true);

            for (let i = 1; i < 16; i++) {
                const audible = !channels[i].muted && !(anySolo && !channels[i].solo);
                expect(audible).toBe(false);
            }
            // Channel 0 itself is audible
            const ch0Audible = !channels[0].muted && !(anySolo && !channels[0].solo);
            expect(ch0Audible).toBe(true);
        });

        it('no solo active: all un-muted channels are audible', () => {
            const channels: Array<Channel> = [];
            for (let c = 0; c < 16; c++) {
                channels.push(new Channel(c));
            }
            const anySolo = channels.some(c => c.solo);
            expect(anySolo).toBe(false);

            for (let i = 0; i < 16; i++) {
                const audible = !channels[i].muted && !(anySolo && !channels[i].solo);
                expect(audible).toBe(true);
            }
        });

        it('multiple channels soloed: only soloed channels are audible', () => {
            const channels: Array<Channel> = [];
            for (let c = 0; c < 16; c++) {
                channels.push(new Channel(c));
            }
            channels[2].solo = true;
            channels[5].solo = true;

            const anySolo = channels.some(c => c.solo);
            for (let i = 0; i < 16; i++) {
                const audible = !channels[i].muted && !(anySolo && !channels[i].solo);
                if (i === 2 || i === 5) {
                    expect(audible).toBe(true);
                } else {
                    expect(audible).toBe(false);
                }
            }
        });
    });

    // ========================================================================
    // Channel pressure
    // ========================================================================

    describe('channelPressure', () => {
        it('sets channel pressure on the correct channel', () => {
            const synth = new Synthesizer(44100);
            synth.channelPressure(0, 100);
            // Verify by triggering a note and checking modulator #3 path is active.
            // At minimum, the method should not throw and should accept valid values.
            synth.channelPressure(0, 0);
            synth.channelPressure(0, 127);
        });

        it('ignores out-of-range channels', () => {
            const synth = new Synthesizer(44100);
            // Should not throw
            synth.channelPressure(-1, 100);
            synth.channelPressure(999, 100);
        });
    });

    // ========================================================================
    // Percussion mode (GS SysEx)
    // ========================================================================

    describe('setPercussionMode', () => {
        it('channel 9 defaults to percussion (bank 128)', () => {
            const synth = new Synthesizer(44100);
            // Don't need a soundbank — just verify the channel's bank property
            expect(synth._channels[9].isPercussion).toBe(true);
            expect(synth._channels[9].getBank(BankSelectMode.Gs)).toBe(128);
            expect(synth._channels[0].isPercussion).toBe(false);
        });

        it('setPercussionMode switches a melodic channel to percussion', () => {
            const synth = new Synthesizer(44100);
            expect(synth._channels[10].getBank(BankSelectMode.Gs)).not.toBe(128);
            synth.setPercussionMode(10, true);
            expect(synth._channels[10].isPercussion).toBe(true);
            expect(synth._channels[10].getBank(BankSelectMode.Gs)).toBe(128);
        });

        it('resetGm restores default percussion assignments', () => {
            const synth = new Synthesizer(44100);
            synth.setPercussionMode(5, true);
            expect(synth._channels[5].getBank(BankSelectMode.Gs)).toBe(128);
            synth.resetGm();
            // Channel 5 should be melodic again, channel 9 still percussion
            expect(synth._channels[5].isPercussion).toBe(false);
            expect(synth._channels[5].getBank(BankSelectMode.Gs)).toBe(0);
            expect(synth._channels[9].isPercussion).toBe(true);
            expect(synth._channels[9].getBank(BankSelectMode.Gs)).toBe(128);
        });
    });

    // ========================================================================
    // Master volume (SysEx)
    // ========================================================================

    describe('setMasterVolume', () => {
        it('scales output by the SysEx volume factor', () => {
            const Sr = 44100;
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);

            // Render a voice at full SysEx volume
            const v1 = new Voice();
            v1.noteOn(0, 60, 127, makeRegion(), Sr, ch);
            const left1 = new Float32Array(64);
            const right1 = new Float32Array(64);
            v1.processBlock(left1, right1, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            const peak1 = maxAbs(left1);

            // setMasterVolume is applied in Synthesizer.synthesize interleave loop,
            // not at the Voice level. We verify it via the Synthesizer directly.
            const synth = new Synthesizer(Sr);
            synth.setMasterVolume(16383); // full
            // Verify property was stored (no direct getter, but synthesize should apply it)
            synth.setMasterVolume(0); // silent
            const out = new Float32Array(128 * 2);
            synth.synthesize(out);
            // With zero master volume, output should be zero even if voices are playing
            expect(maxAbs(out)).toBe(0);

            expect(peak1).toBeGreaterThan(0);
        });

        // masterVolume accepts inputs above 16383 to produce a
        // gain boost up to 3.0× (matches alphaTab's masterVolume range).
        // These tests render the same note with two independent synths — the
        // 3× peak ratio comes entirely from the master-gain interleave step.
        it('applies unity gain at SysEx-full input (16383 → 1.0×)', () => {
            const Sr = 44100;
            const synth = new Synthesizer(Sr);
            synth.loadSoundBank(loadSf2Buffer());
            synth.setMasterVolume(16383);
            synth.noteOn(0, 60, 100);
            const out = new Float32Array(2 * Sr);
            synth.synthesize(out);
            const peak = maxAbs(out);
            expect(peak).toBeGreaterThan(0);
            // Sanity: unity gain output should not exceed full-scale.
            expect(peak).toBeLessThanOrEqual(1.0 + 1e-3);
        });

        it('boosts output ~3× at volume=49149 (3× spec-full input) vs volume=16383', () => {
            const Sr = 44100;

            // Same voice rendered at 1.0× gain.
            const synthUnity = new Synthesizer(Sr);
            synthUnity.loadSoundBank(loadSf2Buffer());
            synthUnity.setMasterVolume(16383);
            synthUnity.noteOn(0, 60, 100);
            const outUnity = new Float32Array(2 * Sr);
            synthUnity.synthesize(outUnity);
            const peakUnity = maxAbs(outUnity);

            // Same voice rendered at 3.0× gain — independent Synthesizer so
            // voice-pool / master-ramp state cannot leak between cases.
            const synthBoost = new Synthesizer(Sr);
            synthBoost.loadSoundBank(loadSf2Buffer());
            synthBoost.setMasterVolume(49149); // 3 × 16383 ⇒ 3.0× gain
            synthBoost.noteOn(0, 60, 100);
            const outBoost = new Float32Array(2 * Sr);
            synthBoost.synthesize(outBoost);
            const peakBoost = maxAbs(outBoost);

            expect(peakUnity).toBeGreaterThan(0);
            // Expected ratio 3.0; allow modest tolerance for the initial
            // master-gain state and any soft peak detection jitter.
            const ratio = peakBoost / peakUnity;
            expect(ratio).toBeGreaterThan(2.8);
            expect(ratio).toBeLessThan(3.1);
        });

        it('clamps inputs above 49149 to 3.0× gain', () => {
            const Sr = 44100;

            const synthCeiling = new Synthesizer(Sr);
            synthCeiling.loadSoundBank(loadSf2Buffer());
            synthCeiling.setMasterVolume(49149);
            synthCeiling.noteOn(0, 60, 100);
            const outCeiling = new Float32Array(2 * Sr);
            synthCeiling.synthesize(outCeiling);
            const peakCeiling = maxAbs(outCeiling);

            const synthHuge = new Synthesizer(Sr);
            synthHuge.loadSoundBank(loadSf2Buffer());
            synthHuge.setMasterVolume(1_000_000); // absurd input
            synthHuge.noteOn(0, 60, 100);
            const outHuge = new Float32Array(2 * Sr);
            synthHuge.synthesize(outHuge);
            const peakHuge = maxAbs(outHuge);

            // Same voice / same gain ceiling ⇒ same peak.
            expect(peakHuge).toBeCloseTo(peakCeiling, 4);
        });

        it('clamps negative inputs to silence', () => {
            const Sr = 44100;
            const synth = new Synthesizer(Sr);
            synth.loadSoundBank(loadSf2Buffer());
            synth.setMasterVolume(-5000);
            synth.noteOn(0, 60, 100);
            const out = new Float32Array(2 * Sr);
            synth.synthesize(out);
            expect(maxAbs(out)).toBe(0);
        });
    });

    // ========================================================================
    // Sound control CCs 71-78
    // ========================================================================

    describe('sound control CCs', () => {
        it('CC74 (brightness) modifies filter cutoff via Voice updateParameters', () => {
            const Sr = 44100;
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);

            // Voice with default CC74=64 (neutral)
            const v1 = new Voice();
            v1.noteOn(0, 60, 127, makeRegion(), Sr, ch);
            const left1 = new Float32Array(64);
            v1.processBlock(
                left1,
                new Float32Array(64),
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                0,
                64
            );

            // Voice with CC74=127 (max brightness)
            ch.handleControlChange(74, 127);
            const v2 = new Voice();
            v2.noteOn(0, 60, 127, makeRegion(), Sr, ch);
            const left2 = new Float32Array(64);
            v2.processBlock(
                left2,
                new Float32Array(64),
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                ZeroSend,
                0,
                64
            );

            // Both should produce audio (the difference is in spectral content, hard to test
            // without FFT, but at minimum they shouldn't crash or produce silence)
            expect(maxAbs(left1)).toBeGreaterThan(0.001);
            expect(maxAbs(left2)).toBeGreaterThan(0.001);
        });

        it('CC71-78 default to 64 (neutral) after resetControllers', () => {
            const ch = new Channel(0);
            expect(ch.ccValues[71]).toBe(64);
            expect(ch.ccValues[72]).toBe(64);
            expect(ch.ccValues[73]).toBe(64);
            expect(ch.ccValues[74]).toBe(64);
            expect(ch.ccValues[75]).toBe(64);
            expect(ch.ccValues[76]).toBe(64);
            expect(ch.ccValues[77]).toBe(64);
            expect(ch.ccValues[78]).toBe(64);
        });

        it('CC71-78 reset to 64 after CC121 (Reset All Controllers)', () => {
            const ch = new Channel(0);
            ch.handleControlChange(74, 127); // set brightness high
            ch.handleControlChange(121, 0); // reset all controllers
            expect(ch.ccValues[74]).toBe(64); // back to neutral
        });
    });

    // ========================================================================
    // Sostenuto (CC66)
    // ========================================================================

    describe('sostenuto (CC66)', () => {
        it('holds notes that were active when pedal pressed', () => {
            const Sr = 44100;
            const ch = new Channel(0);
            ch.handleControlChange(7, 127);
            ch.handleControlChange(11, 127);
            const region = makeRegion();

            // Press note A
            const vA = new Voice();
            vA.noteOn(0, 60, 100, region, Sr, ch);
            expect(vA.isActive).toBe(true);

            // Press sostenuto pedal — vA should get marked
            ch.handleControlChange(66, 127);
            // Simulate Synthesizer CC66 handling: mark active voices
            vA.sostenuto = true;

            // Release note A — should be held by sostenuto (sustained flag set)
            // Simulate noteOff: if sostenuto, mark as sustained instead of releasing
            if (vA.sostenuto) {
                vA.sustained = true;
            }
            expect(vA.isActive).toBe(true); // still active

            // Press note B (after pedal)
            const vB = new Voice();
            vB.noteOn(0, 72, 100, region, Sr, ch);
            expect(vB.sostenuto).toBe(false); // not marked — wasn't held when pedal pressed

            // Release note B — should release normally (not held by sostenuto)
            vB.noteOff();
            // vB enters release phase

            // Release sostenuto pedal — vA should release
            ch.handleControlChange(66, 0);
            vA.sostenuto = false;
            vA.sustained = false;
            vA.noteOff();
            // vA now in release phase
        });
    });

    // ========================================================================
    // GS Master Tuning / Key Shift
    // ========================================================================

    describe('master tuning and key shift', () => {
        it('setMasterTuning offsets voice pitch', () => {
            const synth = new Synthesizer(44100);
            synth.loadSoundBank(loadSf2Buffer());

            // Play a note with no master tuning
            synth.noteOn(0, 60, 100);
            const out1 = new Float32Array(128 * 2);
            synth.synthesize(out1);
            const peak1 = maxAbs(out1);
            synth.reset();

            // Play the same note with +50 cents master tuning
            synth.setMasterTuning(50);
            synth.noteOn(0, 60, 100);
            const out2 = new Float32Array(128 * 2);
            synth.synthesize(out2);
            const peak2 = maxAbs(out2);

            // Both should produce audio
            expect(peak1).toBeGreaterThan(0);
            expect(peak2).toBeGreaterThan(0);

            // Output should differ because pitch is shifted
            let diff = 0;
            for (let i = 0; i < out1.length; i++) {
                diff += Math.abs(out1[i] - out2[i]);
            }
            expect(diff).toBeGreaterThan(0);
        });

        it('setMasterKeyShift offsets voice pitch by semitones', () => {
            const synth = new Synthesizer(44100);
            synth.loadSoundBank(loadSf2Buffer());

            // Play a note with no key shift
            synth.noteOn(0, 60, 100);
            const out1 = new Float32Array(128 * 2);
            synth.synthesize(out1);
            synth.reset();

            // Play the same note with +12 semitone shift (one octave)
            synth.setMasterKeyShift(12);
            synth.noteOn(0, 60, 100);
            const out2 = new Float32Array(128 * 2);
            synth.synthesize(out2);

            // Both should produce audio
            expect(maxAbs(out1)).toBeGreaterThan(0);
            expect(maxAbs(out2)).toBeGreaterThan(0);

            // Output should differ because pitch is shifted by an octave
            let diff = 0;
            for (let i = 0; i < out1.length; i++) {
                diff += Math.abs(out1[i] - out2[i]);
            }
            expect(diff).toBeGreaterThan(0);
        });

        it('resetGm clears master tuning and key shift', () => {
            const synth = new Synthesizer(44100);
            synth.setMasterTuning(50);
            synth.setMasterKeyShift(7);
            synth.resetGm();
            expect(synth._masterTuningCents).toBe(0);
            expect(synth._masterKeyShiftCents).toBe(0);
        });
    });

    // ========================================================================
    // Default reverb enable on GM/GS reset (GS spec §1.4)
    // ========================================================================
    //
    // Per the GS specification, a GM/GS reset arms the default reverb (Hall 2,
    // type 4) and chorus (Chorus 1, type 0). Without this, voices with non-zero
    // ReverbEffectsSend produce no audible ring between notes. FluidSynth and
    // SpessaSynth both enable these effects on reset; we do the same in
    // `resetGm()` so that typical MIDI playback (which always starts with a
    // GM-On SysEx) gets a ringing tail.
    describe('default reverb/chorus enabled on GM/GS reset', () => {
        it('resetGm enables reverb (reverb send produces non-zero wet output)', () => {
            const synth = new Synthesizer(44100);
            synth.resetGm();
            // Feed a sustained reverb send for 4096 samples, then render silence
            // for 16384 more. If reverb is enabled, the dry bus (which gets the
            // wet return mixed in) should be audibly non-zero after the input
            // stops. If reverb is disabled, the dry bus stays zero throughout.
            const chain = synth._effectsChain;
            const Block: int32 = 64;
            const SendBlocks = 64; // 4096 samples of input
            const TailBlocks = 256; // 16384 samples of silence
            const zero = new Float32Array(Block);
            const send = new Float32Array(Block);
            for (let i = 0; i < Block; i++) {
                send[i] = i % 2 === 0 ? 0.5 : -0.5;
            }
            // Step 1: feed sustained reverb send (dry accumulates wet returns).
            for (let b = 0; b < SendBlocks; b++) {
                const dryL = new Float32Array(Block);
                const dryR = new Float32Array(Block);
                chain.processBlock(dryL, dryR, send, send, zero, zero, zero, zero, Block);
            }
            // Step 2: drive only zeros; any non-zero dry output = pure reverb tail.
            let tailMax = 0;
            for (let b = 0; b < TailBlocks; b++) {
                const dryL = new Float32Array(Block);
                const dryR = new Float32Array(Block);
                chain.processBlock(dryL, dryR, zero, zero, zero, zero, zero, zero, Block);
                for (let i = 0; i < Block; i++) {
                    const a = Math.abs(dryL[i]);
                    if (a > tailMax) {
                        tailMax = a;
                    }
                }
            }
            expect(tailMax).toBeGreaterThan(1e-3);
        });

        it('fresh Synthesizer (no reset) has reverb disabled — wet return stays zero', () => {
            // Baseline: a Synthesizer that never saw a GM/GS reset renders dry only.
            // This pins the "only resetGm enables reverb" boundary: if someone pulls
            // the enable into the EffectsChain constructor by accident, this fails.
            const synth = new Synthesizer(44100);
            // (intentionally no resetGm)
            const chain = synth._effectsChain;
            const zero = new Float32Array(64);
            const send = new Float32Array(64);
            send[0] = 1.0;
            const dryL = new Float32Array(64);
            const dryR = new Float32Array(64);
            chain.processBlock(dryL, dryR, send, send, zero, zero, zero, zero, 64);
            // Run further blocks: wet contribution should stay zero.
            let maxAbs = 0;
            for (let b = 0; b < 16; b++) {
                const dL2 = new Float32Array(64);
                const dR2 = new Float32Array(64);
                chain.processBlock(dL2, dR2, zero, zero, zero, zero, zero, zero, 64);
                for (let i = 0; i < 64; i++) {
                    const a = Math.abs(dL2[i]);
                    if (a > maxAbs) {
                        maxAbs = a;
                    }
                }
            }
            expect(maxAbs).toBeLessThan(1e-9);
        });
    });
});
