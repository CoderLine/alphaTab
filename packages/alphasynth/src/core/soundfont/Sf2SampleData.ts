import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';

/**
 * `ISampleData` implementation for SF2 sound banks.
 *
 * Wraps the `Int16Array` view created directly over the `smpl` chunk
 * bytes — no data is copied and `isReady()` returns `true` immediately.
 *
 * SF3 banks use `DecodedSampleData` instead (one per sample header).
 *
 * @internal
 */
export class Sf2SampleData implements ISampleData {
    private readonly _samples: Int16Array;

    /**
     * @param samples The 16-bit PCM sample pool — a zero-copy view over the `smpl` chunk.
     * @param _ready Always `true` for SF2 (data is immediately available).
     */
    constructor(samples: Int16Array, _ready: boolean) {
        this._samples = samples;
    }

    getSample(index: number): number {
        return this._samples[index];
    }

    isReady(): boolean {
        return true;
    }
}
