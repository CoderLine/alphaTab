import { ArrayBuffer } from 'src/core/ecmaScript/ArrayBuffer';
import { Uint8Array } from 'src/core/ecmaScript/TypedArray';
import { Encodings } from 'src/core/Encodings';

/**
 * `TextEncoder`
 * @internal
 */
export class TextEncoder {
    public encode(text: string): Uint8Array {
        return Uint8Array.onBuffer(new ArrayBuffer(Encodings.encode(text)));
    }
}
