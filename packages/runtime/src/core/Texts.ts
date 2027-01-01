import { NativeArrays } from 'src/core/NativeArrays';
import { Numbers } from 'src/core/Numbers';
import { Positions } from 'src/core/Positions';

/**
 * The methods of texts whose rules for positions and special values the platforms do not have. All others, such as
 * `startsWith`, are printed as the method of the platform.
 * @partial
 * @extensionMethods
 * @internal
 */
export class Texts {
    private static readonly _otherSpaces: string =
        '\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';

    /**
     * The UTF-16 unit at an index inside of the text.
     * @target web
     * @partial
     */
    public static unitAt(text: string, index: int32): int32 {
        return text.charCodeAt(index);
    }

    /**
     * The units from `from` up to `to`, `to` not included. Both are inside of the text and in order.
     * @target web
     * @partial
     */
    public static part(text: string, from: int32, to: int32): string {
        return text.substring(from, to);
    }

    /**
     * The first index of `part`, not before `from`, or -1. An empty text is found at `from`.
     * @target web
     * @partial
     */
    public static find(text: string, part: string, from: int32): int32 {
        return text.indexOf(part, from);
    }

    /**
     * The text of one UTF-16 unit.
     * @target web
     * @partial
     */
    private static _ofUnit(unit: int32): string {
        return String.fromCharCode(unit);
    }

    /**
     * `text.charAt(index)`
     * @used
     */
    public static charAt(text: string, index: number): string {
        const i: int32 = index | 0;
        return Texts.has(text, i, index) ? Texts._ofUnit(Texts.unitAt(text, i)) : '';
    }

    /**
     * `text.charCodeAt(index)`
     * @used
     * @inline
     */
    public static charCodeAt(text: string, index: number): number {
        const i: int32 = index | 0;
        return Texts.has(text, i, index) ? Texts.unitAt(text, i) : Number.NaN;
    }

    /**
     * Whether there is a unit at `index`, whose last 32 bits are `whole`.
     * @inline
     */
    public static has(text: string, whole: int32, index: number): boolean {
        const length: int32 = text.length;
        return whole >= 0 && whole < length && (whole === index || !(Math.abs(index) >= 2147483648));
    }

    /**
     * `text.substring(start, end)`
     * @targetName csharp SubstringIndex
     * @used
     */
    public static substring(text: string, start: number, end: number = Number.POSITIVE_INFINITY): string {
        const a: int32 = Positions.clamp(start, text.length);
        const b: int32 = Positions.clamp(end, text.length);
        return a <= b ? Texts.part(text, a, b) : Texts.part(text, b, a);
    }

    /**
     * `text.substr(start, count)`
     * @used
     */
    public static substr(text: string, start: number, count: number = Number.POSITIVE_INFINITY): string {
        const length: int32 = text.length;
        const from: int32 = Positions.relative(start, length);
        return Texts.part(text, from, from + Positions.clamp(count, length - from));
    }

    /**
     * `text.indexOf(part, start)`
     * @targetName csharp IndexOfOrdinal
     * @used
     */
    public static indexOf(text: string, part: string, start: number = 0): int32 {
        return Texts.find(text, part, Positions.clamp(start, text.length));
    }

    /**
     * `text.split(separator)`
     * @targetName csharp SplitBy
     * @used
     */
    public static split(text: string, separator: string): string[] {
        const step: int32 = separator.length;
        const parts: string[] = [];
        let start: int32 = 0;
        if (step === 0) {
            const length: int32 = text.length;
            for (; start < length; start++) {
                parts.push(Texts._ofUnit(Texts.unitAt(text, start)));
            }
            return parts;
        }
        let end: int32 = Texts.find(text, separator, 0);
        while (end >= 0) {
            parts.push(Texts.part(text, start, end));
            start = end + step;
            end = Texts.find(text, separator, start);
        }
        parts.push(Texts.part(text, start, text.length));
        return parts;
    }

    /**
     * `text.replace(before, after)`
     * @targetName csharp ReplaceBy
     * @used
     */
    public static replace(text: string, before: string, after: string): string {
        return Texts._replace(text, before, after, false);
    }

    /**
     * `text.replaceAll(before, after)`
     * @used
     */
    public static replaceAll(text: string, before: string, after: string): string {
        return Texts._replace(text, before, after, true);
    }

    private static _replace(text: string, before: string, after: string, isGlobal: boolean): string {
        const length: int32 = text.length;
        const size: int32 = before.length;
        const step: int32 = size > 0 ? size : 1;
        const match = NativeArrays.create<int32>(2);
        const parts: string[] = [];
        let end: int32 = 0;
        let start: int32 = Texts.find(text, before, 0);
        while (start >= 0) {
            parts.push(Texts.part(text, end, start));
            end = start + size;
            match[0] = start;
            match[1] = end;
            parts.push(Texts.expand(after, text, match));
            start = isGlobal && start + step <= length ? Texts.find(text, before, start + step) : -1;
        }
        parts.push(Texts.part(text, end, length));
        return parts.join('');
    }

