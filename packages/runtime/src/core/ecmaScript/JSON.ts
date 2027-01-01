import { Numbers } from 'src/core/Numbers';
import { Texts } from 'src/core/Texts';

/**
 * `JSON`, only for texts.
 * @internal
 */
// biome-ignore lint/style/useNamingConvention: name of JavaScript
export class JSON {
    /** `QuoteJSONString` (25.5.2.3): the text in quotes. Halves of surrogate pairs are escaped. */
    public static stringify(text: string): string {
        const parts: string[] = ['"'];
        const length: int32 = text.length;
        let start: int32 = 0;
        for (let i: int32 = 0; i < length; i++) {
            const unit: int32 = Texts.unitAt(text, i);
            if (unit < 0x20 || unit === 0x22 || unit === 0x5c || JSON._isHalf(text, i)) {
                parts.push(Texts.part(text, start, i));
                parts.push(JSON._escape(unit));
                start = i + 1;
            }
        }
        parts.push(Texts.part(text, start, length));
        parts.push('"');
        return parts.join('');
    }

    /** Whether a surrogate at `index` has no counterpart. */
    private static _isHalf(text: string, index: int32): boolean {
        const kind: int32 = Texts.unitAt(text, index) & 0xfc00;
        if (kind === 0xd800) {
            return index + 1 === text.length || (Texts.unitAt(text, index + 1) & 0xfc00) !== 0xdc00;
        }
        return kind === 0xdc00 && (index === 0 || (Texts.unitAt(text, index - 1) & 0xfc00) !== 0xd800);
    }

    private static _escape(unit: int32): string {
        const known: int32 = Texts.find('\b\t\n\f\r"\\', Texts.fromCharCode(unit), 0);
        return known >= 0
            ? `\\${Texts.charAt('btnfr"\\', known)}`
            : `\\u${Texts.padStart(Numbers.toRadix(unit, 16), 4, '0')}`;
    }
}
