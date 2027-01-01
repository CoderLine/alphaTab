import { Texts } from 'src/core/Texts';

/**
 * Numbers and their texts as ECMA-262 defines them.
 * @partial
 * @internal
 */
export class Numbers {
    private static readonly _digits: string = '0123456789abcdefghijklmnopqrstuvwxyz';

    /**
     * The shortest digits that give `value` again. From 0.001 to 10,000,000 it is the text of JavaScript, also with a
     * minus. Outside, `value` is positive, and there can be an exponent after an `E` and zeros at the end.
     * @target web
     * @partial
     */
    private static _shortest(value: number): string {
        return String(value).toUpperCase();
    }

    /**
     * The value of digits with an optional fraction and exponent.
     * @target web
     * @partial
     */
    private static _parse(digits: string): number {
        return Number(digits);
    }

    /** `ToInt32` (7.1.6): what `value | 0` and all bit operations do first. */
    public static toInt32(value: number): int32 {
        if (value >= -2147483648 && value <= 2147483647) {
            return (value | 0) as int32;
        }
        if (Number.isNaN(value) || value === Number.POSITIVE_INFINITY || value === Number.NEGATIVE_INFINITY) {
            return 0;
        }
        return ((Math.trunc(value) % 4294967296) | 0) as int32;
    }

    /**
     * `value.toString()` (6.1.6.1.20)
     * @used
     */
    public static toText(value: number): string {
        if (Number.isNaN(value)) {
            return 'NaN';
        }
        const whole: int32 = Numbers.toInt32(value);
        if (whole === value) {
            return whole.toString();
        }
        const size = Math.abs(value);
        if (size >= 0.001 && size < 10000000) {
            return Numbers._shortest(value);
        }
        if (value < 0) {
            return `-${Numbers.toText(size)}`;
        }
        return value === Number.POSITIVE_INFINITY ? 'Infinity' : Numbers._withoutExponent(Numbers._shortest(value));
    }

    /** The text of JavaScript for a result of {@link _shortest}. */
    private static _withoutExponent(text: string): string {
        const mark: int32 = Texts.find(text, 'E', 0);
        const mantissa = mark < 0 ? text : Texts.part(text, 0, mark);
        const written: int32 = Texts.find(mantissa, '.', 0);
        const point: int32 = written < 0 ? mantissa.length : written;
        let digits = Texts.part(mantissa, 0, point) + Texts.substring(mantissa, point + 1);
        let first: int32 = 0;
        while (Texts.unitAt(digits, first) === 0x30) {
            first++;
        }
        let end: int32 = digits.length;
        while (Texts.unitAt(digits, end - 1) === 0x30) {
            end--;
        }
        digits = Texts.part(digits, first, end);
        const count: int32 = digits.length;
        // the value is 0.digits * 10 ** exponent
        const exponent = point - first + (mark < 0 ? 0 : Numbers.parseInt(Texts.substring(text, mark + 1)));
        if (exponent > 21 || exponent < -5) {
            const fraction = count > 1 ? `.${Texts.substring(digits, 1)}` : '';
            const sign = exponent > 0 ? '+' : '';
            return `${Texts.charAt(digits, 0)}${fraction}e${sign}${Numbers.toText(exponent - 1)}`;
        }
        if (exponent <= 0) {
            return `0.${Texts.repeat('0', -exponent)}${digits}`;
        }
        if (exponent >= count) {
            return digits + Texts.repeat('0', exponent - count);
        }
        return `${Texts.substring(digits, 0, exponent)}.${Texts.substring(digits, exponent)}`;
    }

    /**
     * `value.toString(radix)`, only for whole numbers up to 2 ** 53.
     * @used
     */
    public static toRadix(value: number, radix: number): string {
        const base: int32 = Numbers.toInt32(radix);
        let rest = Math.abs(value);
        if (!(rest <= 9007199254740992 && Math.floor(rest) === rest && base >= 2 && base <= 36)) {
            throw new RangeError(`toString(radix) cannot write ${value} with radix ${radix}`);
        }
        let text = '';
        do {
            const digit = rest % base;
            text = Texts.charAt(Numbers._digits, digit) + text;
            rest = (rest - digit) / base;
        } while (rest > 0);
        return value < 0 ? `-${text}` : text;
    }

