import { Numbers } from 'src/core/Numbers';
import { resultOf } from 'test/Calls';
import { Random } from 'test/Random';
import { describe, expect, it } from 'vitest';

const bits = new DataView(new ArrayBuffer(8));
const special = [
    NaN,
    Infinity,
    -Infinity,
    0,
    -0,
    5e-324,
    2 ** -1022,
    Number.MAX_VALUE,
    1e21,
    1e-7,
    1e-6,
    2 ** 53,
    2e23
];

/** Any number: all magnitudes, short decimal fractions, whole numbers around the limits of 32 and 53 bits. */
function numberOf(random: Random): number {
    bits.setUint32(0, random.whole(0, 4294967296));
    bits.setUint32(4, random.whole(0, 4294967296));
    return random.pick([
        random.pick(special),
        bits.getFloat64(0),
        (random.next() - 0.5) * 10 ** random.whole(-10, 25),
        random.whole(-99999, 99999) / random.pick([1, 2, 10, 100, 1000]),
        random.pick([1, -1]) * (random.pick([2 ** 31, 2 ** 32, 2 ** 53]) + random.whole(-3, 3))
    ]);
}

const starts = ['', ' ', '\t\n', '\ufeff', '\u00a0', '\u0085', '-', '+', '--', '- ', '0x', '-0X', '.', 'e'];
const ends = ['Infinity', 'Inf', '', ' ', ' bpm', 'em', '.', 'e', 'e+', 'E5', 'e-3', 'e400', '.5', '_0', ',5', 'd', 'g', '\u0663'];

describe('Numbers', () => {
    it('writes numbers as the browser does', () => {
        const random = new Random(51);
        for (let i = 0; i < 60000; i++) {
            const value = numberOf(random);
            const radix = random.pick([2, 8, 16, 36, random.whole(0, 39), 2.9, NaN]);
            // the specification leaves the digits of fractions and larger numbers to the engine
            const whole = Number.isFinite(value) ? Math.trunc(value) % 2 ** 53 : value;
            const digits = random.pick([0, 1, 2, 3, random.whole(-2, 103), 2.9, NaN]);
            const fixed = random.pick([value, random.whole(-9999, 9999) / random.pick([8, 20, 100, 1000])]);
            expect(Numbers.toText(value)).toBe(String(value));
            expect(
                resultOf(() => Numbers.toRadix(whole, radix)),
                `${whole}, ${radix}`
            ).toBe(resultOf(() => whole.toString(radix)));
            expect(
                resultOf(() => Numbers.toFixed(fixed, digits)),
                `${fixed}, ${digits}`
            ).toBe(resultOf(() => fixed.toFixed(digits)));
        }
    });

    it('reads numbers as the browser does', () => {
        const random = new Random(53);
        for (let i = 0; i < 60000; i++) {
            const radix = random.pick([0, 10, 16, 2, 8, 32, 36, random.whole(-1, 39), NaN, 2 ** 32 + 16]);
            const value = numberOf(random);
            const base = radix >= 2 && radix <= 36 ? radix : 10;
            const digits = Number.isFinite(value) ? value.toString(base) : '-';
            const text = random.pick(starts) + random.pick([digits, digits, '']) + random.pick(ends);
            expect(Numbers.parseFloat(text), text).toBe(Number.parseFloat(text));
            const [own, browser] = [Numbers.parseInt(text, radix), Number.parseInt(text, radix)];
            // ours can round larger numbers differently in other bases
            const isDecimal = (radix === 0 || radix === 10) && !/0x/i.test(text);
            if (isDecimal || !(Math.abs(browser) > 2 ** 53)) {
                expect(own, `${text}, ${radix}`).toBe(browser);
            }
        }
    });

    it('differs from the browser where RUNTIME.md says so', () => {
        for (const value of [0.5, 2 ** 53 + 2]) {
            expect(() => Numbers.toRadix(value, 16)).toThrow(RangeError);
        }
    });

    it('rounds as the browser does', () => {
        const random = new Random(59);
        for (let i = 0; i < 30000; i++) {
            const value = random.pick([numberOf(random), random.whole(-20, 20) / 2, 0.49999999999999994, 1, -1]);
            expect(Numbers.round(value), `${value}`).toBe(Math.round(value));
            expect(Numbers.toInt32(value)).toBe(value | 0);
        }
    });
});
