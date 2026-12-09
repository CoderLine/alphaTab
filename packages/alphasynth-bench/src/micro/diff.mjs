// Output difference between two raw Float32 interleaved-stereo dumps (ab-scene.ts --dump).
// Prints JSON: maxAbs, rmsA, errDb (20·log10(rms(B−A)/rms(A))), lsdDb (mean log-spectral distance,
// 2048-pt Hann frames, mono sum, bins below −100 dB re frame peak floored), voiceBlocksDiffer.
// Usage: node packages/alphasynth-bench/src/micro/diff.mjs A.f32 B.f32
import { existsSync, readFileSync } from 'node:fs';

const load = f => {
    const b = readFileSync(f);
    return new Float32Array(b.buffer, b.byteOffset, b.byteLength >> 2);
};
const [fa, fb] = process.argv.slice(2);
const a = load(fa);
const b = load(fb);
const n = Math.min(a.length, b.length);
let maxAbs = 0;
let sa = 0;
let sd = 0;
for (let i = 0; i < n; i++) {
    const d = b[i] - a[i];
    if (Math.abs(d) > maxAbs) {
        maxAbs = Math.abs(d);
    }
    sa += a[i] * a[i];
    sd += d * d;
}
const rmsA = Math.sqrt(sa / n);
const errDb = sd === 0 ? Number.NEGATIVE_INFINITY : 20 * Math.log10(Math.sqrt(sd / n) / rmsA);

function fftMag(re) {
    const N = re.length;
    const im = new Float64Array(N);
    for (let i = 1, j = 0; i < N; i++) {
        let bit = N >> 1;
        for (; j & bit; bit >>= 1) {
            j ^= bit;
        }
        j ^= bit;
        if (i < j) {
            [re[i], re[j]] = [re[j], re[i]];
        }
    }
    for (let len = 2; len <= N; len <<= 1) {
        const ang = (-2 * Math.PI) / len;
        for (let i = 0; i < N; i += len) {
            for (let k = 0; k < len / 2; k++) {
                const wr = Math.cos(ang * k);
                const wi = Math.sin(ang * k);
                const xr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi;
                const xi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
                re[i + k + len / 2] = re[i + k] - xr;
                im[i + k + len / 2] = im[i + k] - xi;
                re[i + k] += xr;
                im[i + k] += xi;
            }
        }
    }
    const m = new Float64Array(N / 2);
    for (let i = 0; i < N / 2; i++) {
        m[i] = re[i] * re[i] + im[i] * im[i];
    }
    return m;
}

const N = 2048;
const frames = Math.floor(n / 2 / N);
let lsdSum = 0;
let lsdN = 0;
for (let f = 0; f < frames; f++) {
    const xa = new Float64Array(N);
    const xb = new Float64Array(N);
    for (let i = 0; i < N; i++) {
        const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
        const s = (f * N + i) * 2;
        xa[i] = ((a[s] + a[s + 1]) / 2) * w;
        xb[i] = ((b[s] + b[s + 1]) / 2) * w;
    }
    const ma = fftMag(xa);
    const mb = fftMag(xb);
    let peak = 0;
    for (let i = 0; i < ma.length; i++) {
        peak = Math.max(peak, ma[i]);
    }
    if (peak === 0) {
        continue;
    }
    const floor = peak * 1e-10;
    let acc = 0;
    for (let i = 0; i < ma.length; i++) {
        const d = 10 * Math.log10(Math.max(ma[i], floor)) - 10 * Math.log10(Math.max(mb[i], floor));
        acc += d * d;
    }
    lsdSum += Math.sqrt(acc / ma.length);
    lsdN++;
}

let voiceBlocksDiffer = null;
if (existsSync(`${fa}.voices`) && existsSync(`${fb}.voices`)) {
    const rd = f => {
        const x = readFileSync(f);
        return new Int32Array(x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength));
    };
    const va = rd(`${fa}.voices`);
    const vb = rd(`${fb}.voices`);
    voiceBlocksDiffer = 0;
    for (let i = 0; i < Math.min(va.length, vb.length); i++) {
        if (va[i] !== vb[i]) {
            voiceBlocksDiffer++;
        }
    }
}
console.log(
    JSON.stringify({
        samples: n,
        maxAbs: +maxAbs.toPrecision(3),
        rmsA: +rmsA.toPrecision(3),
        errDb: Number.isFinite(errDb) ? +errDb.toFixed(1) : '-inf',
        lsdDb: lsdN ? +(lsdSum / lsdN).toFixed(3) : 0,
        voiceBlocksDiffer
    })
);