    /**
     * `Number.parseFloat(text)` (19.2.4): the number at the start of the text.
     * @used
     */
    public static parseFloat(text: string): number {
        const length: int32 = text.length;
        const start: int32 = Texts.skipSpace(text, 0);
        const first: int32 = Numbers._skipSign(text, start);
        const isNegative = first > start && Texts.unitAt(text, start) === 0x2d;
        let end: int32 = Numbers._skipDigits(text, first);
        let count: int32 = end - first;
        if (end < length && Texts.unitAt(text, end) === 0x2e) {
            const fraction: int32 = end + 1;
            end = Numbers._skipDigits(text, fraction);
            count += end - fraction;
        }
        if (count === 0) {
            if (Texts.substring(text, first, first + 8) !== 'Infinity') {
                return Number.NaN;
            }
            return isNegative ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
        }
        if (end < length && (Texts.unitAt(text, end) | 0x20) === 0x65) {
            const exponent: int32 = Numbers._skipSign(text, end + 1);
            const exponentEnd: int32 = Numbers._skipDigits(text, exponent);
            if (exponentEnd > exponent) {
                end = exponentEnd;
            }
        }
        const value = Numbers._parse(Texts.part(text, first, end));
        return isNegative ? -value : value;
    }

    private static _skipSign(text: string, at: int32): int32 {
        const unit: int32 = at < text.length ? Texts.unitAt(text, at) : 0;
        return unit === 0x2b || unit === 0x2d ? at + 1 : at;
    }

    private static _skipDigits(text: string, from: int32): int32 {
        const length: int32 = text.length;
        let i: int32 = from;
        while (i < length && Texts.unitAt(text, i) >= 0x30 && Texts.unitAt(text, i) <= 0x39) {
            i++;
        }
        return i;
    }

    /**
     * `Number.parseInt(text, radix)` (19.2.5): the whole number at the start of the text.
     * @used
     */
    public static parseInt(text: string, radix: number = 0): number {
        const length: int32 = text.length;
        const start: int32 = Texts.skipSpace(text, 0);
        let first: int32 = Numbers._skipSign(text, start);
        const isNegative = first > start && Texts.unitAt(text, start) === 0x2d;
        let base: int32 = Numbers.toInt32(radix);
        const isHex =
            (base === 0 || base === 16) &&
            first + 1 < length &&
            Texts.unitAt(text, first) === 0x30 &&
            (Texts.unitAt(text, first + 1) | 0x20) === 0x78;
        if (isHex) {
            base = 16;
            first += 2;
        } else if (base === 0) {
            base = 10;
        }
        if (base < 2 || base > 36) {
            return Number.NaN;
        }
        let value = 0;
        let i: int32 = first;
        while (i < length && Numbers._digitOf(Texts.unitAt(text, i)) < base) {
            value = value * base + Numbers._digitOf(Texts.unitAt(text, i));
            i++;
        }
        if (i === first) {
            return Number.NaN;
        }
        if (base === 10 && value > 9007199254740992) {
            value = Numbers._parse(Texts.part(text, first, i));
        }
        return isNegative ? -value : value;
    }

    /** The value of a digit or letter, 36 for everything else. */
    private static _digitOf(unit: int32): int32 {
        if (unit >= 0x30 && unit <= 0x39) {
            return unit - 0x30;
        }
        const lower: int32 = unit | 0x20;
        return lower >= 0x61 && lower <= 0x7a ? lower - 0x57 : 36;
    }

    /**
     * `Math.round(value)` (21.3.2.28): a half goes up, also for negative values.
     * @used
     */
    public static round(value: number): number {
        if (value < 0 && value >= -0.5) {
            return -0;
        }
        const floor = Math.floor(value);
        return value - floor >= 0.5 ? floor + 1 : floor;
    }
}
