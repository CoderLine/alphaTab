import { VorbisMdct } from '@coderline/alphasynth/core/audio/ogg/mdct/vorbis-mdct';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class VorbisMdctTestHelpers {
    static naiveImdct(X: Float64Array, N: number): Float64Array {
        const N2 = N >> 1;
        const out = new Float64Array(N);
        for (let i = 0; i < N; i++) {
            let acc = 0;
            for (let j = 0; j < N2; j++) {
                acc += X[j] * Math.cos((Math.PI / 2 / N) * (2 * i + 1 + N / 2) * (2 * j + 1));
            }
            out[i] = acc;
        }
        return out;
    }

    static maxError(a: Float32Array, b: Float64Array): number {
        let err = 0;
        for (let i = 0; i < b.length; i++) {
            err = Math.max(err, Math.abs(a[i] - b[i]));
        }
        return err;
    }
}

describe('VorbisMdctTests', () => {
    it('Test 1: Fast iMDCT matches naive N=256, max error < 5e-6', () => {
        const N = 256;
        const inp = new Float64Array(N / 2);
        for (let i = 0; i < N / 2; i++) {
            inp[i] = Math.sin(i * 0.1) * 0.5;
        }
        const ref = VorbisMdctTestHelpers.naiveImdct(inp, N);

        const mdct = new VorbisMdct(N);
        const f32in = new Float32Array(N / 2);
        const f32out = new Float32Array(N);
        for (let i = 0; i < N / 2; i++) {
            f32in[i] = inp[i];
        }
        mdct.imdct(f32in, f32out);

        expect(VorbisMdctTestHelpers.maxError(f32out, ref)).toBeLessThan(5e-6);
    });

    it('Test 2: Fast iMDCT matches naive N=2048, max error < 2e-5', () => {
        const N = 2048;
        const inp = new Float64Array(N / 2);
        for (let i = 0; i < N / 2; i++) {
            inp[i] = Math.cos(i * 0.07) * 0.3;
        }
        const ref = VorbisMdctTestHelpers.naiveImdct(inp, N);

        const mdct = new VorbisMdct(N);
        const f32in = new Float32Array(N / 2);
        const f32out = new Float32Array(N);
        for (let i = 0; i < N / 2; i++) {
            f32in[i] = inp[i];
        }
        mdct.imdct(f32in, f32out);

        expect(VorbisMdctTestHelpers.maxError(f32out, ref)).toBeLessThan(2e-5);
    });

    it('Test 3: Zero input → zero output', () => {
        const N = 256;
        const mdct = new VorbisMdct(N);
        const f32out = new Float32Array(N);
        mdct.imdct(new Float32Array(N / 2), f32out);
        let max = 0;
        for (let i = 0; i < N; i++) {
            max = Math.max(max, Math.abs(f32out[i]));
        }
        expect(max).toBe(0);
    });

    it('Test 4: Constructor accepts 256 and 2048, rejects non-powers-of-2', () => {
        expect(() => new VorbisMdct(256)).not.toThrow();
        expect(() => new VorbisMdct(2048)).not.toThrow();
        expect(() => new VorbisMdct(7)).toThrow();
    });

    it('Test 5: Float32Array input/output contract', () => {
        const N = 256;
        const mdct = new VorbisMdct(N);
        const inp = new Float32Array(N / 2);
        const out = new Float32Array(N);
        for (let i = 0; i < N / 2; i++) {
            inp[i] = 0.1;
        }
        expect(() => mdct.imdct(inp, out)).not.toThrow();
        expect(out).toBeInstanceOf(Float32Array);
    });

    it('Test 6: Performance — N=2048, 1000 iterations < 500ms', () => {
        const N = 2048;
        const mdct = new VorbisMdct(N);
        const inp = new Float32Array(N / 2);
        const out = new Float32Array(N);
        for (let i = 0; i < N / 2; i++) {
            inp[i] = Math.sin(i * 0.01);
        }
        const t0 = Date.now();
        for (let i = 0; i < 1000; i++) {
            mdct.imdct(inp, out);
        }
        expect(Date.now() - t0).toBeLessThan(500);
    });
});
