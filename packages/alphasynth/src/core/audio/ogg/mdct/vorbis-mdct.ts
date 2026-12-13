/**
 * Inverse MDCT for Ogg Vorbis: the split-radix factorisation of stb_vorbis (Sean Barrett, public
 * domain), also used by NVorbis.
 *
 * The transform works on a buffer of N/2 floats: one pass for the pre-twiddle with the first
 * butterfly level, the remaining FFT levels in place (two levels per pass where possible), and one
 * pass for the bit-reverse permutation with the post-twiddles, which writes the output. Every
 * intermediate value is rounded to float32 at the same points as in the step-by-step formulation,
 * so the output is bit-identical to it on every platform.
 *
 * @internal
 */
export class VorbisMdct {
    private readonly _n: int32;
    private readonly _n2: int32;
    private readonly _n4: int32;
    private readonly _n8: int32;
    private readonly _ld: int32;
    private readonly _a: Float32Array;
    private readonly _b: Float32Array;
    private readonly _c: Float32Array;
    private readonly _bitrev: Int32Array;
    private readonly _u: Float32Array;

    constructor(n: number) {
        if (n < 64 || (n & (n - 1)) !== 0) {
            throw new Error(`VorbisMdct: n must be a power of 2 >= 64, got ${n}`);
        }
        this._n = n | 0;
        this._n2 = this._n >> 1;
        this._n4 = this._n2 >> 1;
        this._n8 = this._n4 >> 1;
        this._ld = (VorbisMdct._ilog(n) - 1) | 0;

        this._a = new Float32Array(this._n2);
        this._b = new Float32Array(this._n2);
        this._c = new Float32Array(this._n4);
        this._bitrev = new Int32Array(this._n8);
        this._u = new Float32Array(this._n2);

        let k: number, k2: number;

        k2 = 0;
        for (k = 0; k < this._n4; ++k, k2 += 2) {
            this._a[k2] = Math.cos((4 * k * Math.PI) / n);
            this._a[k2 + 1] = -Math.sin((4 * k * Math.PI) / n);
            this._b[k2] = Math.cos(((k2 + 1) * Math.PI) / n / 2) * 0.5;
            this._b[k2 + 1] = Math.sin(((k2 + 1) * Math.PI) / n / 2) * 0.5;
        }
        k2 = 0;
        for (k = 0; k < this._n8; ++k, k2 += 2) {
            this._c[k2] = Math.cos((2 * (k2 + 1) * Math.PI) / n);
            this._c[k2 + 1] = -Math.sin((2 * (k2 + 1) * Math.PI) / n);
        }

        for (let i = 0; i < this._n8; ++i) {
            this._bitrev[i] = VorbisMdct._bitReverse(i, this._ld - 3) << 2;
        }
    }

    /**
     * Computes the inverse MDCT: N/2 spectral coefficients → N time-domain samples.
     * @param input  The spectrum in its first N/2 elements; not modified.
     * @param output Receives the N time-domain samples in its first N elements; must not be `input`.
     */
    imdct(input: Float32Array, output: Float32Array): void {
        const u = this._u;
        this._preTwiddle(input, u);
        this._fftLevels(u);
        this._postTwiddle(u, output);
    }

