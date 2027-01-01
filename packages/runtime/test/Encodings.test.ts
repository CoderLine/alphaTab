import { TextDecoder as OwnDecoder } from 'src/core/ecmaScript/TextDecoder';
import { TextEncoder as OwnEncoder } from 'src/core/ecmaScript/TextEncoder';
import { Uint8Array as OwnBytes } from 'src/core/ecmaScript/TypedArray';
import { resultOf } from 'test/Calls';
import { Random } from 'test/Random';
import { describe, expect, it } from 'vitest';

const labels = [
    ...['unicode-1-1-utf-8', 'unicode11utf8', 'unicode20utf8', 'utf-8', 'utf8', 'x-unicode20utf8'],
    ...['csunicode', 'iso-10646-ucs-2', 'ucs-2', 'unicode', 'unicodefeff', 'utf-16', 'utf-16le'],
    ...['unicodefffe', 'utf-16be'],
    ...['ansi_x3.4-1968', 'ascii', 'cp1252', 'cp819', 'csisolatin1', 'ibm819', 'iso-8859-1', 'iso-ir-100', 'iso8859-1'],
    ...['iso88591', 'iso_8859-1', 'iso_8859-1:1987', 'l1', 'latin1', 'us-ascii', 'windows-1252', 'x-cp1252'],
    ...[' UTF-8\n', 'Latin1', 'windows-1251', 'Shift_JIS', 'x-user-defined', 'utf-32le', 'unknown', '']
];
const units = [0x41, 0x20, 0x80, 0x9f, 0xbf, 0xc3, 0xe2, 0xe9, 0xed, 0xef, 0xbb, 0xf0, 0x90, 0xff, 0xfe, 0xd8, 0xdc, 0];
const starts = [[], [0xef, 0xbb, 0xbf], [0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf], [0xff, 0xfe], [0xfe, 0xff], [0xef, 0xbb]];

describe('Encodings', () => {
    it('decode as the browser', () => {
        const random = new Random(47);
        for (let i = 0; i < 40000; i++) {
            const label = random.pick(labels);
            const bytes = [...random.pick(starts), ...Array.from({ length: random.whole(0, 9) }, () => random.pick(units))];
            const from = random.pick([0, 0, 1]);
            expect(
                resultOf(() => new OwnDecoder(label).decode(OwnBytes.fromValues(bytes).subarray(from) as OwnBytes)),
                `${label} ${bytes}`
            ).toBe(resultOf(() => new TextDecoder(label).decode(new Uint8Array(bytes).subarray(from))));
        }
        expect(new OwnDecoder().decode(OwnBytes.fromValues([0xc3, 0xa9]))).toBe('\u00e9');
    });

    it('encode as the browser', () => {
        for (const text of ['', 'abc', '\u00e9\u20ac\u{1f3b8}', '\ufeffa']) {
            expect([...new OwnEncoder().encode(text)]).toEqual([...new TextEncoder().encode(text)]);
        }
    });
});
