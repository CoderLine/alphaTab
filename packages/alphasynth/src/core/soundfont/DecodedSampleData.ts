import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';

/**
 * `ISampleData` for a single decoded SF3 sample.
 *
 * Starts not-ready (returns 0 for all reads). Call `setData` with the
 * decoded `Int16Array` to make it playable. Sample indices are 0-based
 * relative to this individual sample.
 *
 * @internal
 */
export class DecodedSampleData implements ISampleData {
    private _samples: Int16Array;
    private _ready: boolean;
    /** Number of decoded PCM frames. Valid after `setData`. */
    decodedLength: number;

    constructor() {
        this._samples = new Int16Array(0);
        this._ready = false;
        this.decodedLength = 0;
    }

    getSample(index: number): number {
        if (!this._ready) {
            return 0;
        }
        return this._samples[index];
    }

    isReady(): boolean {
        return this._ready;
    }

    /**
     * Stores the decoded PCM and marks this sample as ready.
     *
     * Appends 4 zero-sample padding so that cubic (Catmull-Rom) interpolation
     * in the oscillator can safely read up to `sampleEnd + 2` without hitting
     * `undefined`. SF2's shared smpl pool has 46-sample padding per spec;
     * decoded SF3 buffers need the same guard.
     *
     * @param samples Decoded 16-bit PCM frames (0-based indexing).
     */
    setData(samples: Int16Array): void {
        const padded = new Int16Array(samples.length + 4);
        padded.set(samples);
        this._samples = padded;
        this._ready = true;
        this.decodedLength = samples.length;
    }
}
