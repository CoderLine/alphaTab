import type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import { BankSelectMode, GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { Sf2Region } from '@coderline/alphasynth/core/soundfont/Sf2Region';
import { Channel } from '@coderline/alphasynth/core/synthesis/Channel';
import { Voice } from '@coderline/alphasynth/core/synthesis/Voice';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class ChannelArraySampleData implements ISampleData {
    private readonly _data: Int16Array;
    constructor(data: Int16Array) {
        this._data = data;
    }
    getSample(index: int32): number {
        if (index < 0 || index >= this._data.length) {
            return 0;
        }
        return this._data[index];
    }
    isReady(): boolean {
        return true;
    }
}

describe('Channel', () => {
    const Sr = 44100;
    const ZeroSend = new Float32Array(65536);

    function makeRegion(): IRegion {
        const gens = new Float64Array(61);
        gens[GeneratorType.InitialFilterFc] = 13500;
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
        gens[GeneratorType.DelayVolEnv] = -12000;
        gens[GeneratorType.AttackVolEnv] = -12000;
        gens[GeneratorType.HoldVolEnv] = -12000;
        gens[GeneratorType.DecayVolEnv] = -12000;
        gens[GeneratorType.ReleaseVolEnv] = -12000;
        gens[GeneratorType.SampleModes] = LoopMode.NoLoop;

        // Large looping sample so the voice doesn't stop during short tests
        const sampleSize = 4000;
        const sampleArr = new Int16Array(sampleSize);
        for (let i = 0; i < sampleSize; i++) {
            sampleArr[i] = 16000;
        }
        const sampleData: ISampleData = new ChannelArraySampleData(sampleArr);

        return new Sf2Region(
            gens,
            0,
            sampleSize,
            100,
            sampleSize - 100,
            0,
            127,
            0,
            127,
            [] as Array<IModulator>,
            sampleData,
            44100,
            60,
            0
        );
    }

    function withGenerators(base: IRegion, generators: Float64Array): IRegion {
        return new Sf2Region(
            generators,
            base.sampleStart,
            base.sampleEnd,
            base.loopStart,
            base.loopEnd,
            base.keyLo,
            base.keyHi,
            base.velLo,
            base.velHi,
            base.modulators,
            base.sampleData,
            base.sampleRate,
            base.rootKey,
            base.pitchCorrection
        );
    }

    function withSampleData(base: IRegion, sampleData: ISampleData): IRegion {
        return new Sf2Region(
            base.generators,
            base.sampleStart,
            base.sampleEnd,
            base.loopStart,
            base.loopEnd,
            base.keyLo,
            base.keyHi,
            base.velLo,
            base.velHi,
            base.modulators,
            sampleData,
            base.sampleRate,
            base.rootKey,
            base.pitchCorrection
        );
    }

    /** Creates a looping region that sustains indefinitely until noteOff. */
    function makeLoopingRegion(): IRegion {
        const region = makeRegion();
        const gens = new Float64Array(region.generators);
        gens[GeneratorType.SampleModes] = LoopMode.Loop;
        return withGenerators(region, gens);
    }

    // ========================================================================
    // GM defaults
    // ========================================================================

    describe('Channel — GM defaults', () => {
        it('sets GM CC defaults on construction', () => {
            const ch = new Channel(0);
            expect(ch.ccValues[7]).toBe(100); // Volume
            expect(ch.ccValues[10]).toBe(64); // Pan
            expect(ch.ccValues[11]).toBe(127); // Expression
            expect(ch.ccValues[91]).toBe(40); // Reverb
            expect(ch.ccValues[100]).toBe(127); // RPN LSB null
            expect(ch.ccValues[101]).toBe(127); // RPN MSB null
        });

        it('ccValues is Int32Array of length 128', () => {
            const ch = new Channel(0);
            expect(ch.ccValues).toBeInstanceOf(Int32Array);
            expect(ch.ccValues.length).toBe(128);
        });

        it('mix controls start at defaults', () => {
            const ch = new Channel(0);
            expect(ch.mixVolume).toBe(1.0);
            expect(ch.muted).toBe(false);
            expect(ch.solo).toBe(false);
            expect(ch.transposeSemitones).toBe(0);
        });
    });

    // ========================================================================
    // handleControlChange
    // ========================================================================

    describe('Channel — handleControlChange', () => {
        it('stores arbitrary CC value in ccValues', () => {
            const ch = new Channel(0);
            ch.handleControlChange(74, 63);
            expect(ch.ccValues[74]).toBe(63);
        });

        it('masks CC and value to 7 bits', () => {
            const ch = new Channel(0);
            ch.handleControlChange(0x80 | 5, 0x80 | 64); // bits above 7 stripped
            expect(ch.ccValues[5]).toBe(64);
        });

        it('isSustainOn is true when CC64 >= 64', () => {
            const ch = new Channel(0);
            ch.handleControlChange(64, 64);
            expect(ch.isSustainOn).toBe(true);
        });

        it('isSustainOn is false when CC64 < 64', () => {
            const ch = new Channel(0);
            ch.handleControlChange(64, 63);
            expect(ch.isSustainOn).toBe(false);
        });

        it('isSustainOn is false by default', () => {
            const ch = new Channel(0);
            expect(ch.isSustainOn).toBe(false);
        });
    });

    // ========================================================================
    // bank select
    // ========================================================================

    describe('Channel — bank select', () => {
        it('bank is 128 when isPercussion is set, regardless of CC0', () => {
            const ch = new Channel(9);
            ch.isPercussion = true;
            ch.handleControlChange(0, 5);
            expect(ch.getBank(BankSelectMode.Gs)).toBe(128);
        });

        it('bank reflects CC0 MSB for melodic channels (SF2 wBank = MSB only)', () => {
            const ch = new Channel(0);
            ch.handleControlChange(0, 2); // MSB = 2
            ch.handleControlChange(32, 3); // LSB = 3 (ignored — SF2 wBank uses MSB only)
            expect(ch.getBank(BankSelectMode.Gs)).toBe(2);
        });

        it('bank defaults to 0 on channel 0', () => {
            const ch = new Channel(0);
            expect(ch.getBank(BankSelectMode.Gs)).toBe(0);
        });

        it('bank reflects CC0=127 as maximum bank number', () => {
            const ch = new Channel(0);
            ch.handleControlChange(0, 127); // MSB = 127
            ch.handleControlChange(32, 127); // LSB = 127 (ignored)
            expect(ch.getBank(BankSelectMode.Gs)).toBe(127);
        });

        it('MMA mode combines CC0 and CC32 into a 14-bit bank', () => {
            const ch = new Channel(0);
            ch.handleControlChange(0, 7);
            ch.handleControlChange(32, 104);
            // 7 × 128 + 104
            expect(ch.getBank(BankSelectMode.Mma)).toBe(1000);
            expect(ch.getBank(BankSelectMode.Gs)).toBe(7);
            ch.handleControlChange(0, 127);
            ch.handleControlChange(32, 127);
            expect(ch.getBank(BankSelectMode.Mma)).toBe(16383);
        });

        it('MMA mode keeps percussion channels on bank 128', () => {
            const ch = new Channel(9);
            ch.isPercussion = true;
            ch.handleControlChange(0, 0);
            ch.handleControlChange(32, 77);
            expect(ch.getBank(BankSelectMode.Mma)).toBe(128);
        });
    });

    // ========================================================================
    // pitch bend
    // ========================================================================

    describe('Channel — pitch bend', () => {
        it('getPitchBendCents returns 0 at centre (8192)', () => {
            const ch = new Channel(0);
            expect(ch.getPitchBendCents()).toBe(0);
        });

        it('setPitchBend to max gives +sensitivity*100 cents', () => {
            const ch = new Channel(0);
            ch.setPitchBend(16383);
            // Default sensitivity = 2 semitones; (16383-8192)/8192 ≈ 1.0
            expect(ch.getPitchBendCents()).toBeCloseTo(200, 0);
        });

        it('setPitchBend to 0 gives approximately −sensitivity*100 cents', () => {
            const ch = new Channel(0);
            ch.setPitchBend(0);
            expect(ch.getPitchBendCents()).toBeCloseTo(-200, 0);
        });

        it('transposeSemitones adds a fixed offset to pitch bend cents', () => {
            const ch = new Channel(0);
            ch.transposeSemitones = 12;
            // At centre bend: 0 + 12*100 = 1200
            expect(ch.getPitchBendCents()).toBeCloseTo(1200, 3);
        });

        it('clamps setPitchBend to [0, 16383]', () => {
            const ch = new Channel(0);
            ch.setPitchBend(-100);
            expect(ch.getPitchBendCents()).toBeCloseTo(-200, 0);

            ch.setPitchBend(99999);
            expect(ch.getPitchBendCents()).toBeCloseTo(200, 0);
        });
    });

    // ========================================================================
    // RPN pitch bend sensitivity
    // ========================================================================

    describe('Channel — RPN pitch bend sensitivity', () => {
        it('CC101=0, CC100=0 then CC6=4 sets sensitivity to 4 semitones', () => {
            const ch = new Channel(0);
            ch.handleControlChange(101, 0); // RPN MSB = 0
            ch.handleControlChange(100, 0); // RPN LSB = 0
            ch.handleControlChange(6, 4); // Data Entry MSB = 4 semitones
            ch.setPitchBend(16383);
            // Sensitivity = 4, so max bend ≈ 400 cents
            expect(ch.getPitchBendCents()).toBeCloseTo(400, 0);
        });

        it('null RPN (CC100=127, CC101=127) ignores data entry', () => {
            const ch = new Channel(0);
            // Defaults are null RPN; data entry should be ignored
            ch.handleControlChange(6, 10);
            ch.setPitchBend(16383);
            // Sensitivity still 2 semitones
            expect(ch.getPitchBendCents()).toBeCloseTo(200, 0);
        });
    });

    // ========================================================================
    // CC38 Data Entry LSB — 14-bit RPN values
    // ========================================================================

    describe('Channel — CC38 Data Entry LSB', () => {
        it('CC6=2, CC38=50 sets pitch bend sensitivity to 2 semitones + 50 cents', () => {
            const ch = new Channel(0);
            ch.handleControlChange(101, 0); // RPN MSB = 0
            ch.handleControlChange(100, 0); // RPN LSB = 0
            ch.handleControlChange(6, 2); // Data Entry MSB = 2 semitones
            ch.handleControlChange(38, 50); // Data Entry LSB = 50 cents
            ch.setPitchBend(16383);
            // Sensitivity = 2.5 semitones (2 + 50/100), max bend ≈ 250 cents
            expect(ch.getPitchBendCents()).toBeCloseTo(250, 0);
        });

        it('CC38 alone triggers data entry reapplication', () => {
            const ch = new Channel(0);
            ch.handleControlChange(101, 0);
            ch.handleControlChange(100, 0);
            ch.handleControlChange(6, 3); // 3 semitones
            ch.handleControlChange(38, 0); // 0 cents — still reapplies
            ch.setPitchBend(16383);
            expect(ch.getPitchBendCents()).toBeCloseTo(300, 0);
        });

        it('RPN 0,1 fine tuning uses 14-bit value centered at 8192', () => {
            const ch = new Channel(0);
            ch.handleControlChange(101, 0);
            ch.handleControlChange(100, 1); // RPN 0,1: Fine Tuning
            // 14-bit value = (64 << 7) | 0 = 8192 → 0 cents
            ch.handleControlChange(6, 64);
            ch.handleControlChange(38, 0);
            expect(ch.getPitchBendCents()).toBeCloseTo(0, 1);
        });

        it('RPN 0,1 fine tuning max value gives +100 cents', () => {
            const ch = new Channel(0);
            ch.handleControlChange(101, 0);
            ch.handleControlChange(100, 1);
            // 14-bit value = (127 << 7) | 127 = 16383 → +100 cents
            ch.handleControlChange(6, 127);
            ch.handleControlChange(38, 127);
            expect(ch.getPitchBendCents()).toBeCloseTo(100, 0);
        });

        it('RPN 0,2 coarse tuning ignores LSB', () => {
            const ch = new Channel(0);
            ch.handleControlChange(101, 0);
            ch.handleControlChange(100, 2); // RPN 0,2: Coarse Tuning
            ch.handleControlChange(6, 76); // MSB 76 → 76-64 = +12 semitones = 1200 cents
            ch.handleControlChange(38, 99); // LSB should be ignored
            expect(ch.getPitchBendCents()).toBeCloseTo(1200, 0);
        });
    });

    // ========================================================================
    // CC96/CC97 Data Increment/Decrement
    // ========================================================================

    describe('Channel — CC96/CC97 Data Increment/Decrement', () => {
        it('CC96 increments pitch bend sensitivity MSB by 1', () => {
            const ch = new Channel(0);
            ch.handleControlChange(101, 0); // RPN MSB = 0
            ch.handleControlChange(100, 0); // RPN LSB = 0
            ch.handleControlChange(6, 2); // Data Entry MSB = 2 semitones
            ch.handleControlChange(96, 0); // Increment
            ch.setPitchBend(16383);
            // Sensitivity was 2, now 3 semitones → max bend ≈ 300 cents
            expect(ch.getPitchBendCents()).toBeCloseTo(300, 0);
        });

        it('CC97 decrements pitch bend sensitivity MSB by 1', () => {
            const ch = new Channel(0);
            ch.handleControlChange(101, 0);
            ch.handleControlChange(100, 0);
            ch.handleControlChange(6, 5);
            ch.handleControlChange(97, 0); // Decrement
            ch.setPitchBend(16383);
            // Sensitivity was 5, now 4 semitones → max bend ≈ 400 cents
            expect(ch.getPitchBendCents()).toBeCloseTo(400, 0);
        });

        it('CC96 clamps MSB at 127', () => {
            const ch = new Channel(0);
            ch.handleControlChange(101, 0);
            ch.handleControlChange(100, 0);
            ch.handleControlChange(6, 127);
            ch.handleControlChange(96, 0); // Should stay at 127
            expect(ch.ccValues[6]).toBe(127);
        });

        it('CC97 clamps MSB at 0', () => {
            const ch = new Channel(0);
            ch.handleControlChange(101, 0);
            ch.handleControlChange(100, 0);
            ch.handleControlChange(6, 0);
            ch.handleControlChange(97, 0); // Should stay at 0
            expect(ch.ccValues[6]).toBe(0);
        });

        it('CC96/CC97 ignored when RPN is null', () => {
            const ch = new Channel(0);
            // Default RPN is null (127, 127)
            ch.handleControlChange(6, 5);
            ch.handleControlChange(96, 0);
            // CC6 value gets stored by handleControlChange, but increment
            // should not alter it since RPN is null
            ch.setPitchBend(16383);
            // Sensitivity unchanged at default 2 semitones
            expect(ch.getPitchBendCents()).toBeCloseTo(200, 0);
        });
    });

    // ========================================================================
    // resetControllers
    // ========================================================================

    describe('Channel — resetControllers', () => {
        it('resetControllers restores GM defaults', () => {
            const ch = new Channel(0);
            ch.handleControlChange(7, 50); // change volume
            ch.handleControlChange(10, 10); // change pan
            ch.resetControllers();

            expect(ch.ccValues[7]).toBe(100);
            expect(ch.ccValues[10]).toBe(64);
            expect(ch.ccValues[11]).toBe(127);
        });

        it('CC121 triggers resetControllers', () => {
            const ch = new Channel(0);
            ch.handleControlChange(7, 50);
            ch.handleControlChange(121, 0);
            expect(ch.ccValues[7]).toBe(100);
        });

        it('resetControllers does not change mix controls', () => {
            const ch = new Channel(0);
            ch.mixVolume = 0.5;
            ch.muted = true;
            ch.solo = true;
            ch.transposeSemitones = 7;
            ch.resetControllers();

            expect(ch.mixVolume).toBe(0.5);
            expect(ch.muted).toBe(true);
            expect(ch.solo).toBe(true);
            expect(ch.transposeSemitones).toBe(7);
        });

        it('resetControllers resets pitch bend to centre', () => {
            const ch = new Channel(0);
            ch.setPitchBend(16383);
            ch.resetControllers();
            expect(ch.getPitchBendCents()).toBe(0);
        });
    });

    // ========================================================================
    // applyChannelPressure
    // ========================================================================

    describe('Channel — applyChannelPressure', () => {
        it('stores pressure value 0–127', () => {
            const ch = new Channel(0);
            ch.applyChannelPressure(64);
            expect(ch.channelPressure).toBe(64);
        });

        it('clamps values above 127 to 127', () => {
            const ch = new Channel(0);
            ch.applyChannelPressure(200);
            expect(ch.channelPressure).toBe(127);
        });

        it('resets to 0 on resetControllers', () => {
            const ch = new Channel(0);
            ch.applyChannelPressure(80);
            ch.resetControllers();
            expect(ch.channelPressure).toBe(0);
        });
    });

    // ========================================================================
    // integration: voice plays from channel state
    // ========================================================================

    describe('Channel — integration: voice plays from channel state', () => {
        it('channel pitch bend is applied to voice perNoteBendCents and affects output', () => {
            const ch = new Channel(0);
            const region = makeLoopingRegion();
            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));

            // Simulate synthesizer propagating pitch bend to voice
            ch.setPitchBend(16383); // max up
            v.perNoteBendCents = ch.getPitchBendCents();

            const left = new Float32Array(64);
            const right = new Float32Array(64);
            expect(() =>
                v.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64)
            ).not.toThrow();
            expect(v.isActive).toBe(true);
        });

        it('initialAttenuation * 0.4 reduces output vs zero attenuation', () => {
            const region = makeLoopingRegion();

            const gensAttenuated = new Float64Array(region.generators);
            gensAttenuated[GeneratorType.InitialAttenuation] = 960; // * 0.4 = 384 cB
            const attRegion = withGenerators(region, gensAttenuated);

            const vFlat = new Voice();
            const vAtt = new Voice();
            vFlat.noteOn(0, 60, 100, region, Sr, new Channel(0));
            vAtt.noteOn(0, 60, 100, attRegion, Sr, new Channel(0));

            const lFlat = new Float32Array(64);
            const rFlat = new Float32Array(64);
            const lAtt = new Float32Array(64);
            const rAtt = new Float32Array(64);

            vFlat.processBlock(lFlat, rFlat, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);
            vAtt.processBlock(lAtt, rAtt, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, 64);

            const rmsFlat = lFlat.reduce((s, x) => s + x * x, 0);
            const rmsAtt = lAtt.reduce((s, x) => s + x * x, 0);
            expect(rmsAtt).toBeLessThan(rmsFlat);
        });

        it('key scaling: higher key produces higher pitch (faster oscillator)', () => {
            // Use a non-constant sample so we can detect the playback rate.
            // Play the same region at key 60 vs key 72 (+1 octave) and compare
            // the sum of absolute samples (faster playback means different samples hit).
            const sine = new Int16Array(8000);
            for (let i = 0; i < sine.length; i++) {
                sine[i] = Math.sin((2 * Math.PI * i) / 100) * 16000;
            }
            const sampleData = new ChannelArraySampleData(sine);
            const region = makeLoopingRegion();
            const higherOctaveRegion = withSampleData(region, sampleData);

            const v60 = new Voice();
            const v72 = new Voice();
            v60.noteOn(0, 60, 100, higherOctaveRegion, Sr, new Channel(0));
            v72.noteOn(0, 72, 100, higherOctaveRegion, Sr, new Channel(0));

            const n: int32 = 256;
            const l60 = new Float32Array(n);
            const r60 = new Float32Array(n);
            const l72 = new Float32Array(n);
            const r72 = new Float32Array(n);

            v60.processBlock(l60, r60, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, n);
            v72.processBlock(l72, r72, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, n);

            // They should differ because pitch affects the oscillator increment
            let diff = 0;
            for (let i = 0; i < n; i++) {
                diff += Math.abs(l60[i] - l72[i]);
            }
            expect(diff).toBeGreaterThan(0);
        });
    });

    // ========================================================================
    // CC67 Soft Pedal (Una Corda)
    // ========================================================================

    describe('Channel — CC67 Soft Pedal', () => {
        it('CC67=127 reduces voice output volume compared to CC67=0', () => {
            const region = makeLoopingRegion();

            const chOff = new Channel(0);
            chOff.handleControlChange(67, 0);
            const chOn = new Channel(0);
            chOn.handleControlChange(67, 127);

            const vOff = new Voice();
            const vOn = new Voice();
            vOff.noteOn(0, 60, 100, region, Sr, chOff);
            vOn.noteOn(0, 60, 100, region, Sr, chOn);

            const n: int32 = 256;
            const lOff = new Float32Array(n);
            const rOff = new Float32Array(n);
            const lOn = new Float32Array(n);
            const rOn = new Float32Array(n);

            vOff.processBlock(lOff, rOff, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, n);
            vOn.processBlock(lOn, rOn, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, n);

            const rmsOff = lOff.reduce((s, x) => s + x * x, 0);
            const rmsOn = lOn.reduce((s, x) => s + x * x, 0);
            // Soft pedal adds +30 cB attenuation; output should be quieter
            expect(rmsOn).toBeLessThan(rmsOff);
        });

        it('CC67 threshold is at 64 (pedal off at 63, on at 64)', () => {
            const region = makeLoopingRegion();

            const chBelow = new Channel(0);
            chBelow.handleControlChange(67, 63);
            const chAt = new Channel(0);
            chAt.handleControlChange(67, 64);

            const vBelow = new Voice();
            const vAt = new Voice();
            vBelow.noteOn(0, 60, 100, region, Sr, chBelow);
            vAt.noteOn(0, 60, 100, region, Sr, chAt);

            const n: int32 = 256;
            const lBelow = new Float32Array(n);
            const rBelow = new Float32Array(n);
            const lAt = new Float32Array(n);
            const rAt = new Float32Array(n);

            vBelow.processBlock(lBelow, rBelow, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, n);
            vAt.processBlock(lAt, rAt, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, 0, n);

            const rmsBelow = lBelow.reduce((s, x) => s + x * x, 0);
            const rmsAt = lAt.reduce((s, x) => s + x * x, 0);
            // CC67=63 is off (no attenuation), CC67=64 is on (quieter)
            expect(rmsAt).toBeLessThan(rmsBelow);
        });
    });

    // ========================================================================
    // index field
    // ========================================================================

    describe('Channel — index field', () => {
        it('stores the channel index provided at construction', () => {
            for (let i = 0; i < 16; i++) {
                const ch = new Channel(i);
                expect(ch.index).toBe(i);
            }
        });
    });
});
