import { NativePattern } from 'src/core/NativePattern';
import { Texts } from 'src/core/Texts';

/**
 * `RegExp` with the flags `g`, `i`, `m` and `s`. The search is that of the platform.
 * @internal
 */
export class RegExp {
    private static readonly _digit: string = '0-9';
    private static readonly _word: string = 'A-Za-z_0-9';
    private static readonly _space: string = '\t-\r \u00a0\u1680\u2028\u2029\u202f\u205f\u3000\ufeff\u2000-\u200a';
    private static readonly _lineEnd: string = '\n\r\u2028\u2029';

    private readonly _pattern: NativePattern;
    private readonly _isGlobal: boolean;

    public constructor(source: string, flags: string = '') {
        this._pattern = NativePattern.keep(
            `${flags}/${source}`,
            () => new NativePattern(RegExp._translate(source, flags), flags.includes('i'))
        );
        this._isGlobal = flags.includes('g');
    }

    /** The source for the platform: the parts the platforms read in another way are written out. */
    private static _translate(source: string, flags: string): string {
        const parts: string[] = [];
        const length: int32 = source.length;
        let isClass = false;
        let at: int32 = 0;
        while (at < length) {
            let token = Texts.charAt(source, at);
            if (token === '\\') {
                token = Texts.substring(source, at, at + 2);
            }
            parts.push(isClass ? RegExp._inClass(token) : RegExp._outside(token, flags));
            isClass = isClass ? token !== ']' : token === '[';
            const size: int32 = token.length;
            at += size;
        }
        return parts.join('');
    }

    private static _inClass(token: string): string {
        switch (token) {
            case '\\d':
                return RegExp._digit;
            case '\\w':
                return RegExp._word;
            // C# leaves out the digits and letters of all languages, and Java needs its own class for emojis
            case '\\D':
                return '\\u0000-/:-\\uffff\\D';
            case '\\W':
                return '\\u0000-/:-@\\[-\\^`{-\\uffff\\W';
            case '\\s':
                return RegExp._space;
            case '[':
            case '&':
                // Java has sets of classes, and C# a class without another one
                return `\\${token}`;
            default:
                return token;
        }
    }

    private static _outside(token: string, flags: string): string {
        const word = `[${RegExp._word}]`;
        switch (token) {
            case '\\d':
                return `[${RegExp._digit}]`;
            case '\\D':
                return `[^${RegExp._digit}]`;
            case '\\w':
                return word;
            case '\\W':
                return `[^${RegExp._word}]`;
            case '\\s':
                return `[${RegExp._space}]`;
            case '\\S':
                return `[^${RegExp._space}]`;
            case '\\b':
                return `(?:(?<=${word})(?!${word})|(?<!${word})(?=${word}))`;
            case '\\B':
                return `(?:(?<=${word})(?=${word})|(?<!${word})(?!${word}))`;
            case '.':
                return flags.includes('s') ? '[\\s\\S]' : `[^${RegExp._lineEnd}]`;
            case '^':
                return flags.includes('m') ? `(?<![^${RegExp._lineEnd}])` : token;
            case '$':
                return flags.includes('m') ? `(?![^${RegExp._lineEnd}])` : '(?![\\s\\S])';
            default:
                return token;
        }
    }

    /** Whether there is a match. The search always begins at the start, also with the flag `g`. */
    public test(text: string): boolean {
        return this._pattern.find(text, 0) !== null;
    }

    /** The text of the first match. */
    public exec(text: string): string | null {
        const match = this._pattern.find(text, 0);
        return match === null ? null : Texts.group(text, match!, 0);
    }

    /**
     * `text.replace(pattern, replacement)`
     * @used
     */
    public replace(text: string, replacement: string): string {
        return this._replace(text, match => Texts.expand(replacement, text, match));
    }

    /**
     * `text.replace(pattern, replacer)`
     * @param replacer gets the match and the text of the first group.
     * @used
     */
    public replaceBy(text: string, replacer: (match: string, group: string) => string): string {
        return this._replace(text, match => replacer(Texts.group(text, match, 0), Texts.group(text, match, 1)));
    }

    private _replace(text: string, replacer: (match: NativeArray<int32>) => string): string {
        const length: int32 = text.length;
        const parts: string[] = [];
        let end: int32 = 0;
        let match = this._pattern.find(text, 0);
        while (match !== null) {
            const found = match!;
            parts.push(Texts.part(text, end, found[0]));
            parts.push(replacer(found));
            end = found[1];
            const next: int32 = end > found[0] ? end : end + 1;
            match = this._isGlobal && next <= length ? this._pattern.find(text, next) : null;
        }
        parts.push(Texts.part(text, end, length));
        return parts.join('');
    }

    /**
     * `text.split(pattern)`. A group without a match gives an empty text.
     * @used
     */
    public split(text: string): string[] {
        const length: int32 = text.length;
        const parts: string[] = [];
        let end: int32 = 0;
        let match = this._pattern.find(text, 0);
        if (length === 0 && match !== null) {
            return parts;
        }
        while (match !== null && match![0] < length) {
            const found = match!;
            let next: int32 = found[1];
            if (next === end) {
                next++;
            } else {
                parts.push(Texts.part(text, end, found[0]));
                for (let group: int32 = 1; group * 2 < found.length; group++) {
                    parts.push(Texts.group(text, found, group));
                }
                end = next;
            }
            match = next <= length ? this._pattern.find(text, next) : null;
        }
        parts.push(Texts.part(text, end, length));
        return parts;
    }
}