    /**
     * Reflects and pre-twiddles the spectrum (stb_vorbis steps 0 and 1) and applies the first
     * butterfly level (step 2), from `x` into `u`. Each pass of the loop builds the eight
     * pre-twiddled values one butterfly group needs, so the pre-twiddled vector is never stored.
     */
    private _preTwiddle(x: Float32Array, u: Float32Array): void {
        const a = this._a;
        const n2: int32 = this._n2;
        const n4: int32 = this._n4;
        const n16: int32 = n4 >> 2;
        for (let i: int32 = 0; i < n16; i++) {
            const i4: int32 = i << 2;
            const i8: int32 = i << 3;
            // Pre-twiddled values hi0..hi3 at n4 + 4i and lo0..lo3 at 4i: the even inputs from the
            // top end of the spectrum feed the upper quarter, the odd inputs the lower quarter.
            let e: int32 = n2 - 4 - i8;
            let t: int32 = n4 - 2 - i4;
            const hi1 = Math.fround(x[e] * a[t] - x[e + 2] * a[t + 1]);
            const hi0 = Math.fround(x[e] * a[t + 1] + x[e + 2] * a[t]);
            e -= 4;
            t -= 2;
            const hi3 = Math.fround(x[e] * a[t] - x[e + 2] * a[t + 1]);
            const hi2 = Math.fround(x[e] * a[t + 1] + x[e + 2] * a[t]);
            e = 1 + i8;
            t = n2 - 2 - i4;
            const lo1 = Math.fround(-x[e + 2] * a[t] - -x[e] * a[t + 1]);
            const lo0 = Math.fround(-x[e + 2] * a[t + 1] + -x[e] * a[t]);
            e += 4;
            t -= 2;
            const lo3 = Math.fround(-x[e + 2] * a[t] - -x[e] * a[t + 1]);
            const lo2 = Math.fround(-x[e + 2] * a[t + 1] + -x[e] * a[t]);

            const aa: int32 = n2 - 8 - i8;
            const d0: int32 = n4 + i4;
            let v4121 = hi1 - lo1;
            let v4020 = hi0 - lo0;
            u[d0 + 1] = hi1 + lo1;
            u[d0] = hi0 + lo0;
            u[i4 + 1] = v4121 * a[aa + 4] - v4020 * a[aa + 5];
            u[i4] = v4020 * a[aa + 4] + v4121 * a[aa + 5];
            v4121 = hi3 - lo3;
            v4020 = hi2 - lo2;
            u[d0 + 3] = hi3 + lo3;
            u[d0 + 2] = hi2 + lo2;
            u[i4 + 3] = v4121 * a[aa] - v4020 * a[aa + 1];
            u[i4 + 2] = v4020 * a[aa] + v4121 * a[aa + 1];
        }
    }

    /**
     * The butterfly levels after the first one (stb_vorbis step 3), in place on `u`.
     *
     * Level λ = 1, 2, … splits the vector into blocks of N/2 >> λ floats and pairs each complex
     * value of a block's upper half with the one half a block below, rotated by the twiddle with
     * stride 4 · 2^λ. Two consecutive levels run as one radix-4 pass; the last three levels, whose
     * twiddles are trivial, run in {@link _step3InnerSLoopLd654}.
     */
    private _fftLevels(u: Float32Array): void {
        const ld: int32 = this._ld;
        // stb_vorbis runs the generic levels 1 and 2 for every size and 3 … ld - 6 for N ≥ 512;
        // a level with blocks below 16 floats has no butterflies there.
        const levels: int32 = ld - 6 > 2 ? ld - 6 : 2;
        let blockSize: int32 = this._n4;
        let stride: int32 = 8;
        let level: int32 = 1;
        while (level <= levels && blockSize >= 16) {
            if (level < levels && blockSize >= 32) {
                this._radix4Levels(u, blockSize, stride);
                blockSize = blockSize >> 2;
                stride = stride << 2;
                level += 2;
            } else {
                this._radix2Level(u, blockSize, stride);
                blockSize = blockSize >> 1;
                stride = stride << 1;
                level++;
            }
        }

        this._step3InnerSLoopLd654(this._n >> 5, u, this._n2 - 1, this._n);
    }

    /** One generic butterfly level with blocks of `blockSize` floats and twiddle stride `stride`. */
    private _radix2Level(u: Float32Array, blockSize: int32, stride: int32): void {
        const a = this._a;
        const half: int32 = blockSize >> 1;
        const count: int32 = blockSize >> 2;
        for (let top: int32 = this._n2 - 1; top > 0; top -= blockSize) {
            for (let t: int32 = 0; t < count; t++) {
                const e0: int32 = top - (t << 1);
                const e2: int32 = e0 - half;
                const ai: int32 = t * stride;
                const k00 = u[e0] - u[e2];
                const k11 = u[e0 - 1] - u[e2 - 1];
                u[e0] = u[e0] + u[e2];
                u[e0 - 1] = u[e0 - 1] + u[e2 - 1];
                u[e2] = k00 * a[ai] - k11 * a[ai + 1];
                u[e2 - 1] = k11 * a[ai] + k00 * a[ai + 1];
            }
        }
    }

