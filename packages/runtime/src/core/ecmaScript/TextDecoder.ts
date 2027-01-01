import type { Uint8Array } from 'src/core/ecmaScript/TypedArray';
import { Encodings } from 'src/core/Encodings';
import { Texts } from 'src/core/Texts';

/**
 * `TextDecoder` of the [Encoding Standard](https://encoding.spec.whatwg.org/) for whole texts and without options.
 * @internal
 */
export class TextDecoder {
    private readonly _encoding: string;

    public constructor(label: string = 'utf-8') {
        this._encoding = TextDecoder._nameOf(Texts.trim(label).toLowerCase());
    }

    /** The name of an encoding of our formats, whose further names the platforms do not know or understand otherwise. */
    private static _nameOf(label: string): string {
        switch (label) {
            case 'unicode-1-1-utf-8':
            case 'unicode11utf8':
            case 'unicode20utf8':
            case 'utf8':
            case 'x-unicode20utf8':
                return 'utf-8';
            case 'csunicode':
            case 'iso-10646-ucs-2':
            case 'ucs-2':
            case 'unicode':
            case 'unicodefeff':
            case 'utf-16':
                return 'utf-16le';
            case 'unicodefffe':
                return 'utf-16be';
            case 'ansi_x3.4-1968':
            case 'ascii':
            case 'cp1252':
            case 'cp819':
            case 'csisolatin1':
            case 'ibm819':
            case 'iso-8859-1':
            case 'iso-ir-100':
            case 'iso8859-1':
            case 'iso88591':
            case 'iso_8859-1':
            case 'iso_8859-1:1987':
            case 'l1':
            case 'latin1':
            case 'us-ascii':
            case 'x-cp1252':
                return 'windows-1252';
            default:
                return label;
        }
    }

    public decode(bytes: Uint8Array): string {
        const start: int32 = bytes.byteOffset | 0;
        const text = Encodings.decode(this._encoding, bytes.buffer.block, start, bytes.length | 0);
        if (text === null) {
            throw new RangeError(`The encoding '${this._encoding}' is not supported`);
        }
        const length: int32 = text!.length;
        return length > 0 && Texts.unitAt(text!, 0) === 0xfeff ? Texts.part(text!, 1, length) : text!;
    }
}
