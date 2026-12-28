import type { IOggVorbisDecodeJob } from '@coderline/alphasynth/core/audio/IOggVorbisDecodeJob';
import type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';

/**
 * Adapts a decoder without resumable decoding to {@link IOggVorbisDecodeJob}: the first
 * `step` decodes the whole stream through {@link IOggVorbisDecoder.decode} in one go.
 *
 * Hosts that wrap a platform decoder use it to implement `beginDecode`.
 *
 * @internal
 */
export class OggVorbisOneShotJob implements IOggVorbisDecodeJob {
    private readonly _decoder: IOggVorbisDecoder;
    private readonly _data: Uint8Array;
    private _result: Int16Array | null = null;

    constructor(decoder: IOggVorbisDecoder, data: Uint8Array) {
        this._decoder = decoder;
        this._data = data;
    }

    get isDone(): boolean {
        return this._result !== null;
    }

    get result(): Int16Array | null {
        return this._result;
    }

    step(_budget: number): number {
        if (this._result !== null) {
            return 0;
        }
        this._result = this._decoder.decode(this._data);
        return 1;
    }
}