    /**
     * Two generic butterfly levels as one radix-4 pass: the level with blocks of `blockSize` floats
     * and twiddle stride `stride`, then the one with half the blocks and twiddle stride `2 · stride`.
     * Each pass of the inner loop takes the four complex values a quarter block apart through both
     * levels; the values between the levels are rounded to float32 as the stored ones would be.
     */
    private _radix4Levels(u: Float32Array, blockSize: int32, stride: int32): void {
        const a = this._a;
        const quarter: int32 = blockSize >> 2;
        const half: int32 = blockSize >> 1;
        const count: int32 = blockSize >> 3;
        const stride2: int32 = stride << 1;
        const upper: int32 = count * stride;
        for (let top: int32 = this._n2 - 1; top > 0; top -= blockSize) {
            for (let t: int32 = 0; t < count; t++) {
                const q0: int32 = top - (t << 1);
                const q1: int32 = q0 - quarter;
                const q2: int32 = q0 - half;
                const q3: int32 = q2 - quarter;

                // First level: (q0, q2) with twiddle t, (q1, q3) with twiddle t + count.
                let ai: int32 = t * stride;
                let x0 = u[q0];
                let x1 = u[q0 - 1];
                let y0 = u[q2];
                let y1 = u[q2 - 1];
                let k00 = x0 - y0;
                let k11 = x1 - y1;
                const r0 = Math.fround(x0 + y0);
                const r1 = Math.fround(x1 + y1);
                const r4 = Math.fround(k00 * a[ai] - k11 * a[ai + 1]);
                const r5 = Math.fround(k11 * a[ai] + k00 * a[ai + 1]);
                ai += upper;
                x0 = u[q1];
                x1 = u[q1 - 1];
                y0 = u[q3];
                y1 = u[q3 - 1];
                k00 = x0 - y0;
                k11 = x1 - y1;
                const r2 = Math.fround(x0 + y0);
                const r3 = Math.fround(x1 + y1);
                const r6 = Math.fround(k00 * a[ai] - k11 * a[ai + 1]);
                const r7 = Math.fround(k11 * a[ai] + k00 * a[ai + 1]);

                // Second level: (q0, q1) and (q2, q3), both with twiddle t.
                ai = t * stride2;
                const w0 = a[ai];
                const w1 = a[ai + 1];
                k00 = r0 - r2;
                k11 = r1 - r3;
                u[q0] = r0 + r2;
                u[q0 - 1] = r1 + r3;
                u[q1] = k00 * w0 - k11 * w1;
                u[q1 - 1] = k11 * w0 + k00 * w1;
                k00 = r4 - r6;
                k11 = r5 - r7;
                u[q2] = r4 + r6;
                u[q2 - 1] = r5 + r7;
                u[q3] = k00 * w0 - k11 * w1;
                u[q3 - 1] = k11 * w0 + k00 * w1;
            }
        }
    }

