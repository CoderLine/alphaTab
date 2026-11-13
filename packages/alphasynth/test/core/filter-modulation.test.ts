import { BiQuadFilter } from '@coderline/alphasynth/core/synthesis/BiQuadFilter';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { AuditRender } from 'test/test-helpers/AuditRender';
import { describe, expect, it } from 'vitest';

/**
 * Drives the filter with a cutoff that jumps every 128-sample block, as a CC74 (brightness) storm does:
 * the cutoffs span 13500 ± 6400 cents in steps of 100 cents, drawn from a fixed-seed LCG.
 * @internal
 */
class FilterModulationHelpers {
    static readonly SampleRate: number = 48000;
    static readonly Block: int32 = 128;

    /** Next LCG state (Numerical Recipes constants). */
    static next(state: number): number {
        return (Math.imul(state, 1664525) + 1013904223) >>> 0;
    }

    /** Uniform 0..127 from an LCG state. */
    static value(state: number): number {
        return Math.floor((state / 4294967296) * 128);
    }

    /**
     * Largest absolute output for a unit sine of `hz` while the cutoff jumps every block at resonance `qCb`.
     * Non-finite output returns `Infinity`.
     */
    static stormPeak(qCb: number, hz: number, blocks: int32): number {
        const sr = FilterModulationHelpers.SampleRate;
        const n: int32 = FilterModulationHelpers.Block;
        const f = new BiQuadFilter();
        f.setup(13500, qCb, sr);
        const buf = new Float64Array(n);
        let state = 7;
        let t = 0;
        let peak = 0;
        for (let b = 0; b < blocks; b++) {
            state = FilterModulationHelpers.next(state);
            f.updateCoefficients(13500 + (FilterModulationHelpers.value(state) - 64) * 100, qCb, sr);
            for (let i = 0; i < n; i++) {
                buf[i] = Math.sin((2 * Math.PI * hz * t) / sr);
                t++;
            }
            f.processBlock(buf, n);
            for (let i = 0; i < n; i++) {
                const a = Math.abs(buf[i]);
                if (!(a <= peak)) {
                    peak = Number.isFinite(a) ? a : Number.POSITIVE_INFINITY;
                }
            }
        }
        return peak;
    }

    /**
     * Renders one held note (key 69, velocity 127) of a 440 Hz sine for 2 s with CC71 = `cc71`; with `storm`
     * CC74 jumps every 64-frame block, otherwise it stays at 64. Returns the peak of the left channel.
     */
    static voicePeak(cc71: number, storm: boolean): number {
        const sr = FilterModulationHelpers.SampleRate;
        const bank = AuditRender.buildBank({
            data: AuditRender.sine(4400, 100),
            sampleRate: 44000,
            rootKey: 69,
            loopStart: 200,
            loopEnd: 4200
        });
        const synth = new Synthesizer(sr);
        synth.loadSoundBank(bank);
        synth.controlChange(0, 71, cc71);
        synth.noteOn(0, 69, 127);
        const out = new Float32Array(AuditRender.BlockFrames * 2);
        let state = 11;
        let peak = 0;
        const blocks: int32 = Math.round((2 * sr) / AuditRender.BlockFrames) as int32;
        for (let b = 0; b < blocks; b++) {
            if (storm) {
                state = FilterModulationHelpers.next(state);
                synth.controlChange(0, 74, FilterModulationHelpers.value(state));
            }
            synth.synthesize(out);
            for (let i = 0; i < out.length; i += 2) {
                const a = Math.abs(out[i]);
                if (!(a <= peak)) {
                    peak = Number.isFinite(a) ? a : Number.POSITIVE_INFINITY;
                }
            }
        }
        synth.destroy();
        return peak;
    }
}

describe('FilterModulationTests', () => {
    // SF2 §8.1.3 gen 9: the resonant peak is Q dB above the DC gain and the DC gain is Q/2 dB below unity, so
    // no steady-state input gains more than 10^(Q_cB / 400). Every coefficient set of the storm is stable on
    // its own; the bound fails only when the filter structure pumps energy into its states on coefficient jumps.
    it('cutoff jumps every block stay within the SF2 resonance peak gain at 30, 60 and 96 dB', () => {
        for (const qCb of [300, 600, 960]) {
            const bound = Math.pow(10, qCb / 400);
            for (const hz of [262, 1000]) {
                const peak = FilterModulationHelpers.stormPeak(qCb, hz, 3000);
                expect(peak).toBeLessThan(bound);
            }
        }
    });

    it('a CC74 storm at CC71 = 127 keeps the voice within the 96 dB resonance peak gain', () => {
        const open = FilterModulationHelpers.voicePeak(64, false);
        expect(open).toBeGreaterThan(0.01);
        const storm = FilterModulationHelpers.voicePeak(127, true);
        // CC71 = 127 resolves to the 960 cB maximum (+48 dB peak over unity, 251.19).
        expect(storm).toBeLessThan(open * 251.19);
    });

    it('after a cutoff storm the filter settles to the spec gain at its cutoff (Q = 500 cB, 4 kHz)', () => {
        const sr = FilterModulationHelpers.SampleRate;
        const n: int32 = FilterModulationHelpers.Block;
        const qCb = 500;
        const cutoffCents = Math.round(1200 * Math.log2(4000 / 8.176));
        const f = new BiQuadFilter();
        f.setup(13500, qCb, sr);
        const buf = new Float64Array(n);
        let state = 3;
        let t = 0;
        for (let b = 0; b < 400; b++) {
            state = FilterModulationHelpers.next(state);
            f.updateCoefficients(13500 + (FilterModulationHelpers.value(state) - 64) * 100, qCb, sr);
            for (let i = 0; i < n; i++) {
                buf[i] = Math.sin(0.37 * t);
                t++;
            }
            f.processBlock(buf, n);
        }
        f.updateCoefficients(cutoffCents, qCb, sr);
        const fc = 8.176 * Math.pow(2, cutoffCents / 1200);
        const settle: int32 = 40000;
        const measure: int32 = 24000;
        let sumSq = 0;
        for (let i = 0; i < settle + measure; i++) {
            const y = f.processSample(Math.sin((2 * Math.PI * fc * i) / sr));
            if (i >= settle) {
                sumSq += y * y;
            }
        }
        const gain = Math.sqrt((2 * sumSq) / measure);
        // |H| at the cutoff of the bilinear low-pass is its linear Q, 10^((50 dB − 3.01 dB) / 20), times the
        // gen 9 DC reduction 10^(−50 dB / 40).
        const expected = Math.pow(10, (50 - 3.01) / 20) * Math.pow(10, -50 / 40);
        expect(expected).toBeCloseTo(12.5748, 3);
        expect(gain).toBeCloseTo(12.5748, 3);
    });
});
