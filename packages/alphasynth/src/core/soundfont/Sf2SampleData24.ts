import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';

/**
 * `ISampleData` for SF2 banks with a 24-bit sample pool (SF2 §6.2).
 *
 * Each point is the `smpl` 16-bit value plus the `sm24` byte as a fraction of one 16-bit step, so the
 * result stays on the 16-bit scale (`smpl + sm24 / 256`) and the oscillator needs no format switch.
 * Banks without a usable `sm24` chunk use `Sf2SampleData` and keep the pure 16-bit read path.
 *
 * @internal
 */
export class Sf2SampleData24 implements ISampleData {
    private static readonly _lowByteScale: number = 1 / 256;
    private readonly _samples: Int16Array;
    private readonly _low: Uint8Array;

    /**
     * @param samples The 16-bit pool (view over `smpl`).
     * @param low The `sm24` bytes; at least as long as `samples`.
     */
    constructor(samples: Int16Array, low: Uint8Array) {
        this._samples = samples;
        this._low = low;
    }

    getSample(index: number): number {
        return this._samples[index] + this._low[index] * Sf2SampleData24._lowByteScale;
    }

    isReady(): boolean {
        return true;
    }
}