    /**
     * Bit-reverse permutation and post-twiddles (stb_vorbis steps 4 to 8) from `u` into `out`.
     *
     * The C twiddles (step 7) pair the vector element at 4k with the one at N/2 - 4 - 4k; the B
     * twiddles (step 8) then consume blocks of 8. Each pass of the loop handles k = 2m and 2m + 1,
     * which yield exactly the blocks at 8m and at N/2 - 8 - 8m, so the permuted and C-twiddled
     * vector is never stored.
     */
    private _postTwiddle(u: Float32Array, out: Float32Array): void {
        const c = this._c;
        const bitrev = this._bitrev;
        const n2: int32 = this._n2;
        const n16: int32 = n2 >> 3;
        const n32: int32 = n16 >> 1;
        for (let m: int32 = 0; m < n32; m++) {
            // Step 7 for k = 2m: the permuted elements at 4k and at n2 - 4 - 4k.
            let k: int32 = m << 1;
            let br: int32 = bitrev[(n16 - 1 - k) << 1];
            let br1: int32 = bitrev[((n16 - 1 - k) << 1) + 1];
            let vd0 = u[br1 + 3];
            let vd1 = u[br1 + 2];
            let vd2 = u[br + 3];
            let vd3 = u[br + 2];
            br = bitrev[k << 1];
            br1 = bitrev[(k << 1) + 1];
            let ve0 = u[br1 + 1];
            let ve1 = u[br1];
            let ve2 = u[br + 1];
            let ve3 = u[br];
            let ci: int32 = k << 2;
            let a02 = vd0 - ve2;
            let a11 = vd1 + ve3;
            let b0 = c[ci + 1] * a02 + c[ci] * a11;
            let b1 = c[ci + 1] * a11 - c[ci] * a02;
            let b2 = vd0 + ve2;
            let b3 = vd1 - ve3;
            const lo0 = Math.fround(b2 + b0);
            const lo1 = Math.fround(b3 + b1);
            const hi6 = Math.fround(b2 - b0);
            const hi7 = Math.fround(b1 - b3);
            a02 = vd2 - ve0;
            a11 = vd3 + ve1;
            b0 = c[ci + 3] * a02 + c[ci + 2] * a11;
            b1 = c[ci + 3] * a11 - c[ci + 2] * a02;
            b2 = vd2 + ve0;
            b3 = vd3 - ve1;
            const lo2 = Math.fround(b2 + b0);
            const lo3 = Math.fround(b3 + b1);
            const hi4 = Math.fround(b2 - b0);
            const hi5 = Math.fround(b1 - b3);

            // Step 7 for k = 2m + 1.
            k++;
            br = bitrev[(n16 - 1 - k) << 1];
            br1 = bitrev[((n16 - 1 - k) << 1) + 1];
            vd0 = u[br1 + 3];
            vd1 = u[br1 + 2];
            vd2 = u[br + 3];
            vd3 = u[br + 2];
            br = bitrev[k << 1];
            br1 = bitrev[(k << 1) + 1];
            ve0 = u[br1 + 1];
            ve1 = u[br1];
            ve2 = u[br + 1];
            ve3 = u[br];
            ci = k << 2;
            a02 = vd0 - ve2;
            a11 = vd1 + ve3;
            b0 = c[ci + 1] * a02 + c[ci] * a11;
            b1 = c[ci + 1] * a11 - c[ci] * a02;
            b2 = vd0 + ve2;
            b3 = vd1 - ve3;
            const lo4 = Math.fround(b2 + b0);
            const lo5 = Math.fround(b3 + b1);
            const hi2 = Math.fround(b2 - b0);
            const hi3 = Math.fround(b1 - b3);
            a02 = vd2 - ve0;
            a11 = vd3 + ve1;
            b0 = c[ci + 3] * a02 + c[ci + 2] * a11;
            b1 = c[ci + 3] * a11 - c[ci + 2] * a02;
            b2 = vd2 + ve0;
            b3 = vd3 - ve1;
            const lo6 = Math.fround(b2 + b0);
            const lo7 = Math.fround(b3 + b1);
            const hi0 = Math.fround(b2 - b0);
            const hi1 = Math.fround(b1 - b3);

            this._postTwiddleBlock(out, m, hi0, hi1, hi2, hi3, hi4, hi5, hi6, hi7);
            this._postTwiddleBlock(out, n16 - 1 - m, lo0, lo1, lo2, lo3, lo4, lo5, lo6, lo7);
        }
    }

    /**
     * Step 8 of stb_vorbis for block `j`: the B twiddles of the eight vector elements at
     * N/2 - 8 - 8j, written to their four mirrored output positions each.
     */
    private _postTwiddleBlock(
        out: Float32Array,
        j: int32,
        v0: number,
        v1: number,
        v2: number,
        v3: number,
        v4: number,
        v5: number,
        v6: number,
        v7: number
    ): void {
        const b = this._b;
        const n: int32 = this._n;
        const n2: int32 = this._n2;
        const bi: int32 = n2 - 8 - (j << 3);
        const d0: int32 = j << 2;
        const d1: int32 = n2 - 4 - d0;
        const d2: int32 = n2 + d0;
        const d3: int32 = n - 4 - d0;

        let p3 = v6 * b[bi + 7] - v7 * b[bi + 6];
        let p2 = -v6 * b[bi + 6] - v7 * b[bi + 7];
        out[d0] = p3;
        out[d1 + 3] = -p3;
        out[d2] = p2;
        out[d3 + 3] = p2;

        let p1 = v4 * b[bi + 5] - v5 * b[bi + 4];
        let p0 = -v4 * b[bi + 4] - v5 * b[bi + 5];
        out[d0 + 1] = p1;
        out[d1 + 2] = -p1;
        out[d2 + 1] = p0;
        out[d3 + 2] = p0;

        p3 = v2 * b[bi + 3] - v3 * b[bi + 2];
        p2 = -v2 * b[bi + 2] - v3 * b[bi + 3];
        out[d0 + 2] = p3;
        out[d1 + 1] = -p3;
        out[d2 + 2] = p2;
        out[d3 + 1] = p2;

        p1 = v0 * b[bi + 1] - v1 * b[bi];
        p0 = -v0 * b[bi] - v1 * b[bi + 1];
        out[d0 + 3] = p1;
        out[d1] = -p1;
        out[d2 + 3] = p0;
        out[d3] = p0;
    }

