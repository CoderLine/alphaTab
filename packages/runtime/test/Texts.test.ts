import { Texts } from 'src/core/Texts';
import { resultOf } from 'test/Calls';
import { Random } from 'test/Random';
import { describe, expect, it, vi } from 'vitest';

const pieces = [
    'a',
    'b',
    'ab',
    'aa',
    'X',
    ' ',
    '\t',
    '\ufeff',
    '\u0085',
    '\u00a0',
    '\u3000',
    '\u200b',
    '\u{1f3b8}',
    '\ud83c',
    '\udfb8',
    '$'
];

function textOf(random: Random, maxPieces: number): string {
    return Array.from({ length: random.whole(0, maxPieces) }, () => random.pick(pieces)).join('');
}

/** One call: with the class of the browser, and with ours. */
type Call = [own: () => unknown, browser: () => unknown];

function callOf(random: Random): Call {
    const text = textOf(random, 9);
    const part = random.pick([textOf(random, 2), random.pick(pieces)]);
    const [a, b] = [random.position(-9, 14), random.position(-9, 14)];
    const index = Math.abs(a) === Infinity ? -1 : a;
    const separator = part || 'a';
    return random.pick<Call>([
        [() => Texts.charAt(text, index), () => text.charAt(index)],
        [() => Texts.charCodeAt(text, index), () => text.charCodeAt(index)],
        [() => Texts.substring(text, a), () => text.substring(a)],
        [() => Texts.substring(text, a, b), () => text.substring(a, b)],
        [() => Texts.substr(text, a), () => text.substr(a)],
        [() => Texts.substr(text, a, b), () => text.substr(a, b)],
        [() => Texts.indexOf(text, part, a), () => text.indexOf(part, a)],
        [() => Texts.split(text, separator), () => text.split(separator)],
        [() => Texts.replaceAll(text, separator, part), () => text.replaceAll(separator, () => part)],
        [() => Texts.repeat(text, a), () => text.repeat(a)],
        [() => Texts.padStart(text, a, separator), () => text.padStart(a, separator)],
        [() => Texts.trim(text), () => text.trim()],
        [() => Texts.trimEnd(text), () => text.trimEnd()]
    ]);
}

describe('Texts', () => {
    it('gives the results of the browser in random calls', () => {
        // the method of the browser accepts every position, that of a platform does not
        const part = vi.spyOn(Texts, 'part');
        const random = new Random(41);
        for (let i = 0; i < 60000; i++) {
            const [own, browser] = callOf(random);
            expect(resultOf(own), `${browser}, call ${i}`).toEqual(resultOf(browser));
            const isInside = part.mock.calls.every(([text, from, to]) => 0 <= from && from <= to && to <= text.length);
            expect(isInside, `${browser}, call ${i}`).toBe(true);
            part.mockClear();
        }
    });

    it('knows the same white space', () => {
        for (let unit = 0; unit <= 0xffff; unit++) {
            const text = `${String.fromCharCode(unit)}a`;
            expect(Texts.trim(text).length, unit.toString(16)).toBe(text.trim().length);
        }
    });

    it('differs from the browser where RUNTIME.md says so', () => {
        expect(Texts.charAt('ab', 2 ** 32)).toBe('a');
        expect(Texts.charCodeAt('ab', 2 ** 32 + 1)).toBe(98);
        expect(Texts.replaceAll('ab', 'b', '$&$$')).toBe('a$&$$');
        expect(() => Texts.split('ab', '')).toThrow(RangeError);
        expect(() => Texts.replaceAll('ab', '', '-')).toThrow(RangeError);
    });

    it('creates the same texts from numbers', () => {
        const random = new Random(43);
        const points = [
            0,
            -0,
            0xffff,
            0x10000,
            0x10ffff,
            0x110000,
            0xd800,
            0xdfff,
            -1,
            65.5,
            NaN,
            Infinity,
            2 ** 32 + 65
        ];
        for (let i = 0; i < 5000; i++) {
            const point = random.pick([...points, random.whole(0, 0x120000), random.value()]);
            expect(resultOf(() => Texts.fromCharCode(point))).toBe(String.fromCharCode(point));
            expect(resultOf(() => Texts.fromCodePoint(point))).toBe(resultOf(() => String.fromCodePoint(point)));
        }
    });
});
