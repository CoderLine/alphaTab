import type { Uint8Array } from 'src/core/ecmaScript/TypedArray';
import { Encodings } from 'src/core/Encodings';
import { NativeArrays } from 'src/core/NativeArrays';
import { Texts } from 'src/core/Texts';

/**
 * `TextDecoder` of the [Encoding Standard](https://encoding.spec.whatwg.org/) for whole texts and without options.
 * @internal
 */
export class TextDecoder {
    private static readonly _windows1252: string = 'windows-1252';
    /** The bytes 0x80 to 0x9f in Windows-1252, which not every platform knows. All others are their own code point. */
    private static readonly _above80: string =
        '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178';

    private readonly _encoding: string;

    public constructor(label: string = 'utf-8') {
        const name = TextDecoder._nameOf(Texts.trim(label).toLowerCase());
        const isKnown =
            name === TextDecoder._windows1252 ||
            Encodings.decode(name, NativeArrays.create<uint8>(0), 0, 0) !== null;
        if (!isKnown) {
            throw new RangeError(`The encoding '${label}' is not supported`);
        }
        this._encoding = name;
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
                return TextDecoder._windows1252;
            default:
                return label;
        }
    }

    public decode(bytes: Uint8Array): string {
        const start: int32 = bytes.byteOffset | 0;
        const count: int32 = bytes.length | 0;
        if (this._encoding === TextDecoder._windows1252) {
            return TextDecoder._decodeWindows1252(bytes.buffer.block, start, count);
        }
        const text = Encodings.decode(this._encoding, bytes.buffer.block, start, count)!;
        const length: int32 = text.length;
        return length > 0 && Texts.unitAt(text, 0) === 0xfeff ? Texts.part(text, 1, length) : text;
    }

    private static _decodeWindows1252(bytes: NativeArray<uint8>, start: int32, count: int32): string {
        const parts: string[] = [];
        for (let i: int32 = 0; i < count; i++) {
            const byte: int32 = bytes[start + i];
            const isListed = byte >= 0x80 && byte < 0xa0;
            parts.push(isListed ? Texts.charAt(TextDecoder._above80, byte - 0x80) : Texts.fromCharCode(byte));
        }
        return parts.join('');
    }
}