    private _step3InnerSLoopLd654(n: int32, e: Float32Array, iOff: int32, baseN: int32): void {
        const aOff: int32 = baseN >> 3;
        const A2 = this._a[aOff];
        let z: int32 = iOff;
        const base: int32 = z - 16 * n;

        while (z > base) {
            let k00: number, k11: number;

            k00 = e[z] - e[z - 8];
            k11 = e[z - 1] - e[z - 9];
            e[z] += e[z - 8];
            e[z - 1] += e[z - 9];
            e[z - 8] = k00;
            e[z - 9] = k11;

            k00 = e[z - 2] - e[z - 10];
            k11 = e[z - 3] - e[z - 11];
            e[z - 2] += e[z - 10];
            e[z - 3] += e[z - 11];
            e[z - 10] = (k00 + k11) * A2;
            e[z - 11] = (k11 - k00) * A2;

            k00 = e[z - 12] - e[z - 4];
            k11 = e[z - 5] - e[z - 13];
            e[z - 4] += e[z - 12];
            e[z - 5] += e[z - 13];
            e[z - 12] = k11;
            e[z - 13] = k00;

            k00 = e[z - 14] - e[z - 6];
            k11 = e[z - 7] - e[z - 15];
            e[z - 6] += e[z - 14];
            e[z - 7] += e[z - 15];
            e[z - 14] = (k00 + k11) * A2;
            e[z - 15] = (k00 - k11) * A2;

            this._iter54(e, z);
            this._iter54(e, z - 8);

            z -= 16;
        }
    }

    private _iter54(e: Float32Array, z: number): void {
        const k00 = e[z] - e[z - 4];
        const y0 = e[z] + e[z - 4];
        const y2 = e[z - 2] + e[z - 6];
        const k22 = e[z - 2] - e[z - 6];

        e[z] = y0 + y2;
        e[z - 2] = y0 - y2;

        const k33 = e[z - 3] - e[z - 7];

        e[z - 4] = k00 + k33;
        e[z - 6] = k00 - k33;

        const k11 = e[z - 1] - e[z - 5];
        const y1 = e[z - 1] + e[z - 5];
        const y3 = e[z - 3] + e[z - 7];

        e[z - 1] = y1 + y3;
        e[z - 3] = y1 - y3;
        e[z - 5] = k11 - k22;
        e[z - 7] = k11 + k22;
    }

    /** stb_vorbis ilog: log2 variant where ilog(1)=1, ilog(2)=2, ilog(4)=3. */
    private static _ilog(n: number): number {
        const t = [0, 1, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4];
        if (n < 0) {
            return 0;
        }
        if (n < 1 << 14) {
            if (n < 1 << 4) {
                return 0 + t[n];
            }
            if (n < 1 << 9) {
                return 5 + t[n >> 5];
            }
            return 10 + t[n >> 10];
        }
        if (n < 1 << 24) {
            if (n < 1 << 19) {
                return 15 + t[n >> 15];
            }
            return 20 + t[n >> 20];
        }
        if (n < 1 << 29) {
            return 25 + t[n >> 25];
        }
        return 30 + t[n >> 30];
    }

    /** Reverse the bottom `bits` bits of n. */
    private static _bitReverse(n: number, bits: number): number {
        n = ((n & 0xaaaaaaaa) >>> 1) | ((n & 0x55555555) << 1);
        n = ((n & 0xcccccccc) >>> 2) | ((n & 0x33333333) << 2);
        n = ((n & 0xf0f0f0f0) >>> 4) | ((n & 0x0f0f0f0f) << 4);
        n = ((n & 0xff00ff00) >>> 8) | ((n & 0x00ff00ff) << 8);
        n = (n >>> 16) | (n << 16);
        return (n >>> (32 - bits)) >>> 0;
    }
}
