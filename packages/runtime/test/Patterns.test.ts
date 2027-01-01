import { JSON as OwnJson } from 'src/core/ecmaScript/JSON';
import { RegExp as OwnPattern } from 'src/core/ecmaScript/RegExp';
import { Random } from 'test/Random';
import { describe, expect, it } from 'vitest';

const patterns = [
    ...[/[^a-zA-Z0-9]/g, /[&<>"']/, /%([^%]+)%/g, /&/g, /"/g, /ab+/, /ab/gi, /(b)a/, /a+b/g],
    ...[/\s+/g, /\d+/, /\w+/g, /\S/g, /\D+/, /\W/g, /[\s\d]+/g, /[\w-]+/g, /[^\s]/g, /[\s\S]/, /\bb/g, /a\B/g, /\v|\f/g],
    ...[/a|b/g, /^a/, /a$/, /^/g, /$/g, /^b/gm, /a$/gm, /^$/m, /./g, /a.b/gs, /.$/s, /\./, /\$&/g, /\//, /[/[]/g],
    ...[/a?/g, /a*/, /(a)|(b)/g, /(a)?b/, /((a)(b)?)+/g, /(?:)/g, /a{2}/, /b*?a/g, /(?=b)/g, /(\d)\1/g, /[[&&%]/g, /[\D]+/g, /[^\W]/g, /[\W_]/g, /\u0085/g]
];
const pieces = ['a', 'b', 'A', '%', '%', '&', '"', '\\', ' ', '\n', '\u0001', '\u{1f3b8}', '\ud83c', '\udfb8', '$&'];
const further = ['1', '1', '_', '.', '/', '[', '-', '\r', '\v', '\f', '\u0085', '\u2028', '\u00a0', '\ufeff', '\u0663', '\u00e9'];
const afters = ['', 'x', '$', '$$', '$&$&', '$1', '$01', '$2-$3', '$10', '$0', "<$`|$'>", '$<a>', '$x$', '\\1'];

function textOf(random: Random): string {
    return Array.from({ length: random.whole(0, 12) }, () => random.pick(random.pick([pieces, further]))).join('');
}

describe('RegExp', () => {
    it('gives the results of the browser', () => {
        const random = new Random(53);
        for (let i = 0; i < 60000; i++) {
            const text = textOf(random);
            const { source, flags } = random.pick(patterns);
            const [own, call] = [new OwnPattern(source, flags), `${source} ${flags} in ${JSON.stringify(text)}`];
            const browser = () => new RegExp(source, flags);
            const after = random.pick(afters);
            const replacer = (match: string, group: unknown) => `<${match}|${typeof group === 'string' ? group : ''}>`;
            expect(own.replace(text, after), `${call}, ${after}`).toBe(text.replace(browser(), after));
            expect(own.replaceBy(text, replacer), call).toBe(text.replace(browser(), replacer));
            expect(own.exec(text), call).toBe(browser().exec(text)?.[0] ?? null);
            expect(own.test(text), call).toBe(browser().test(text));
            expect(own.split(text), call).toEqual(text.split(browser()).map(part => part ?? ''));
        }
    });
});

describe('JSON', () => {
    it('writes texts as the browser', () => {
        const random = new Random(59);
        for (let i = 0; i < 40000; i++) {
            const text = `${textOf(random)}${String.fromCharCode(random.whole(0, 0x3000))}`;
            expect(OwnJson.stringify(text)).toBe(JSON.stringify(text));
        }
    });
});
