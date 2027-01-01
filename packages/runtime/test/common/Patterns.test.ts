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

    it('reads classes as JavaScript', () => {
        const text = 'a_1 \u0663\u00e9\u00a0\ufeff\u0085[&\n';
        expect(text.replace(/\d/g, '#')).toBe('a_# \u0663\u00e9\u00a0\ufeff\u0085[&\n');
        expect(text.replace(/\w/g, '#')).toBe('### \u0663\u00e9\u00a0\ufeff\u0085[&\n');
        expect(text.replace(/\s/g, '#')).toBe('a_1#\u0663\u00e9##\u0085[&#');
        expect(text.replace(/[\w\s]+/g, '#')).toBe('#\u0663\u00e9#\u0085[&#');
        expect(text.replace(/[\D]/g, '')).toBe('1');
        expect(text.replace(/[\W_]/g, '')).toBe('a1');
        expect('\u{1f3b8}'.replace(/[\D]+/g, '#').replace(/[^\W]/g, '-')).toBe('#');
        expect(text.replace(/\S+/g, '#')).toBe('# #\u00a0\ufeff#\n');
        expect(text.replace(/[[&]/g, '#')).toBe('a_1 \u0663\u00e9\u00a0\ufeff\u0085##\n');
        expect(text.replace(/./g, '#')).toBe('###########\n');
        expect('\u00e9a a-b'.replace(/\b/g, '|')).toBe('\u00e9|a| |a|-|b|');
        expect('\v\f/\\'.replace(/[\v\f/\\]/g, '#')).toBe('####');
    });

    it('knows lines', () => {
        const text = 'a\nb\r\u2028a\n';
        expect(text.replace(/^/g, '|')).toBe('|a\nb\r\u2028a\n');
        expect(text.replace(/$/g, '|')).toBe('a\nb\r\u2028a\n|');
        expect(text.replace(/^a/gm, '|')).toBe('|\nb\r\u2028|\n');
        expect(text.replace(/[ab]$/gm, '|')).toBe('|\n|\r\u2028|\n');
        expect(/a$/.test('a\n')).toBe(false);
        expect(/a.b/.test('a\nb')).toBe(false);
        expect(/a.b/s.test('a\nb')).toBe(true);
        const source = '^B';
        expect(new RegExp(source, 'mi').test(text)).toBe(true);
    });

    it('inserts groups', () => {
        expect('ab-cd'.replace(/(\w)(\w)/g, '$2$1')).toBe('ba-dc');
        expect('ab'.replace(/(a)(x)?/, '[$1|$2|$3|$01|$10|$0|$$1|$&]')).toBe('[a||$3|a|a0|$0|$1|a]b');
        expect('ab'.replaceAll(/a|b/g, '$&$&')).toBe('aabb');
        expect('ab'.replace(/\w/g, m => `$&${m}`)).toBe('$&a$&b');
    });

    it('moves on after an empty match', () => {
        expect('baac'.replace(/a*/g, '-')).toBe('-b--c-');
        expect('abc'.replace(/x*/, '-')).toBe('-abc');
        expect('abc'.split(/(?:)/).join('|')).toBe('a|b|c');
        expect('baac'.split(/a*/).join('|')).toBe('b|c');
    });

    it('splits with groups', () => {
        expect('a1b22c'.split(/(\d)+/).join('|')).toBe('a|1|b|2|c');
        expect(' a  b '.split(/\s+/).join('|')).toBe('|a|b|');
        expect(''.split(/a/).length).toBe(1);
        expect(''.split(/a*/).length).toBe(0);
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
