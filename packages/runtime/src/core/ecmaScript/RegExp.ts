import { NativePattern } from 'src/core/NativePattern';
import { Texts } from 'src/core/Texts';

/**
 * `RegExp` with the flags `g`, `i`, `m` and `s`. The search is that of the platform.
 * @internal
 */
export class RegExp {
    private readonly _pattern: NativePattern;
    private readonly _isGlobal: boolean;

    public constructor(source: string, flags: string = '') {
        this._pattern = new NativePattern(source, flags);
        this._isGlobal = flags.includes('g');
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