    /**
     * `GetSubstitution` (22.1.3.19.1) without named groups: the text a match in `text` is replaced with.
     * @param match the start and end of the match, then those of its groups. Both are -1 for a group without a match.
     */
    public static expand(replacement: string, text: string, match: NativeArray<int32>): string {
        const length: int32 = replacement.length;
        const parts: string[] = [];
        let end: int32 = 0;
        let at: int32 = Texts.find(replacement, '$', 0);
        while (at >= 0 && at + 1 < length) {
            const unit: int32 = Texts.unitAt(replacement, at + 1);
            let next: int32 = at + 2;
            let part: string | null = null;
            if (unit === 0x24) {
                part = '$';
            } else if (unit === 0x26) {
                part = Texts.part(text, match[0], match[1]);
            } else if (unit === 0x60) {
                part = Texts.part(text, 0, match[0]);
            } else if (unit === 0x27) {
                part = Texts.part(text, match[1], text.length);
            } else if (unit >= 0x30 && unit <= 0x39) {
                const groups: int32 = match.length >> 1;
                const second: int32 = at + 2 < length ? Texts.unitAt(replacement, at + 2) - 0x30 : -1;
                let group: int32 = unit - 0x30;
                if (second >= 0 && second <= 9 && group * 10 + second < groups) {
                    group = group * 10 + second;
                    next++;
                }
                if (group > 0 && group < groups) {
                    part = Texts.group(text, match, group);
                }
            }
            if (part !== null) {
                parts.push(Texts.part(replacement, end, at));
                parts.push(part!);
                end = next;
            }
            at = Texts.find(replacement, '$', part === null ? at + 1 : next);
        }
        parts.push(Texts.part(replacement, end, length));
        return parts.join('');
    }

    /** The text of a group, empty for a group without a match or one that does not exist. */
    public static group(text: string, match: NativeArray<int32>, group: int32): string {
        const at: int32 = group * 2;
        return at < match.length && match[at] >= 0 ? Texts.part(text, match[at], match[at + 1]) : '';
    }

    /**
     * `text.repeat(count)`
     * @used
     */
    public static repeat(text: string, count: number): string {
        if (count <= -1 || count === Number.POSITIVE_INFINITY) {
            throw new RangeError(`Invalid count value: ${count}`);
        }
        const parts: string[] = [];
        for (let i = 1; i <= count; i++) {
            parts.push(text);
        }
        return parts.join('');
    }

    /**
     * `text.padStart(length, pad)`
     * @used
     */
    public static padStart(text: string, length: number, pad: string): string {
        const count = length - text.length;
        return count > 0 && pad.length > 0 ? Texts.substring(Texts.repeat(pad, count), 0, count) + text : text;
    }

    /**
     * `text.trim()`
     * @targetName csharp TrimSpace
     * @used
     */
    public static trim(text: string): string {
        return Texts.trimEnd(Texts.trimStart(text));
    }

    /**
     * `text.trimStart()`
     * @targetName csharp TrimSpaceStart
     * @used
     */
    public static trimStart(text: string): string {
        return Texts.part(text, Texts.skipSpace(text, 0), text.length);
    }

    /**
     * `text.trimEnd()`
     * @targetName csharp TrimSpaceEnd
     * @used
     */
    public static trimEnd(text: string): string {
        let end: int32 = text.length;
        while (end > 0 && Texts._isSpace(Texts.unitAt(text, end - 1))) {
            end--;
        }
        return Texts.part(text, 0, end);
    }

    /** The first index from `from` on without white space, or the length. */
    public static skipSpace(text: string, from: int32): int32 {
        const length: int32 = text.length;
        let i: int32 = from;
        while (i < length && Texts._isSpace(Texts.unitAt(text, i))) {
            i++;
        }
        return i;
    }

    /** `WhiteSpace` (12.2) and `LineTerminator` (12.3) */
    private static _isSpace(unit: int32): boolean {
        return unit < 0xa0
            ? unit === 0x20 || (unit >= 0x09 && unit <= 0x0d)
            : Texts.find(Texts._otherSpaces, Texts._ofUnit(unit), 0) >= 0;
    }

    /**
     * `String.fromCharCode(unit)`
     * @used
     */
    public static fromCharCode(unit: number): string {
        return Texts._ofUnit(Numbers.toInt32(unit) & 0xffff);
    }

    /**
     * `String.fromCodePoint(codePoint)`
     * @used
     */
    public static fromCodePoint(codePoint: number): string {
        const point: int32 = Numbers.toInt32(codePoint);
        if (point !== codePoint || point < 0 || point > 0x10ffff) {
            throw new RangeError(`Invalid code point ${codePoint}`);
        }
        if (point <= 0xffff) {
            return Texts._ofUnit(point);
        }
        return Texts._ofUnit(0xd7c0 + (point >> 10)) + Texts._ofUnit(0xdc00 | (point & 0x3ff));
    }
}
