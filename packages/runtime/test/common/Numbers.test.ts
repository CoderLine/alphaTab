// biome-ignore-all lint/complexity/useNumericLiterals: the subject under test is parseInt itself
import { describe, expect, it } from 'vitest';
import { Digest } from './Digest';

/** @internal */
class NumberRun {
    private static readonly _scales: number[] = [1e-200, 1e-12, 1e-7, 1e-4, 1, 100, 1e7];

    private readonly _digest: Digest;

    public constructor(seed: number) {
        this._digest = new Digest(seed);
    }

    /** Writes random numbers and reads them again. */
    public texts(steps: number): number {
        for (let step = 0; step < steps; step++) {
            const scale = NumberRun._scales[this._digest.next(0, NumberRun._scales.length)];
            const value = (this._digest.next(-1000000, 1000000) / this._digest.next(1, 1000)) * scale;
            const text = value.toString();
            const whole = Math.trunc(value);
            const hex = whole.toString(16);
            this._digest.seeText(text);
            this._digest.seeText(hex);
            this._digest.seeText(whole.toString(36));
            this._digest.see(Number.parseFloat(text) === value ? 1 : 0);
            this._digest.see(Number.parseInt(hex, 16) === whole ? 1 : 0);
            this._digest.seeText(Math.round(value).toString());
        }
        return this._digest.sum;
    }
}

// The expected values are the results of the browser.
describe('RuntimeNumberTests', () => {
    it('writes numbers', () => {
        const values = [
            Number.NaN,
            Number.POSITIVE_INFINITY,
            Number.NEGATIVE_INFINITY,
            -0,
            1e-7,
            -1.5e-7,
            0.000001,
            0.00001,
            1e21,
            1.5e22,
            123456789012345,
            0.30000000000000004,
            -92.5,
            2147483648,
            -2147483649,
            100.00000001
        ];
        expect(values.map(v => v.toString()).join(' ')).toBe(
            'NaN Infinity -Infinity 0 1e-7 -1.5e-7 0.000001 0.00001 1e+21 1.5e+22 123456789012345 0.30000000000000004 -92.5 2147483648 -2147483649 100.00000001'
        );
        expect(values.map(v => `${v}`).join(' ')).toBe(values.map(v => v.toString()).join(' '));
        expect(`${1e-7}|${''.length + 1e21}`).toBe('1e-7|1e+21');
    });

    it('writes numbers in other bases', () => {
        const values = [255, -255, 4294967295, -0, 9007199254740992];
        expect(values.map(v => v.toString(16)).join(' ')).toBe('ff -ff ffffffff 0 20000000000000');
        expect(values.map(v => v.toString(36)).join(' ')).toBe('73 -73 1z141z3 0 2gosa7pa2gw');
    });

    it('writes a fixed number of digits', () => {
        expect((1234.5).toFixed(2)).toBe('1234.50');
        expect((-2.5).toFixed(0)).toBe('-3');
        expect((1.005).toFixed(2)).toBe('1.00');
        expect((9.995).toFixed(1)).toBe('10.0');
        expect((0.000001).toFixed(7)).toBe('0.0000010');
        expect((-0.0000001).toFixed(2)).toBe('-0.00');
        expect((-0).toFixed(1)).toBe('0.0');
        expect((0.1).toFixed(20)).toBe('0.10000000000000000555');
        expect(Number.parseFloat('123456789012345680000').toFixed(1)).toBe('123456789012345683968.0');
        expect((1e21).toFixed(2)).toBe('1e+21');
        expect(Number.NaN.toFixed(2)).toBe('NaN');
        expect(Number.isInteger(5)).toBe(true);
        expect(Number.isInteger(5.5)).toBe(false);
        expect(Number.isInteger(Number.POSITIVE_INFINITY)).toBe(false);
    });

    it('writes and reads random numbers', () => {
        expect(new NumberRun(7).texts(3000)).toBe(13053);
    });

    it('reads the number at the start of a text', () => {
        const texts = [
            '',
            '-',
            '.',
            '120 bpm',
            '90,5',
            '1.5em',
            '+5',
            '\ufeff\u00a07',
            '\u00857',
            '3.9',
            '.5',
            '1.',
            '1e',
            '-1e3x'
        ];
        const others = ['1e400', '-1e400', '1_0', '1d', '0x1F', '\u0663', '1.5.2', '-0'];
        expect(texts.map(t => Number.parseFloat(t).toString()).join(' ')).toBe(
            'NaN NaN NaN 120 90 1.5 5 7 NaN 3.9 0.5 1 1 -1000'
        );
        expect(others.map(t => Number.parseFloat(t).toString()).join(' ')).toBe('Infinity -Infinity 1 1 0 NaN 1.5 0');
        expect(texts.map(t => Number.parseInt(t, 10).toString()).join(' ')).toBe(
            'NaN NaN NaN 120 90 1 5 7 NaN 3 NaN 1 1 -1'
        );
        expect(others.map(t => Number.parseInt(t).toString()).join(' ')).toBe('1 -1 1 1 31 NaN 1 0');
        expect(Number.parseFloat(' -Infinity!')).toBe(Number.NEGATIVE_INFINITY);
        expect(Number.parseFloat('Inf')).toBe(Number.NaN);
        expect(Number.parseInt('123456789012345678901234567890', 10)).toBe(1.2345678901234568e29);
        expect(1 / Number.parseFloat('-0')).toBe(Number.NEGATIVE_INFINITY);
        expect(1 / Number.parseInt('-0.5', 10)).toBe(Number.NEGATIVE_INFINITY);
    });

    it('reads whole numbers in other bases', () => {
        expect(Number.parseInt('0x1F', 16)).toBe(31);
        expect(Number.parseInt('-ffx', 16)).toBe(-255);
        expect(Number.parseInt('0x', 16)).toBe(Number.NaN);
        expect(Number.parseInt('102', 2)).toBe(2);
        expect(Number.parseInt('zz', 36)).toBe(1295);
        expect(Number.parseInt('5', 1)).toBe(Number.NaN);
        expect(Number.parseInt('5', 37)).toBe(Number.NaN);
        expect(Number.parseInt('20000000000000', 16)).toBe(9007199254740992);
        expect(Number.parseInt('9007199254740991')).toBe(9007199254740991);
    });

    it('rounds and raises to a power', () => {
        const values = [-2.5, 2.5, -0.2, -0.5, 0.49999999999999994, 3000000000.5, 4503599627370497, -1.5, Number.NaN];
        expect(values.map(v => Math.round(v).toString()).join(' ')).toBe(
            '-2 3 0 0 0 3000000001 4503599627370497 -1 NaN'
        );
        expect(1 / Math.round(-0.2)).toBe(Number.NEGATIVE_INFINITY);
        expect(Math.round(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
        expect(Math.pow(Number.NaN, 0)).toBe(1);
        expect(Math.pow(2, -1)).toBe(0.5);
    });

    it('finds the largest and smallest number', () => {
        const none: number[] = [];
        const some = [1, Number.NaN, 2];
        expect(Math.max(...none)).toBe(Number.NEGATIVE_INFINITY);
        expect(Math.min(...none)).toBe(Number.POSITIVE_INFINITY);
        expect(Math.max(...some)).toBe(Number.NaN);
        expect(Math.min(...some)).toBe(Number.NaN);
        expect(Math.imul(1e21, 3)).toBe(-1679818752);
    });
});
