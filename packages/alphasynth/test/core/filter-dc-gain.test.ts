import { BiQuadFilter } from '@coderline/alphasynth/core/synthesis/BiQuadFilter';
import { describe, expect, it } from 'vitest';

/** @internal */
class FilterDcHelpers {
    static readonly SampleRate: number = 44100;

    /** Steady-state output of a unit DC input, in dB. */
    static dcDb(cutoffCents: number, qCb: number): number {
        const f = new BiQuadFilter();
        f.setup(cutoffCents, qCb, FilterDcHelpers.SampleRate);
        const buf = new Float64Array(20000);
        buf.fill(1);
        f.processBlock(buf, buf.length);
        return 20 * Math.log10(buf[buf.length - 1]);
    }

    /** Peak magnitude of the frequency response over [fcHz/2, 2·fcHz] in dB, by steady-state sine probing. */
    static peakDb(cutoffCents: number, qCb: number, fcHz: number): number {
        let best = -1000;
        for (let k = 0; k <= 40; k++) {
            const hz = fcHz * Math.pow(2, -0.5 + k / 40);
            const f = new BiQuadFilter();
            f.setup(cutoffCents, qCb, FilterDcHelpers.SampleRate);
            const n: int32 = 40000;
            const buf = new Float64Array(n);
            for (let i = 0; i < n; i++) {
                buf[i] = Math.sin((2 * Math.PI * hz * i) / FilterDcHelpers.SampleRate);
            }
            f.processBlock(buf, n);
            let max = 0;
            for (let i = n - 4000; i < n; i++) {
                max = Math.max(max, Math.abs(buf[i]));
            }
            best = Math.max(best, 20 * Math.log10(max));
        }
        return best;
    }
}

describe('InitialFilterQ DC gain (SF2 §8.1.3 gen 9)', () => {
    // 6000 cents = 8.176 · 2^5 Hz = 261.63 Hz
    const Fc = 6000;
    const FcHz = 261.6255653;

    it('DC gain is -Q/2 dB for Q > 0 and unity at Q = 0', () => {
        // spec: Q = 100 cB = 10 dB -> DC 5 dB below unity
        expect(FilterDcHelpers.dcDb(Fc, 0)).toBeCloseTo(0, 6);
        expect(FilterDcHelpers.dcDb(Fc, 30)).toBeCloseTo(-1.5, 2);
        expect(FilterDcHelpers.dcDb(Fc, 100)).toBeCloseTo(-5.0, 2);
        expect(FilterDcHelpers.dcDb(Fc, 200)).toBeCloseTo(-10.0, 2);
        for (const cb of [30, 100, 200]) {
            expect(FilterDcHelpers.dcDb(Fc, cb)).toBeCloseTo(-(cb / 10) / 2, 2);
        }
    });

    it('resonance peak stays Q-dependent above DC (peak re DC unaffected by the DC scaling)', () => {
        // Unscaled peak of the FluidSynth-mapped biquad: q = 10^((cB/10 - 3.01)/20), peak ≈ 20·log10(q / sqrt(1 - 1/(4q²))).
        const peakReDc = (cb: number): number => {
            const q = Math.pow(10, (cb / 10 - 3.01) / 20);
            return 20 * Math.log10(q / Math.sqrt(1 - 1 / (4 * q * q)));
        };
        expect(peakReDc(100)).toBeCloseTo(7.2127, 3);
        expect(peakReDc(200)).toBeCloseTo(17.0118, 3);
        for (const cb of [100, 200]) {
            const measured = FilterDcHelpers.peakDb(Fc, cb, FcHz) - FilterDcHelpers.dcDb(Fc, cb);
            expect(measured).toBeCloseTo(peakReDc(cb), 1);
        }
    });

    it('open cutoff with Q > 0 is not bypassed and keeps the DC reduction', () => {
        const f = new BiQuadFilter();
        f.setup(13500, 100, FilterDcHelpers.SampleRate);
        expect(f.isBypassed).toBe(false);
        expect(FilterDcHelpers.dcDb(13500, 100)).toBeCloseTo(-5.0, 2);
        expect(FilterDcHelpers.dcDb(13500, 200)).toBeCloseTo(-10.0, 2);
    });

    it('open cutoff with Q = 0 stays bypassed', () => {
        const f = new BiQuadFilter();
        f.setup(13500, 0, FilterDcHelpers.SampleRate);
        expect(f.isBypassed).toBe(true);
    });
});
