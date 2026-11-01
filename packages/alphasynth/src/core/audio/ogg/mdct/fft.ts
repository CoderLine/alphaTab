/**
 * Radix-2 FFT used by the Vorbis iMDCT.
 *
 * @internal
 */
export class Fft {
    /**
     * In-place radix-2 Cooley-Tukey DIT FFT.
     * Input MUST already be in bit-reversed order.
     * re and im must be the same length (power of 2).
     * @param inverse If true, computes inverse FFT (includes 1/N normalization).
     */
    static fftInPlace(re: Float64Array, im: Float64Array, inverse: boolean): void {
        const N = re.length;
        const stages = Math.log2(N) | 0;

        for (let s = 0; s < stages; s++) {
            const half = 1 << s;
            const step = half << 1;
            const angleBase = ((inverse ? 1 : -1) * (2 * Math.PI)) / step;

            for (let g = 0; g < N; g += step) {
                for (let b = 0; b < half; b++) {
                    const angle = angleBase * b;
                    const wr = Math.cos(angle);
                    const wi = Math.sin(angle);
                    const i1 = g + b;
                    const i2 = i1 + half;

                    const tr = re[i2] * wr - im[i2] * wi;
                    const ti = re[i2] * wi + im[i2] * wr;

                    re[i2] = re[i1] - tr;
                    im[i2] = im[i1] - ti;
                    re[i1] += tr;
                    im[i1] += ti;
                }
            }
        }

        if (inverse) {
            for (let i = 0; i < N; i++) {
                re[i] /= N;
                im[i] /= N;
            }
        }
    }
}
