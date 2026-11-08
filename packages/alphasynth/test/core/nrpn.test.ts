import type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { Sf2Region } from '@coderline/alphasynth/core/soundfont/Sf2Region';
import { Channel } from '@coderline/alphasynth/core/synthesis/Channel';
import { DrumParameters } from '@coderline/alphasynth/core/synthesis/DrumParameters';
import { Voice } from '@coderline/alphasynth/core/synthesis/Voice';
import { describe, expect, it } from 'vitest';

/**
 * @record
 *
 * @internal
 */
interface StereoRenderResult {
    left: Float32Array;
    right: Float32Array;
    reverbL: Float32Array;
    chorusL: Float32Array;
}

/**
 * @internal
 */
class NrpnRampSampleData implements ISampleData {
    private readonly _length: number;
    constructor(length: number) {
        this._length = length;
    }
    getSample(index: int32): number {
        if (index < 0 || index >= this._length) {
            return 0;
        }
        return ((index % 1000) / 1000) * 32000 - 16000;
    }
    isReady(): boolean {
        return true;
    }
}

describe('NRPN Drum Parameters', () => {
    const Sr = 44100;
    const Block = 64;
    const ZeroSend = new Float32Array(65536);

    function makeRegion(genOverrides?: Array<[GeneratorType, number]>): IRegion {
        if (genOverrides === undefined) {
            genOverrides = [];
        }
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
        gens[GeneratorType.SampleModes] = LoopMode.Loop;

        for (let i = 0; i < genOverrides.length; i++) {
            gens[genOverrides[i][0]] = genOverrides[i][1];
        }

        const sampleData = new NrpnRampSampleData(100000);
        const mods: Array<IModulator> = [];
        return new Sf2Region(gens, 0, 100000, 0, 99999, 0, 127, 0, 127, mods, sampleData, Sr, 60, 0);
    }

    function renderVoice(voice: Voice, count: number): Float32Array {
        const left = new Float32Array(count);
        const right = new Float32Array(count);
        let offset: int32 = 0;
        while (offset < count) {
            const n: int32 = Math.min(Block, count - offset) | 0;
            voice.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, offset, n);
            offset += n;
        }
        return left;
    }

    function renderVoiceStereo(voice: Voice, count: number): StereoRenderResult {
        const left = new Float32Array(count);
        const right = new Float32Array(count);
        const reverbL = new Float32Array(count);
        const reverbR = new Float32Array(count);
        const chorusL = new Float32Array(count);
        const chorusR = new Float32Array(count);
        let offset: int32 = 0;
        while (offset < count) {
            const n: int32 = Math.min(Block, count - offset) | 0;
            voice.processBlock(left, right, reverbL, reverbR, chorusL, chorusR, ZeroSend, ZeroSend, offset, n);
            offset += n;
        }
        return { left, right, reverbL, chorusL };
    }

    function rms(buf: Float32Array): number {
        let sum = 0;
        for (let i = 0; i < buf.length; i++) {
            sum += buf[i] * buf[i];
        }
        return Math.sqrt(sum / buf.length);
    }

    // ========================================================================
    // DrumParameters class
    // ========================================================================

    describe('DrumParameters storage', () => {
        it('initializes with correct defaults', () => {
            const dp = new DrumParameters();
            for (let i = 0; i < 128; i++) {
                expect(dp.pitch[i]).toBe(64);
                expect(dp.level[i]).toBe(-1);
                expect(dp.pan[i]).toBe(-1);
                expect(dp.reverbSend[i]).toBe(-1);
                expect(dp.chorusSend[i]).toBe(-1);
            }
        });

        it('applyNrpn stores pitch value', () => {
            const dp = new DrumParameters();
            dp.applyNrpn(DrumParameters.nrpnPitch, 36, 80);
            expect(dp.pitch[36]).toBe(80);
            expect(dp.pitch[37]).toBe(64); // other notes unchanged
        });

        it('applyNrpn stores level value', () => {
            const dp = new DrumParameters();
            dp.applyNrpn(DrumParameters.nrpnLevel, 38, 100);
            expect(dp.level[38]).toBe(100);
        });

        it('applyNrpn stores pan value', () => {
            const dp = new DrumParameters();
            dp.applyNrpn(DrumParameters.nrpnPan, 42, 1);
            expect(dp.pan[42]).toBe(1);
        });

        it('applyNrpn stores reverb send value', () => {
            const dp = new DrumParameters();
            dp.applyNrpn(DrumParameters.nrpnReverbSend, 46, 64);
            expect(dp.reverbSend[46]).toBe(64);
        });

        it('applyNrpn stores chorus send value', () => {
            const dp = new DrumParameters();
            dp.applyNrpn(DrumParameters.nrpnChorusSend, 49, 32);
            expect(dp.chorusSend[49]).toBe(32);
        });

        it('reset clears all values to defaults', () => {
            const dp = new DrumParameters();
            dp.applyNrpn(DrumParameters.nrpnPitch, 36, 80);
            dp.applyNrpn(DrumParameters.nrpnLevel, 38, 100);
            dp.applyNrpn(DrumParameters.nrpnPan, 42, 1);
            dp.applyNrpn(DrumParameters.nrpnReverbSend, 46, 64);
            dp.applyNrpn(DrumParameters.nrpnChorusSend, 49, 32);
            dp.reset();
            expect(dp.pitch[36]).toBe(64);
            expect(dp.level[38]).toBe(-1);
            expect(dp.pan[42]).toBe(-1);
            expect(dp.reverbSend[46]).toBe(-1);
            expect(dp.chorusSend[49]).toBe(-1);
        });

        it('applyNrpn ignores unknown MSB values', () => {
            const dp = new DrumParameters();
            dp.applyNrpn(99, 36, 80); // unknown MSB
            // All arrays should still have defaults
            expect(dp.pitch[36]).toBe(64);
            expect(dp.level[36]).toBe(-1);
        });
    });

    // ========================================================================
    // Channel NRPN data entry
    // ========================================================================

    describe('Channel NRPN data entry', () => {
        it('NRPN select then data entry stores drum parameter', () => {
            const ch = new Channel(9);
            ch.isPercussion = true;
            // Select NRPN: MSB=24 (pitch), LSB=36 (note C2)
            ch.handleControlChange(99, 24); // NRPN MSB
            ch.handleControlChange(98, 36); // NRPN LSB
            ch.handleControlChange(6, 80); // Data Entry MSB
            expect(ch.drumParameters.pitch[36]).toBe(80);
        });

        it('RPN/NRPN switching: NRPN then RPN routes data entry to RPN', () => {
            const ch = new Channel(0);
            // Select NRPN first
            ch.handleControlChange(99, 24);
            ch.handleControlChange(98, 36);
            // Now select RPN 0,0 (pitch bend sensitivity)
            ch.handleControlChange(101, 0);
            ch.handleControlChange(100, 0);
            ch.handleControlChange(6, 4); // 4 semitones
            // Verify RPN took effect, not NRPN
            ch.setPitchBend(16383);
            expect(ch.getPitchBendCents()).toBeCloseTo(400, 0);
            // Drum parameter should not have been changed
            expect(ch.drumParameters.pitch[36]).toBe(64);
        });

        it('RPN then NRPN routes data entry to NRPN', () => {
            const ch = new Channel(9);
            ch.isPercussion = true;
            // Select RPN first
            ch.handleControlChange(101, 0);
            ch.handleControlChange(100, 0);
            // Now select NRPN
            ch.handleControlChange(99, 26); // level
            ch.handleControlChange(98, 42); // hi-hat note
            ch.handleControlChange(6, 90);
            // Drum level should be set
            expect(ch.drumParameters.level[42]).toBe(90);
            // RPN sensitivity should be unchanged (default 2)
            ch.setPitchBend(16383);
            expect(ch.getPitchBendCents()).toBeCloseTo(200, 0);
        });

        it('NRPN null (CC99=127, CC98=127) ignores data entry', () => {
            const ch = new Channel(9);
            ch.isPercussion = true;
            // Select NRPN null
            ch.handleControlChange(99, 127);
            ch.handleControlChange(98, 127);
            ch.handleControlChange(6, 80);
            // No drum parameters should be changed
            for (let i = 0; i < 128; i++) {
                expect(ch.drumParameters.pitch[i]).toBe(64);
            }
        });

        it('CC96/CC97 increment/decrement works with NRPN', () => {
            const ch = new Channel(9);
            ch.isPercussion = true;
            ch.handleControlChange(99, 24); // pitch
            ch.handleControlChange(98, 36); // note 36
            ch.handleControlChange(6, 70);
            expect(ch.drumParameters.pitch[36]).toBe(70);
            // Increment
            ch.handleControlChange(96, 0);
            expect(ch.drumParameters.pitch[36]).toBe(71);
            // Decrement twice
            ch.handleControlChange(97, 0);
            ch.handleControlChange(97, 0);
            expect(ch.drumParameters.pitch[36]).toBe(69);
        });

        it('resetControllers clears drum parameters', () => {
            const ch = new Channel(9);
            ch.isPercussion = true;
            ch.handleControlChange(99, 24);
            ch.handleControlChange(98, 36);
            ch.handleControlChange(6, 80);
            expect(ch.drumParameters.pitch[36]).toBe(80);
            ch.resetControllers();
            expect(ch.drumParameters.pitch[36]).toBe(64);
        });

        it('multiple drum parameters accumulate (last write wins per param per note)', () => {
            const ch = new Channel(9);
            ch.isPercussion = true;
            // Set pitch for note 36
            ch.handleControlChange(99, 24);
            ch.handleControlChange(98, 36);
            ch.handleControlChange(6, 70);
            // Set level for same note
            ch.handleControlChange(99, 26);
            ch.handleControlChange(98, 36);
            ch.handleControlChange(6, 100);
            // Both should be stored
            expect(ch.drumParameters.pitch[36]).toBe(70);
            expect(ch.drumParameters.level[36]).toBe(100);
            // Overwrite pitch
            ch.handleControlChange(99, 24);
            ch.handleControlChange(98, 36);
            ch.handleControlChange(6, 50);
            expect(ch.drumParameters.pitch[36]).toBe(50);
            expect(ch.drumParameters.level[36]).toBe(100); // unchanged
        });
    });

    // ========================================================================
    // Voice drum parameter application
    // ========================================================================

    describe('Voice drum pitch override', () => {
        it('drum pitch offset changes voice pitch on percussion channel', () => {
            const region = makeRegion();
            const note = 36;

            // Percussion channel with pitch override (+16 semitones from center)
            const chDrum = new Channel(9);
            chDrum.isPercussion = true;
            chDrum.drumParameters.applyNrpn(DrumParameters.nrpnPitch, note, 80);

            const vDrum = new Voice();
            vDrum.noteOn(9, note, 100, region, Sr, chDrum);

            // Reference: same percussion channel, no pitch override (default 64)
            const chRef = new Channel(9);
            chRef.isPercussion = true;

            const vRef = new Voice();
            vRef.noteOn(9, note, 100, region, Sr, chRef);

            const outDrum = renderVoice(vDrum, Block);
            const outRef = renderVoice(vRef, Block);

            // Outputs must differ — pitch offset shifts playback rate
            let maxDiff = 0;
            for (let i = 0; i < Block; i++) {
                const diff = Math.abs(outDrum[i] - outRef[i]);
                if (diff > maxDiff) {
                    maxDiff = diff;
                }
            }
            expect(maxDiff).toBeGreaterThan(0);
        });

        it('drum pitch=64 (center) has no effect', () => {
            const region = makeRegion();
            const note = 36;

            const chDrum = new Channel(9);
            chDrum.isPercussion = true;
            chDrum.drumParameters.applyNrpn(DrumParameters.nrpnPitch, note, 64);

            const vDrum = new Voice();
            vDrum.noteOn(9, note, 100, region, Sr, chDrum);

            const chRef = new Channel(9);
            chRef.isPercussion = true;

            const vRef = new Voice();
            vRef.noteOn(9, note, 100, region, Sr, chRef);

            const outDrum = renderVoice(vDrum, Block);
            const outRef = renderVoice(vRef, Block);

            for (let i = 0; i < Block; i++) {
                expect(outDrum[i]).toBe(outRef[i]);
            }
        });
    });

    describe('Voice drum level override', () => {
        it('drum level=0 produces quieter output than level=127', () => {
            const region = makeRegion();
            const note = 36;

            const chQuiet = new Channel(9);
            chQuiet.isPercussion = true;
            chQuiet.drumParameters.applyNrpn(DrumParameters.nrpnLevel, note, 0);

            const chLoud = new Channel(9);
            chLoud.isPercussion = true;
            chLoud.drumParameters.applyNrpn(DrumParameters.nrpnLevel, note, 127);

            const vQuiet = new Voice();
            vQuiet.noteOn(9, note, 100, region, Sr, chQuiet);
            const vLoud = new Voice();
            vLoud.noteOn(9, note, 100, region, Sr, chLoud);

            const n = 256;
            const outQuiet = renderVoice(vQuiet, n);
            const outLoud = renderVoice(vLoud, n);

            expect(rms(outQuiet)).toBeLessThan(rms(outLoud));
        });

        it('drum level=-1 (sentinel) uses default behaviour', () => {
            const region = makeRegion();
            const note = 36;

            // Sentinel value — should behave like no override
            const chSentinel = new Channel(9);
            chSentinel.isPercussion = true;
            // level[note] is -1 by default

            const chRef = new Channel(9);
            chRef.isPercussion = true;

            const vSent = new Voice();
            vSent.noteOn(9, note, 100, region, Sr, chSentinel);
            const vRef = new Voice();
            vRef.noteOn(9, note, 100, region, Sr, chRef);

            const outSent = renderVoice(vSent, Block);
            const outRef = renderVoice(vRef, Block);

            for (let i = 0; i < Block; i++) {
                expect(outSent[i]).toBe(outRef[i]);
            }
        });
    });

    describe('Voice drum pan override', () => {
        it('drum pan=1 (full left) changes stereo balance vs pan=127 (full right)', () => {
            const region = makeRegion();
            const note = 36;

            const chLeft = new Channel(9);
            chLeft.isPercussion = true;
            chLeft.drumParameters.applyNrpn(DrumParameters.nrpnPan, note, 1);

            const chRight = new Channel(9);
            chRight.isPercussion = true;
            chRight.drumParameters.applyNrpn(DrumParameters.nrpnPan, note, 127);

            const vLeft = new Voice();
            vLeft.noteOn(9, note, 100, region, Sr, chLeft);
            const vRight = new Voice();
            vRight.noteOn(9, note, 100, region, Sr, chRight);

            const n = 256;
            const resultLeft = renderVoiceStereo(vLeft, n);
            const resultRight = renderVoiceStereo(vRight, n);

            // Left-panned voice should have more energy in left channel
            const leftVoiceLeftRms = rms(resultLeft.left);
            const leftVoiceRightRms = rms(resultLeft.right);
            expect(leftVoiceLeftRms).toBeGreaterThan(leftVoiceRightRms);

            // Right-panned voice should have more energy in right channel
            const rightVoiceLeftRms = rms(resultRight.left);
            const rightVoiceRightRms = rms(resultRight.right);
            expect(rightVoiceRightRms).toBeGreaterThan(rightVoiceLeftRms);
        });

        it('drum pan=0 (random/preset) does not override pan', () => {
            const region = makeRegion();
            const note = 36;

            // pan=0 means "use preset default" — should not override
            const chDefault = new Channel(9);
            chDefault.isPercussion = true;
            chDefault.drumParameters.applyNrpn(DrumParameters.nrpnPan, note, 0);

            const chRef = new Channel(9);
            chRef.isPercussion = true;

            const vDefault = new Voice();
            vDefault.noteOn(9, note, 100, region, Sr, chDefault);
            const vRef = new Voice();
            vRef.noteOn(9, note, 100, region, Sr, chRef);

            const n = 256;
            const resultDefault = renderVoiceStereo(vDefault, n);
            const resultRef = renderVoiceStereo(vRef, n);

            // Should be identical — pan=0 means no override
            for (let i = 0; i < n; i++) {
                expect(resultDefault.left[i]).toBe(resultRef.left[i]);
                expect(resultDefault.right[i]).toBe(resultRef.right[i]);
            }
        });
    });

    describe('Voice drum reverb/chorus send override', () => {
        it('drum reverb send override replaces SF2 send level', () => {
            const region = makeRegion([
                [GeneratorType.ReverbEffectsSend, 500] // SF2 default 50%
            ]);
            const note = 36;

            const chOverride = new Channel(9);
            chOverride.isPercussion = true;
            chOverride.drumParameters.applyNrpn(DrumParameters.nrpnReverbSend, note, 0); // dry

            const chRef = new Channel(9);
            chRef.isPercussion = true;

            const vOverride = new Voice();
            vOverride.noteOn(9, note, 100, region, Sr, chOverride);
            const vRef = new Voice();
            vRef.noteOn(9, note, 100, region, Sr, chRef);

            const n = 256;
            const resultOverride = renderVoiceStereo(vOverride, n);
            const resultRef = renderVoiceStereo(vRef, n);

            // Override voice should have zero reverb send, reference should have some
            const overrideReverbRms = rms(resultOverride.reverbL);
            const refReverbRms = rms(resultRef.reverbL);
            expect(overrideReverbRms).toBeLessThan(refReverbRms);
        });

        it('drum chorus send override replaces SF2 send level', () => {
            const region = makeRegion([
                [GeneratorType.ChorusEffectsSend, 500] // SF2 default 50%
            ]);
            const note = 36;

            const chOverride = new Channel(9);
            chOverride.isPercussion = true;
            chOverride.drumParameters.applyNrpn(DrumParameters.nrpnChorusSend, note, 0); // dry

            const chRef = new Channel(9);
            chRef.isPercussion = true;

            const vOverride = new Voice();
            vOverride.noteOn(9, note, 100, region, Sr, chOverride);
            const vRef = new Voice();
            vRef.noteOn(9, note, 100, region, Sr, chRef);

            const n = 256;
            const resultOverride = renderVoiceStereo(vOverride, n);
            const resultRef = renderVoiceStereo(vRef, n);

            const overrideChorusRms = rms(resultOverride.chorusL);
            const refChorusRms = rms(resultRef.chorusL);
            expect(overrideChorusRms).toBeLessThan(refChorusRms);
        });
    });

    // ========================================================================
    // Non-percussion channel — drum overrides should have no effect
    // ========================================================================

    describe('Non-percussion channel', () => {
        it('drum parameter overrides are ignored on melodic channels', () => {
            const region = makeRegion();
            const note = 60;

            // Melodic channel with drum parameters set (shouldn't happen, but verify safety)
            const chMelodic = new Channel(0);
            chMelodic.isPercussion = false;
            chMelodic.drumParameters.applyNrpn(DrumParameters.nrpnPitch, note, 80);
            chMelodic.drumParameters.applyNrpn(DrumParameters.nrpnLevel, note, 50);
            chMelodic.drumParameters.applyNrpn(DrumParameters.nrpnPan, note, 1);

            const chRef = new Channel(0);
            chRef.isPercussion = false;

            const vMelodic = new Voice();
            vMelodic.noteOn(0, note, 100, region, Sr, chMelodic);
            const vRef = new Voice();
            vRef.noteOn(0, note, 100, region, Sr, chRef);

            const outMelodic = renderVoice(vMelodic, Block);
            const outRef = renderVoice(vRef, Block);

            for (let i = 0; i < Block; i++) {
                expect(outMelodic[i]).toBe(outRef[i]);
            }
        });
    });
});
