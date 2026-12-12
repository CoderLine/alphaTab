/**
 * Inverse MDCT for Ogg Vorbis, ported from NVorbis (C# port of stb_vorbis).
 * Algorithm credit: Sean Barrett (stb_vorbis, public domain).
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
    private readonly _bitrev: Uint32Array;
    private readonly _buf2: Float32Array;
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
        this._bitrev = new Uint32Array(this._n8);
        this._buf2 = new Float32Array(this._n2);
        this._u = new Float32Array(n);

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
            this._bitrev[i] = (VorbisMdct._bitReverse(i, this._ld - 3) << 2) >>> 0;
        }
    }

    /**
     * Computes the inverse MDCT: N/2 spectral coefficients → N time-domain samples.
     * @param input  Float32Array of length N/2.
     * @param output Float32Array of length N (pre-allocated by caller).
     */
    imdct(input: Float32Array, output: Float32Array): void {
        this._u.set(input.subarray(0, this._n2));
        this._calcReverse(this._u, this._buf2);
        output.set(this._u);
    }

    private _calcReverse(buffer: Float32Array, buf2: Float32Array): void {
        const _n: int32 = this._n;
        const _n2: int32 = this._n2;
        const _n4: int32 = this._n4;
        const _n8: int32 = this._n8;
        const _ld: int32 = this._ld;
        const _a = this._a;
        const _b = this._b;
        const _c = this._c;
        const _bitrev = this._bitrev;

        // Step 0+1: copy/reflect spectral data + pre-twiddle into buf2
        {
            let d: int32 = _n2 - 2;
            let Aa: int32 = 0;
            let e: int32 = 0;
            const eStop: int32 = _n2;
            while (e !== eStop) {
                buf2[d + 1] = buffer[e] * _a[Aa] - buffer[e + 2] * _a[Aa + 1];
                buf2[d] = buffer[e] * _a[Aa + 1] + buffer[e + 2] * _a[Aa];
                d -= 2;
                Aa += 2;
                e += 4;
            }

            e = _n2 - 3;
            while (d >= 0) {
                buf2[d + 1] = -buffer[e + 2] * _a[Aa] - -buffer[e] * _a[Aa + 1];
                buf2[d] = -buffer[e + 2] * _a[Aa + 1] + -buffer[e] * _a[Aa];
                d -= 2;
                Aa += 2;
                e -= 4;
            }
        }

        const u: Float32Array = buffer;
        const v: Float32Array = buf2;

        // Step 2
        {
            let Aa: int32 = _n2 - 8;
            let e0: int32 = _n4;
            let e1: int32 = 0;
            let d0: int32 = _n4;
            let d1: int32 = 0;

            while (Aa >= 0) {
                let v4121: number, v4020: number;

                v4121 = v[e0 + 1] - v[e1 + 1];
                v4020 = v[e0] - v[e1];
                u[d0 + 1] = v[e0 + 1] + v[e1 + 1];
                u[d0] = v[e0] + v[e1];
                u[d1 + 1] = v4121 * _a[Aa + 4] - v4020 * _a[Aa + 5];
                u[d1] = v4020 * _a[Aa + 4] + v4121 * _a[Aa + 5];

                v4121 = v[e0 + 3] - v[e1 + 3];
                v4020 = v[e0 + 2] - v[e1 + 2];
                u[d0 + 3] = v[e0 + 3] + v[e1 + 3];
                u[d0 + 2] = v[e0 + 2] + v[e1 + 2];
                u[d1 + 3] = v4121 * _a[Aa] - v4020 * _a[Aa + 1];
                u[d1 + 2] = v4020 * _a[Aa] + v4121 * _a[Aa + 1];

                Aa -= 8;
                d0 += 4;
                d1 += 4;
                e0 += 4;
                e1 += 4;
            }
        }

        // Step 3
        this._step3Iter0Loop(_n >> 4, u, _n2 - 1 - _n4 * 0, -_n8);
        this._step3Iter0Loop(_n >> 4, u, _n2 - 1 - _n4 * 1, -_n8);

        this._step3InnerRLoop(_n >> 5, u, _n2 - 1 - _n8 * 0, -(_n >> 4), 16);
        this._step3InnerRLoop(_n >> 5, u, _n2 - 1 - _n8 * 1, -(_n >> 4), 16);
        this._step3InnerRLoop(_n >> 5, u, _n2 - 1 - _n8 * 2, -(_n >> 4), 16);
        this._step3InnerRLoop(_n >> 5, u, _n2 - 1 - _n8 * 3, -(_n >> 4), 16);

        let l: int32 = 2;
        for (; l < (_ld - 3) >> 1; ++l) {
            const k0: int32 = _n >> (l + 2);
            const k02: int32 = k0 >> 1;
            const lim: int32 = 1 << (l + 1);
            for (let i = 0; i < lim; ++i) {
                this._step3InnerRLoop(_n >> (l + 4), u, _n2 - 1 - k0 * i, -k02, 1 << (l + 3));
            }
        }

        for (; l < _ld - 6; ++l) {
            const k0: int32 = _n >> (l + 2);
            const k1: int32 = 1 << (l + 3);
            const k02: int32 = k0 >> 1;
            const rlim: int32 = _n >> (l + 6);
            const lim: int32 = 1 << (l + 1);
            let iOff: int32 = _n2 - 1;
            let A0: int32 = 0;

            for (let r = rlim; r > 0; --r) {
                this._step3InnerSLoop(lim, u, iOff, -k02, A0, k1, k0);
                A0 += k1 * 4;
                iOff -= 8;
            }
        }

        this._step3InnerSLoopLd654(_n >> 5, u, _n2 - 1, _n);

        // Steps 4, 5, 6: bit-reverse + unshuffle
        {
            let bit = 0;
            let d0: int32 = _n4 - 4;
            let d1: int32 = _n2 - 4;
            while (d0 >= 0) {
                let k4: number;

                k4 = _bitrev[bit];
                v[d1 + 3] = u[k4];
                v[d1 + 2] = u[k4 + 1];
                v[d0 + 3] = u[k4 + 2];
                v[d0 + 2] = u[k4 + 3];

                k4 = _bitrev[bit + 1];
                v[d1 + 1] = u[k4];
                v[d1] = u[k4 + 1];
                v[d0 + 1] = u[k4 + 2];
                v[d0] = u[k4 + 3];

                d0 -= 4;
                d1 -= 4;
                bit += 2;
            }
        }

        // Step 7
        {
            let ci: int32 = 0;
            let d: int32 = 0;
            let e: int32 = _n2 - 4;

            while (d < e) {
                let a02: number, a11: number, b0: number, b1: number, b2: number, b3: number;

                a02 = v[d] - v[e + 2];
                a11 = v[d + 1] + v[e + 3];
                b0 = _c[ci + 1] * a02 + _c[ci] * a11;
                b1 = _c[ci + 1] * a11 - _c[ci] * a02;
                b2 = v[d] + v[e + 2];
                b3 = v[d + 1] - v[e + 3];
                v[d] = b2 + b0;
                v[d + 1] = b3 + b1;
                v[e + 2] = b2 - b0;
                v[e + 3] = b1 - b3;

                a02 = v[d + 2] - v[e];
                a11 = v[d + 3] + v[e + 1];
                b0 = _c[ci + 3] * a02 + _c[ci + 2] * a11;
                b1 = _c[ci + 3] * a11 - _c[ci + 2] * a02;
                b2 = v[d + 2] + v[e];
                b3 = v[d + 3] - v[e + 1];
                v[d + 2] = b2 + b0;
                v[d + 3] = b3 + b1;
                v[e] = b2 - b0;
                v[e + 1] = b1 - b3;

                ci += 4;
                d += 4;
                e -= 4;
            }
        }

        // Step 8: final output with B twiddles
        {
            let bi: int32 = _n2 - 8;
            let e: int32 = _n2 - 8;
            let d0: int32 = 0;
            let d1: int32 = _n2 - 4;
            let d2: int32 = _n2;
            let d3: int32 = _n - 4;

            while (e >= 0) {
                let p0: number, p1: number, p2: number, p3: number;

                p3 = buf2[e + 6] * _b[bi + 7] - buf2[e + 7] * _b[bi + 6];
                p2 = -buf2[e + 6] * _b[bi + 6] - buf2[e + 7] * _b[bi + 7];
                buffer[d0] = p3;
                buffer[d1 + 3] = -p3;
                buffer[d2] = p2;
                buffer[d3 + 3] = p2;

                p1 = buf2[e + 4] * _b[bi + 5] - buf2[e + 5] * _b[bi + 4];
                p0 = -buf2[e + 4] * _b[bi + 4] - buf2[e + 5] * _b[bi + 5];
                buffer[d0 + 1] = p1;
                buffer[d1 + 2] = -p1;
                buffer[d2 + 1] = p0;
                buffer[d3 + 2] = p0;

                p3 = buf2[e + 2] * _b[bi + 3] - buf2[e + 3] * _b[bi + 2];
                p2 = -buf2[e + 2] * _b[bi + 2] - buf2[e + 3] * _b[bi + 3];
                buffer[d0 + 2] = p3;
                buffer[d1 + 1] = -p3;
                buffer[d2 + 2] = p2;
                buffer[d3 + 1] = p2;

                p1 = buf2[e] * _b[bi + 1] - buf2[e + 1] * _b[bi];
                p0 = -buf2[e] * _b[bi] - buf2[e + 1] * _b[bi + 1];
                buffer[d0 + 3] = p1;
                buffer[d1] = -p1;
                buffer[d2 + 3] = p0;
                buffer[d3] = p0;

                bi -= 8;
                e -= 8;
                d0 += 4;
                d2 += 4;
                d1 -= 4;
                d3 -= 4;
            }
        }
    }

    private _step3Iter0Loop(n: int32, e: Float32Array, iOff: int32, kOff: int32): void {
        const a = this._a;
        let ee0: int32 = iOff;
        let ee2: int32 = ee0 + kOff;
        let ai: int32 = 0;

        for (let i = n >> 2; i > 0; --i) {
            let k0020: number, k0121: number;

            k0020 = e[ee0] - e[ee2];
            k0121 = e[ee0 - 1] - e[ee2 - 1];
            e[ee0] += e[ee2];
            e[ee0 - 1] += e[ee2 - 1];
            e[ee2] = k0020 * a[ai] - k0121 * a[ai + 1];
            e[ee2 - 1] = k0121 * a[ai] + k0020 * a[ai + 1];
            ai += 8;

            k0020 = e[ee0 - 2] - e[ee2 - 2];
            k0121 = e[ee0 - 3] - e[ee2 - 3];
            e[ee0 - 2] += e[ee2 - 2];
            e[ee0 - 3] += e[ee2 - 3];
            e[ee2 - 2] = k0020 * a[ai] - k0121 * a[ai + 1];
            e[ee2 - 3] = k0121 * a[ai] + k0020 * a[ai + 1];
            ai += 8;

            k0020 = e[ee0 - 4] - e[ee2 - 4];
            k0121 = e[ee0 - 5] - e[ee2 - 5];
            e[ee0 - 4] += e[ee2 - 4];
            e[ee0 - 5] += e[ee2 - 5];
            e[ee2 - 4] = k0020 * a[ai] - k0121 * a[ai + 1];
            e[ee2 - 5] = k0121 * a[ai] + k0020 * a[ai + 1];
            ai += 8;

            k0020 = e[ee0 - 6] - e[ee2 - 6];
            k0121 = e[ee0 - 7] - e[ee2 - 7];
            e[ee0 - 6] += e[ee2 - 6];
            e[ee0 - 7] += e[ee2 - 7];
            e[ee2 - 6] = k0020 * a[ai] - k0121 * a[ai + 1];
            e[ee2 - 7] = k0121 * a[ai] + k0020 * a[ai + 1];
            ai += 8;

            ee0 -= 8;
            ee2 -= 8;
        }
    }

    private _step3InnerRLoop(lim: int32, e: Float32Array, d0: int32, kOff: int32, k1: int32): void {
        const a = this._a;
        let e0: int32 = d0;
        let e2: int32 = e0 + kOff;
        let ai: int32 = 0;

        for (let i = lim >> 2; i > 0; --i) {
            let k0020: number, k0121: number;

            k0020 = e[e0] - e[e2];
            k0121 = e[e0 - 1] - e[e2 - 1];
            e[e0] += e[e2];
            e[e0 - 1] += e[e2 - 1];
            e[e2] = k0020 * a[ai] - k0121 * a[ai + 1];
            e[e2 - 1] = k0121 * a[ai] + k0020 * a[ai + 1];
            ai += k1;

            k0020 = e[e0 - 2] - e[e2 - 2];
            k0121 = e[e0 - 3] - e[e2 - 3];
            e[e0 - 2] += e[e2 - 2];
            e[e0 - 3] += e[e2 - 3];
            e[e2 - 2] = k0020 * a[ai] - k0121 * a[ai + 1];
            e[e2 - 3] = k0121 * a[ai] + k0020 * a[ai + 1];
            ai += k1;

            k0020 = e[e0 - 4] - e[e2 - 4];
            k0121 = e[e0 - 5] - e[e2 - 5];
            e[e0 - 4] += e[e2 - 4];
            e[e0 - 5] += e[e2 - 5];
            e[e2 - 4] = k0020 * a[ai] - k0121 * a[ai + 1];
            e[e2 - 5] = k0121 * a[ai] + k0020 * a[ai + 1];
            ai += k1;

            k0020 = e[e0 - 6] - e[e2 - 6];
            k0121 = e[e0 - 7] - e[e2 - 7];
            e[e0 - 6] += e[e2 - 6];
            e[e0 - 7] += e[e2 - 7];
            e[e2 - 6] = k0020 * a[ai] - k0121 * a[ai + 1];
            e[e2 - 7] = k0121 * a[ai] + k0020 * a[ai + 1];
            ai += k1;

            e0 -= 8;
            e2 -= 8;
        }
    }

    private _step3InnerSLoop(
        n: int32,
        e: Float32Array,
        iOff: int32,
        kOff: int32,
        ai: int32,
        aOff: int32,
        k0: int32
    ): void {
        const a = this._a;
        const A0 = a[ai];
        const A1 = a[ai + 1];
        const A2 = a[ai + aOff];
        const A3 = a[ai + aOff + 1];
        const A4 = a[ai + aOff * 2];
        const A5 = a[ai + aOff * 2 + 1];
        const A6 = a[ai + aOff * 3];
        const A7 = a[ai + aOff * 3 + 1];

        let ee0: int32 = iOff;
        let ee2: int32 = ee0 + kOff;

        for (let i = n; i > 0; --i) {
            let k00: number, k11: number;

            k00 = e[ee0] - e[ee2];
            k11 = e[ee0 - 1] - e[ee2 - 1];
            e[ee0] += e[ee2];
            e[ee0 - 1] += e[ee2 - 1];
            e[ee2] = k00 * A0 - k11 * A1;
            e[ee2 - 1] = k11 * A0 + k00 * A1;

            k00 = e[ee0 - 2] - e[ee2 - 2];
            k11 = e[ee0 - 3] - e[ee2 - 3];
            e[ee0 - 2] += e[ee2 - 2];
            e[ee0 - 3] += e[ee2 - 3];
            e[ee2 - 2] = k00 * A2 - k11 * A3;
            e[ee2 - 3] = k11 * A2 + k00 * A3;

            k00 = e[ee0 - 4] - e[ee2 - 4];
            k11 = e[ee0 - 5] - e[ee2 - 5];
            e[ee0 - 4] += e[ee2 - 4];
            e[ee0 - 5] += e[ee2 - 5];
            e[ee2 - 4] = k00 * A4 - k11 * A5;
            e[ee2 - 5] = k11 * A4 + k00 * A5;

            k00 = e[ee0 - 6] - e[ee2 - 6];
            k11 = e[ee0 - 7] - e[ee2 - 7];
            e[ee0 - 6] += e[ee2 - 6];
            e[ee0 - 7] += e[ee2 - 7];
            e[ee2 - 6] = k00 * A6 - k11 * A7;
            e[ee2 - 7] = k11 * A6 + k00 * A7;

            ee0 -= k0;
            ee2 -= k0;
        }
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
