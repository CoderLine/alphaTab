import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { BankSelectBank } from 'test/test-helpers/BankSelectBank';
import { describe, expect, it } from 'vitest';

describe('Bank select modes', () => {
    /**
     * Sends the flat `[cc, value, …]` list on `channel`, plays key 69 and returns the bank whose
     * preset sounds (see `BankSelectBank`).
     */
    function selectedBank(mode: BankSelectMode, channel: number, ccs: Array<number>): number {
        const synth = new Synthesizer(44100);
        synth.loadSoundBank(BankSelectBank.build());
        synth.setBankSelectMode(mode);
        const bank = playedBank(synth, channel, ccs);
        synth.destroy();
        return bank;
    }

    function playedBank(synth: Synthesizer, channel: number, ccs: Array<number>): number {
        synth.setReverbType(-1);
        synth.setChorusType(-1);
        for (let i = 0; i < ccs.length; i += 2) {
            synth.controlChange(channel, ccs[i], ccs[i + 1]);
        }
        synth.noteOn(channel, BankSelectBank.key, 100);
        const frames = 138 * 64;
        const left = new Float32Array(frames);
        const block = new Float32Array(64 * 2);
        for (let pos = 0; pos < frames; pos += 64) {
            synth.synthesize(block);
            for (let i = 0; i < 64; i++) {
                left[pos + i] = block[i * 2];
            }
        }
        synth.noteOff(channel, BankSelectBank.key);
        return BankSelectBank.identifyTail(left, 44100, 4410);
    }

    it('identifies every preset of the test bank by pitch', () => {
        // 441 Hz × 2^(n/12) for n = 0, 3, 5, 7, 10, 12
        expect(BankSelectBank.identify(441)).toBe(0);
        expect(BankSelectBank.identify(524.4)).toBe(1);
        expect(BankSelectBank.identify(588.7)).toBe(7);
        expect(BankSelectBank.identify(660.8)).toBe(77);
        expect(BankSelectBank.identify(785.6)).toBe(128);
        expect(BankSelectBank.identify(882)).toBe(1000);
        expect(BankSelectBank.identify(1000)).toBe(-1);
    });

    it('GS selects the bank by CC0 and ignores CC32', () => {
        expect(selectedBank(BankSelectMode.Gs, 0, [])).toBe(0);
        expect(selectedBank(BankSelectMode.Gs, 0, [0, 1])).toBe(1);
        expect(selectedBank(BankSelectMode.Gs, 0, [0, 0, 32, 77])).toBe(0);
        expect(selectedBank(BankSelectMode.Gs, 0, [0, 7, 32, 104])).toBe(7);
        expect(selectedBank(BankSelectMode.Gs, 0, [32, 104, 0, 7])).toBe(7);
        expect(selectedBank(BankSelectMode.Gs, 0, [32, 77])).toBe(0);
    });

    it('MMA selects the bank CC0 × 128 + CC32', () => {
        expect(selectedBank(BankSelectMode.Mma, 0, [])).toBe(0);
        expect(selectedBank(BankSelectMode.Mma, 0, [0, 0, 32, 1])).toBe(1);
        expect(selectedBank(BankSelectMode.Mma, 0, [0, 0, 32, 77])).toBe(77);
        // 7 × 128 + 104 = 1000
        expect(selectedBank(BankSelectMode.Mma, 0, [0, 7, 32, 104])).toBe(1000);
        // a melodic channel reaches wBank 128 with CC0 = 1, CC32 = 0
        expect(selectedBank(BankSelectMode.Mma, 0, [0, 1, 32, 0])).toBe(128);
    });

    it('MMA keeps both bytes independently: order does not matter, a missing byte is 0', () => {
        expect(selectedBank(BankSelectMode.Mma, 0, [32, 104, 0, 7])).toBe(1000);
        expect(selectedBank(BankSelectMode.Mma, 0, [32, 77])).toBe(77);
        // CC0 alone is the MSB: 1 × 128 + 0
        expect(selectedBank(BankSelectMode.Mma, 0, [0, 1])).toBe(128);
        // a later CC0 keeps the LSB: 0 × 128 + 77
        expect(selectedBank(BankSelectMode.Mma, 0, [0, 7, 32, 77, 0, 0])).toBe(77);
    });

    it('MMA falls back to bank 0 for banks the sound font does not contain', () => {
        // 3 × 128 + 5 = 389
        expect(selectedBank(BankSelectMode.Mma, 0, [0, 3, 32, 5])).toBe(0);
        // 127 × 128 + 127 = 16383, the largest 14-bit bank
        expect(selectedBank(BankSelectMode.Mma, 0, [0, 127, 32, 127])).toBe(0);
    });

    it('percussion channels select bank 128 in both modes', () => {
        expect(selectedBank(BankSelectMode.Gs, 9, [])).toBe(128);
        expect(selectedBank(BankSelectMode.Gs, 9, [0, 7, 32, 104])).toBe(128);
        expect(selectedBank(BankSelectMode.Mma, 9, [])).toBe(128);
        expect(selectedBank(BankSelectMode.Mma, 9, [0, 0, 32, 77])).toBe(128);
        expect(selectedBank(BankSelectMode.Mma, 9, [0, 7, 32, 104])).toBe(128);
    });

    it('the mode survives GM and GS resets', () => {
        const synth = new Synthesizer(44100);
        synth.loadSoundBank(BankSelectBank.build());
        synth.setBankSelectMode(BankSelectMode.Mma);
        synth.resetGm();
        expect(playedBank(synth, 0, [0, 0, 32, 77])).toBe(77);
        synth.resetGs();
        expect(playedBank(synth, 1, [0, 7, 32, 104])).toBe(1000);
        synth.destroy();
    });
});
