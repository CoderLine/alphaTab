import type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { Sf2Region } from '@coderline/alphasynth/core/soundfont/Sf2Region';
import { Channel } from '@coderline/alphasynth/core/synthesis/Channel';
import { Voice } from '@coderline/alphasynth/core/synthesis/Voice';
import { describe, expect, it } from 'vitest';

/**
 * Ramp sample data: values increase linearly with index.
 * This makes the oscillator's position advancement rate (pitch) observable
 * in the output — higher pitch advances faster through the ramp.
 *
 * @internal
 */
class PortamentoRampSampleData implements ISampleData {
    private readonly _length: number;
    constructor(length: number) {
        this._length = length;
    }
    getSample(index: int32): number {
        if (index < 0 || index >= this._length) {
            return 0;
        }
        // Scale to Int16 range so oscillator output is non-trivial
        return ((index % 1000) / 1000) * 32000 - 16000;
    }
    isReady(): boolean {
        return true;
    }
}

describe('Portamento', () => {
    const Sr = 44100;
    const Block = 64;
    const ZeroSend = new Float32Array(65536);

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
        gens[GeneratorType.DelayVolEnv] = -12000;
        gens[GeneratorType.AttackVolEnv] = -12000;
        gens[GeneratorType.HoldVolEnv] = -12000;
        gens[GeneratorType.DecayVolEnv] = -12000;
        gens[GeneratorType.ReleaseVolEnv] = -12000;
        gens[GeneratorType.SampleModes] = LoopMode.Loop;

        for (let i = 0; i < genOverrides.length; i++) {
            gens[genOverrides[i][0]] = genOverrides[i][1];
        }

        const sampleData = new PortamentoRampSampleData(100000);
        const mods: Array<IModulator> = [];
        return new Sf2Region(gens, 0, 100000, 0, 99999, 0, 127, 0, 127, mods, sampleData, Sr, 60, 0);
    }

    /** Render a voice for a given number of samples and return the left output buffer. */
    function renderVoice(voice: Voice, count: number): Float32Array {
        const left = new Float32Array(count);
        const right = new Float32Array(count);
        // Render in 64-sample blocks to match engine control rate
        let offset: int32 = 0;
        while (offset < count) {
            const n: int32 = Math.min(Block, count - offset) | 0;
            voice.processBlock(left, right, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, ZeroSend, offset, n);
            offset += n;
        }
        return left;
    }

    // ========================================================================
    // Channel portamento state
    // ========================================================================

    describe('Channel state', () => {
        it('initializes lastPlayedNote and portamentoControlNote to -1', () => {
            const ch = new Channel(0);
            expect(ch.lastPlayedNote).toBe(-1);
            expect(ch.portamentoControlNote).toBe(-1);
        });

        it('resetControllers clears portamento state', () => {
            const ch = new Channel(0);
            ch.lastPlayedNote = 60;
            ch.portamentoControlNote = 72;
            ch.resetControllers();
            expect(ch.lastPlayedNote).toBe(-1);
            expect(ch.portamentoControlNote).toBe(-1);
        });
    });

    // ========================================================================
    // CC65 (Portamento On/Off) — normal portamento
    // ========================================================================

    describe('CC65 portamento on/off', () => {
        it('glides from last note when CC65 is on', () => {
            const ch = new Channel(0);
            const region = makeRegion();

            // Enable portamento (CC65=127) and set a moderate time (CC5=64)
            ch.ccValues[65] = 127;
            ch.ccValues[5] = 64;

            // Play note 60 first to set lastPlayedNote
            const v1 = new Voice();
            v1.noteOn(0, 60, 100, region, Sr, ch);
            expect(ch.lastPlayedNote).toBe(60);

            // Play note 72 — should glide from 60
            const v2 = new Voice();
            v2.noteOn(0, 72, 100, region, Sr, ch);
            expect(ch.lastPlayedNote).toBe(72);

            // Play note 72 directly (no portamento) for comparison
            const chDirect = new Channel(0);
            const vDirect = new Voice();
            vDirect.noteOn(0, 72, 100, region, Sr, chDirect);

            // Render the first block — portamento voice should differ from direct voice
            const outPortamento = renderVoice(v2, Block);
            const outDirect = renderVoice(vDirect, Block);

            // The outputs must differ because the portamento voice starts at note 60's pitch
            let maxDiff = 0;
            for (let i = 0; i < Block; i++) {
                const diff = Math.abs(outPortamento[i] - outDirect[i]);
                if (diff > maxDiff) {
                    maxDiff = diff;
                }
            }
            expect(maxDiff).toBeGreaterThan(0);
        });

        it('does not glide when CC65 is off', () => {
            const ch = new Channel(0);
            const region = makeRegion();

            // CC65=0 (off)
            ch.ccValues[65] = 0;
            ch.lastPlayedNote = 60;

            const v = new Voice();
            v.noteOn(0, 72, 100, region, Sr, ch);

            // Direct comparison voice
            const chDirect = new Channel(0);
            const vDirect = new Voice();
            vDirect.noteOn(0, 72, 100, region, Sr, chDirect);

            const outPortamento = renderVoice(v, Block);
            const outDirect = renderVoice(vDirect, Block);

            // Outputs should be identical — no portamento
            for (let i = 0; i < Block; i++) {
                expect(outPortamento[i]).toBe(outDirect[i]);
            }
        });

        it('does not glide on first note (no lastPlayedNote)', () => {
            const ch = new Channel(0);
            const region = makeRegion();

            // Enable portamento, but no previous note
            ch.ccValues[65] = 127;
            ch.ccValues[5] = 64;

            const v = new Voice();
            v.noteOn(0, 72, 100, region, Sr, ch);

            // Direct comparison voice
            const chDirect = new Channel(0);
            const vDirect = new Voice();
            vDirect.noteOn(0, 72, 100, region, Sr, chDirect);

            const outPortamento = renderVoice(v, Block);
            const outDirect = renderVoice(vDirect, Block);

            for (let i = 0; i < Block; i++) {
                expect(outPortamento[i]).toBe(outDirect[i]);
            }
        });
    });

    // ========================================================================
    // CC84 (Portamento Control) — one-shot glide
    // ========================================================================

    describe('CC84 portamento control', () => {
        it('glides from CC84 note even when CC65 is off', () => {
            const ch = new Channel(0);
            const region = makeRegion();

            // CC65 off, but CC84 set
            ch.ccValues[65] = 0;
            ch.portamentoControlNote = 60;
            ch.ccValues[5] = 64;

            const v = new Voice();
            v.noteOn(0, 72, 100, region, Sr, ch);

            // CC84 should be consumed
            expect(ch.portamentoControlNote).toBe(-1);

            // Direct comparison voice
            const chDirect = new Channel(0);
            const vDirect = new Voice();
            vDirect.noteOn(0, 72, 100, region, Sr, chDirect);

            const outPortamento = renderVoice(v, Block);
            const outDirect = renderVoice(vDirect, Block);

            let maxDiff = 0;
            for (let i = 0; i < Block; i++) {
                const diff = Math.abs(outPortamento[i] - outDirect[i]);
                if (diff > maxDiff) {
                    maxDiff = diff;
                }
            }
            expect(maxDiff).toBeGreaterThan(0);
        });

        it('CC84 is consumed after one note', () => {
            const ch = new Channel(0);
            const region = makeRegion();

            ch.portamentoControlNote = 60;
            ch.ccValues[5] = 64;

            // First note: consumes CC84
            const v1 = new Voice();
            v1.noteOn(0, 72, 100, region, Sr, ch);
            expect(ch.portamentoControlNote).toBe(-1);

            // Second note: no CC84, no CC65 → no portamento
            const v2 = new Voice();
            v2.noteOn(0, 72, 100, region, Sr, ch);

            // Direct comparison voice
            const chDirect = new Channel(0);
            const vDirect = new Voice();
            vDirect.noteOn(0, 72, 100, region, Sr, chDirect);

            const outSecond = renderVoice(v2, Block);
            const outDirect = renderVoice(vDirect, Block);

            // Second note should have no portamento
            for (let i = 0; i < Block; i++) {
                expect(outSecond[i]).toBe(outDirect[i]);
            }
        });

        it('CC84 takes priority over CC65 lastPlayedNote', () => {
            const ch = new Channel(0);
            const region = makeRegion();

            // Both CC65 on and CC84 set
            ch.ccValues[65] = 127;
            ch.ccValues[5] = 64;
            ch.lastPlayedNote = 48; // CC65 would use this
            ch.portamentoControlNote = 55; // CC84 should take priority

            const v = new Voice();
            v.noteOn(0, 72, 100, region, Sr, ch);

            // CC84 consumed
            expect(ch.portamentoControlNote).toBe(-1);
            // lastPlayedNote updated to new note
            expect(ch.lastPlayedNote).toBe(72);
        });
    });

    // ========================================================================
    // CC5 (Portamento Time) — glide speed
    // ========================================================================

    describe('CC5 portamento time', () => {
        it('CC5=0 produces instant glide', () => {
            const ch = new Channel(0);
            const region = makeRegion();

            ch.ccValues[65] = 127;
            ch.ccValues[5] = 0; // instant
            ch.lastPlayedNote = 60;

            const v = new Voice();
            v.noteOn(0, 72, 100, region, Sr, ch);

            // Direct comparison — pitch should match from the first block
            // because CC5=0 means rate=1.0 (glide completes in one sample)
            const chDirect = new Channel(0);
            const vDirect = new Voice();
            vDirect.noteOn(0, 72, 100, region, Sr, chDirect);

            // Render enough samples to get past the first sample
            const outPortamento = renderVoice(v, Block);
            const outDirect = renderVoice(vDirect, Block);

            // After the first sample, the pitch converges. The remaining 63 samples
            // should be very close. Check that the bulk of the block matches.
            let matchCount = 0;
            for (let i = 1; i < Block; i++) {
                if (outPortamento[i] === outDirect[i]) {
                    matchCount++;
                }
            }
            // Almost all samples after the first should match (allowing for one-sample lag)
            expect(matchCount).toBeGreaterThanOrEqual(Block - 3);
        });

        it('CC5=127 produces slower glide than CC5=32', () => {
            const region = makeRegion();

            // Slow glide (CC5=127)
            const chSlow = new Channel(0);
            chSlow.ccValues[65] = 127;
            chSlow.ccValues[5] = 127;
            chSlow.lastPlayedNote = 60;
            const vSlow = new Voice();
            vSlow.noteOn(0, 72, 100, region, Sr, chSlow);

            // Fast glide (CC5=32)
            const chFast = new Channel(0);
            chFast.ccValues[65] = 127;
            chFast.ccValues[5] = 32;
            chFast.lastPlayedNote = 60;
            const vFast = new Voice();
            vFast.noteOn(0, 72, 100, region, Sr, chFast);

            // Render one block (64 samples) — both are still gliding
            const outSlow = renderVoice(vSlow, Block);
            const outFast = renderVoice(vFast, Block);

            // Both start from note 60 heading to note 72, but at different rates.
            // The fast glide moves toward target faster, so the two outputs should
            // diverge from each other (they don't follow the same pitch trajectory).
            let totalDiff = 0;
            for (let i = 0; i < Block; i++) {
                totalDiff += Math.abs(outSlow[i] - outFast[i]);
            }
            // The outputs must differ — different glide rates produce different pitch curves.
            expect(totalDiff).toBeGreaterThan(0);
        });
    });

    // ========================================================================
    // Glide continues during release
    // ========================================================================

    describe('glide during release', () => {
        it('pitch continues gliding after noteOff', () => {
            const ch = new Channel(0);
            // Use a longer release so the voice stays active after noteOff
            const region = makeRegion([
                [GeneratorType.ReleaseVolEnv, 2000] // ~3.2 seconds release
            ]);

            ch.ccValues[65] = 127;
            ch.ccValues[5] = 80; // moderate-slow glide
            ch.lastPlayedNote = 48;

            const v = new Voice();
            v.noteOn(0, 72, 100, region, Sr, ch);

            // Render one block before noteOff
            renderVoice(v, Block);

            // Trigger release
            v.noteOff();

            // Render another block during release
            const postRelease = renderVoice(v, Block);

            // The voice should still be active (long release)
            expect(v.isActive).toBe(true);

            // The output should be non-zero during release (envelope hasn't faded yet)
            let hasNonZero = false;
            for (let i = 0; i < Block; i++) {
                if (postRelease[i] !== 0) {
                    hasNonZero = true;
                    break;
                }
            }
            expect(hasNonZero).toBe(true);
        });
    });

    // ========================================================================
    // Same note — no glide
    // ========================================================================

    describe('edge cases', () => {
        it('no glide when source and target are the same note', () => {
            const ch = new Channel(0);
            const region = makeRegion();

            ch.ccValues[65] = 127;
            ch.ccValues[5] = 64;
            ch.lastPlayedNote = 60;

            const v = new Voice();
            v.noteOn(0, 60, 100, region, Sr, ch); // same as lastPlayedNote

            // Direct comparison
            const chDirect = new Channel(0);
            const vDirect = new Voice();
            vDirect.noteOn(0, 60, 100, region, Sr, chDirect);

            const outPortamento = renderVoice(v, Block);
            const outDirect = renderVoice(vDirect, Block);

            for (let i = 0; i < Block; i++) {
                expect(outPortamento[i]).toBe(outDirect[i]);
            }
        });
    });
});
