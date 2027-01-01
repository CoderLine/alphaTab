import { describe, expect, it } from 'vitest';

describe('RuntimePatternTests', () => {
    it('replaces with a text', () => {
        expect('Tr. 1 \u00e9\u{1f3b8}-B'.replace(/[^a-zA-Z0-9]/g, '')).toBe('Tr1B');
        expect('a & b & c'.replace(/&/g, '&amp;')).toBe('a &amp; b &amp; c');
        expect('it\'s "x"'.replace(/"/g, '&quot;').replace(/'/g, '&#39;')).toBe('it&#39;s &quot;x&quot;');
        expect('<a><b>'.replace(/</g, '&lt;').replace(/>/g, '&gt;')).toBe('&lt;a&gt;&lt;b&gt;');
        expect('nothing'.replace(/&/g, '&amp;')).toBe('nothing');
        expect(''.replace(/&/g, '&amp;')).toBe('');
        expect('a&b&'.replace(/&/, '-')).toBe('a-b&');
    });

    it('replaces with a function', () => {
        const names: string[] = [];
        const text = '%TITLE% - %ARTIST%, 100%'.replace(/%([^%]+)%/g, (match: string, name: string) => {
            names.push(name);
            return name === 'TITLE' ? '$1 \\ $&' : match.toLowerCase();
        });
        expect(text).toBe('$1 \\ $& - %artist%, 100%');
        expect(names.join('|')).toBe('TITLE|ARTIST');
    });

    it('searches from the start', () => {
        const pattern = /[&<>"']/;
        expect(pattern.test('a<b')).toBe(true);
        expect(pattern.test('ab')).toBe(false);
        expect(pattern.test("'")).toBe(true);
        expect(pattern.test('')).toBe(false);
    });
});

describe('RuntimeJsonTests', () => {
    it('escapes texts', () => {
        expect(JSON.stringify('a"\\\b\t\n\f\r')).toBe('"a\\"\\\\\\b\\t\\n\\f\\r"');
        expect(JSON.stringify('\u0000\u001f/\u007f\u2028')).toBe('"\\u0000\\u001f/\u007f\u2028"');
        expect(JSON.stringify('\ud83c\u{1f3b8}\udfb8')).toBe('"\\ud83c\u{1f3b8}\\udfb8"');
    });
});
