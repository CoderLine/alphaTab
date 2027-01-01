import { describe, expect, it } from 'vitest';

function decode(label: string, bytes: number[]): string {
    return new TextDecoder(label).decode(new Uint8Array(bytes));
}

describe('RuntimeEncodingTests', () => {
    it('removes one byte order mark', () => {
        expect(decode('utf-8', [0xef, 0xbb, 0xbf, 0x61])).toBe('a');
        expect(decode('utf-8', [0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf])).toBe('\ufeff');
        expect(decode('utf-16le', [0xff, 0xfe, 0x61, 0])).toBe('a');
        expect(decode('utf-16be', [0xfe, 0xff, 0, 0x61])).toBe('a');
    });

    it('decodes all planes', () => {
        const text = 'a\u00e9\u20ac\u{1f3b8}';
        expect(new TextDecoder('utf-8').decode(new TextEncoder().encode(text))).toBe(text);
        expect(decode('utf-16', [0x61, 0, 0xac, 0x20, 0x3c, 0xd8, 0xb8, 0xdf])).toBe('a\u20ac\u{1f3b8}');
    });

    it('replaces wrong bytes', () => {
        expect(decode('utf-8', [0x63, 0xe9, 0x20, 0xe4, 0xf6])).toBe('c\ufffd \ufffd\ufffd');
        expect(decode('utf-8', [0xe2, 0x82, 0x41, 0xf0, 0x9f])).toBe('\ufffdA\ufffd');
        expect(decode('utf-8', [0xc0, 0x80, 0xff])).toBe('\ufffd\ufffd\ufffd');
        expect(decode('utf-16le', [0x61, 0, 0x62])).toBe('a\ufffd');
    });

    it('knows the names of the browser', () => {
        for (const label of ['latin1', 'ISO-8859-1', 'ascii', 'cp1252', ' windows-1252 ']) {
            expect(decode(label, [0x80, 0x81, 0x93, 0xe9, 0xff])).toBe('\u20ac\u0081\u201c\u00e9\u00ff');
        }
        expect(decode('utf8', [0xc3, 0xa9])).toBe('\u00e9');
        expect(decode('windows-1251', [0xcf, 0xe5])).toBe('\u041f\u0435');
        expect(decode('shift_jis', [0x83, 0x65])).toBe('\u30c6');
        expect(decode('gbk', [0xd6, 0xd0])).toBe('\u4e2d');
        expect(decode('euc-kr', [0xc7, 0xd1])).toBe('\ud55c');
    });

    it('reports an unknown name', () => {
        let error = '';
        try {
            new TextDecoder('no such encoding');
        } catch (e) {
            error = e instanceof RangeError ? 'RangeError' : 'other';
        }
        expect(error).toBe('RangeError');
    });
});
