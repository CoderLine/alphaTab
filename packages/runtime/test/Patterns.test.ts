import { JSON as OwnJson } from 'src/core/ecmaScript/JSON';
import { RegExp as OwnPattern } from 'src/core/ecmaScript/RegExp';
import { Random } from 'test/Random';
import { describe, expect, it } from 'vitest';

const patterns = [/[^a-zA-Z0-9]/g, /[&<>"']/, /%([^%]+)%/g, /&/g, /"/g, /ab+/, /ab/gi, /(b)a/, /a+b/g];
const pieces = ['a', 'b', 'A', '%', '%', '&', '"', '\\', ' ', '\n', '\u0001', '\u{1f3b8}', '\ud83c', '\udfb8', '$&'];

function textOf(random: Random): string {
    return Array.from({ length: random.whole(0, 12) }, () => random.pick(pieces)).join('');
}

describe('RegExp', () => {
    it('gives the results of the browser', () => {
        const random = new Random(53);
        for (let i = 0; i < 40000; i++) {
            const text = textOf(random);
            const { source, flags } = random.pick(patterns);
            const [own, call] = [new OwnPattern(source, flags), `${source} ${flags} in ${text}`];
            const browser = new RegExp(source, flags);
            const replacer = (match: string, group: unknown) => `<${match}|${typeof group === 'string' ? group : ''}>`;
            expect(own.replace(text, replacer), call).toBe(text.replace(browser, replacer));
            expect(own.exec(text), call).toBe(new RegExp(source, flags).exec(text)?.[0] ?? null);
            expect(own.test(text), call).toBe(new RegExp(source, flags).test(text));
            if (!source.includes('(')) {
                expect(own.split(text), call).toEqual(text.split(browser));
            }
        }
    });

    it('refuses to match an empty text', () => {
        expect(() => new OwnPattern('a*', 'g').replace('b', () => '')).toThrow(RangeError);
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
