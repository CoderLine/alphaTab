import { BitUtils } from '@coderline/alphasynth/core/audio/ogg/mdct/bit-utils';
import { Fft } from '@coderline/alphasynth/core/audio/ogg/mdct/fft';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class FftTestHelpers {
    static applyBitReversal(re: Float64Array, im: Float64Array): void {
        const N = re.length;
        const br = BitUtils.createBitReversalTable(N);
        const reCopy = re.slice();
        const imCopy = im.slice();
        for (let i = 0; i < N; i++) {
            re[i] = reCopy[br[i]];
            im[i] = imCopy[br[i]];
        }
    }
}

describe('fftInPlace', () => {
    it('Test 1: Round-trip — forward then inverse = original (N=64, tol 1e-12)', () => {
        const N = 64;
        const re = new Float64Array(N);
        const im = new Float64Array(N);
        const origRe = new Float64Array(N);
        const origIm = new Float64Array(N);
        for (let i = 0; i < N; i++) {
            origRe[i] = Math.sin(i * 0.3) + Math.cos(i * 0.7);
            re[i] = origRe[i];
            origIm[i] = Math.cos(i * 0.5);
            im[i] = origIm[i];
        }

        FftTestHelpers.applyBitReversal(re, im);
        Fft.fftInPlace(re, im, false);
        FftTestHelpers.applyBitReversal(re, im);
        Fft.fftInPlace(re, im, true);

        let maxErr = 0;
        for (let i = 0; i < N; i++) {
            maxErr = Math.max(maxErr, Math.abs(re[i] - origRe[i]), Math.abs(im[i] - origIm[i]));
        }
        expect(maxErr).toBeLessThan(1e-12);
    });

    it('Test 2: Known signal — N=8 impulse at index 0 → all ones (real)', () => {
        // DFT of [1,0,0,...,0] = [1,1,1,...,1]
        const N = 8;
        const re = new Float64Array(N);
        const im = new Float64Array(N);
        re[0] = 1;
        // bit-reversal of [0]=0, so no change needed for impulse at 0
        FftTestHelpers.applyBitReversal(re, im);
        Fft.fftInPlace(re, im, false);
        for (let i = 0; i < N; i++) {
            expect(Math.abs(re[i] - 1.0)).toBeLessThan(1e-14);
            expect(Math.abs(im[i])).toBeLessThan(1e-14);
        }
    });
});
