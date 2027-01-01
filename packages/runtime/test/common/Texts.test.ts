import { describe, expect, it } from 'vitest';
import { Digest } from './Digest';

/** @internal */
class TextRun {
    private static readonly _texts: string[] = ['', 'abc', 'a\u{1f3b8}b', ' \ufeffb\u0085 ', 'bbab', '\ud83c'];
    private static readonly _parts: string[] = ['a', 'b', 'bb', 'c', '\udfb8', '\u00adb'];
    private static readonly _positions: number[] = [
        Number.NaN,
        Number.NEGATIVE_INFINITY,
        -2,
        -1,
        -0.5,
        0,
        0.5,
        1,
        1.9,
        2.1,
        3,
        4294967297,
        Number.POSITIVE_INFINITY
    ];

    private readonly _digest: Digest = new Digest(1);

    public units(): number {
        for (const text of TextRun._texts) {
            for (const position of TextRun._positions) {
                this._digest.seeText(text.charAt(position));
                this._digest.see(text.charCodeAt(position));
            }
        }
        return this._digest.sum;
    }

    public parts(): number {
        for (const text of TextRun._texts) {
            for (const a of TextRun._positions) {
                this._digest.seeText(text.substring(a));
                this._digest.seeText(text.substr(a));
                for (const b of TextRun._positions) {
                    this._digest.seeText(text.substring(a, b));
                    this._digest.seeText(text.substr(a, b));
                }
            }
        }
        return this._digest.sum;
    }

    public searches(): number {
        for (const text of TextRun._texts) {
            for (const part of TextRun._parts) {
                this._digest.see(text.indexOf(part));
                this._digest.see(text.lastIndexOf(part));
                this._digest.see(text.includes(part) ? 1 : 0);
                this._digest.see(text.startsWith(part) ? 1 : 0);
                this._digest.see(text.endsWith(part) ? 1 : 0);
                this._digest.seeText(text.split(part).join('|'));
                this._digest.see(text.split(part).length);
                this._digest.seeText(text.replaceAll(part, '<$>'));
                for (const position of TextRun._positions) {
                    this._digest.see(text.indexOf(part, position));
                }
            }
        }
        return this._digest.sum;
    }

    public static throws(action: () => string): boolean {
        try {
            action();
            return false;
        } catch (_e) {
            return true;
        }
    }
}

// The expected values are the results of the browser.
describe('RuntimeTextTests', () => {
    it('reads units at any position', () => {
        expect(new TextRun().units()).toBe(581434);
    });

    it('takes parts between any positions', () => {
        expect(new TextRun().parts()).toBe(852617);
    });

    it('searches, splits and replaces by units', () => {
        expect(new TextRun().searches()).toBe(366436);
    });

    it('replaces the first or every text', () => {
        expect('a.b.c'.replace('.', '-')).toBe('a-b.c');
        expect('a.b.c'.replaceAll('.', '-')).toBe('a-b-c');
        expect('abc'.replace('', '-')).toBe('-abc');
        expect('abc'.replaceAll('', '-')).toBe('-a-b-c-');
        expect('abc'.replace('x', '-')).toBe('abc');
        expect('abc'.replace('b', "[$&|$`|$'|$$|$1|$]")).toBe('a[b|a|c|$|$1|$]c');
        expect('abab'.replaceAll('b', '$`')).toBe('aaaaba');
    });

    it('splits at an empty text', () => {
        expect('a\u{1f3b8}'.split('').join('|')).toBe('a|\ud83c|\udfb8');
        expect(''.split('').length).toBe(0);
    });

    it('repeats and pads', () => {
        expect('ab'.repeat(2.9)).toBe('abab');
        expect('ab'.repeat(Number.NaN)).toBe('');
        expect('ab'.repeat(-0.5)).toBe('');
        expect(TextRun.throws(() => 'ab'.repeat(-1))).toBe(true);
        expect(TextRun.throws(() => 'ab'.repeat(Number.POSITIVE_INFINITY))).toBe(true);
        expect('abc'.padStart(8, 'xyz')).toBe('xyzxyabc');
        expect('abc'.padStart(5.9, '0')).toBe('00abc');
        expect('abc'.padStart(-1, '0')).toBe('abc');
        expect('abc'.padStart(Number.NaN, '0')).toBe('abc');
    });

    it('trims white space', () => {
        expect(' \t\n\v\f\r\u00a0\ufeff\u2028\u3000a b\u1680\u2009\u202f '.trim()).toBe('a b');
        expect('\u0085a\u200b'.trim()).toBe('\u0085a\u200b');
        expect('\u001fa\u001c'.trim()).toBe('\u001fa\u001c');
        expect(' a\ufeff '.trimEnd()).toBe(' a');
        expect(' \ufeff\u0085a '.trimStart()).toBe('\u0085a ');
        expect(' \n '.trim()).toBe('');
    });

    it('converts upper and lower case', () => {
        expect('Tr\u00e4ck i\u00ff \u{1f3b8}'.toUpperCase()).toBe('TR\u00c4CK I\u0178 \u{1f3b8}');
        expect('TITLE \u00c4 \u03a9'.toLowerCase()).toBe('title \u00e4 \u03c9');
    });

    it('creates texts from numbers', () => {
        expect(String.fromCharCode(65536 + 65)).toBe('A');
        expect(String.fromCharCode(-1)).toBe('\uffff');
        expect(String.fromCharCode(Number.NaN)).toBe('\u0000');
        expect(String.fromCharCode(97.9, 98)).toBe('ab');
        expect(String.fromCodePoint(0x1f3b8)).toBe('\u{1f3b8}');
        expect(String.fromCodePoint(0xd800).charCodeAt(0)).toBe(0xd800);
        for (const invalid of [-1, 65.5, 0x110000, Number.NaN, 4294967361]) {
            expect(TextRun.throws(() => String.fromCodePoint(invalid))).toBe(true);
        }
    });
});
