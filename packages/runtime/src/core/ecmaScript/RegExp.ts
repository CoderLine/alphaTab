import { NativePattern } from 'src/core/NativePattern';
import { Texts } from 'src/core/Texts';

/**
 * `RegExp` with the flags `g` and `i`, for patterns that never match an empty text. The search is that of the platform.
 * @internal
 */
export class RegExp {
    private readonly _pattern: NativePattern;
    private readonly _isGlobal: boolean;

    public constructor(source: string, flags: string = '') {
        this._pattern = new NativePattern(source, flags.includes('i'));
        this._isGlobal = flags.includes('g');
    }

    /** Whether there is a match. The search always begins at the start, also with the flag `g`. */
    public test(text: string): boolean {
        return this._pattern.find(text, 0) !== null;
    }

    /** The first match. */
    public exec(text: string): string | null {
        const match = this._pattern.find(text, 0);
        return match === null ? null : Texts.part(text, match![0], match![1]);
    }

    /**
     * `text.replace(pattern, replacer)`
     * @param replacer gets the match and the text of the first group.
     * @used
     */
    public replace(text: string, replacer: (match: string, group: string) => string): string {
        const parts: string[] = [];
        let end: int32 = 0;
        let match = this._next(text, 0);
        while (match !== null) {
            const found = match!;
            parts.push(Texts.part(text, end, found[0]));
            parts.push(replacer(Texts.part(text, found[0], found[1]), Texts.part(text, found[2], found[3])));
            end = found[1];
            match = this._isGlobal ? this._next(text, end) : null;
        }
        parts.push(Texts.part(text, end, text.length));
        return parts.join('');
    }

    /**
     * `text.split(pattern)`
     * @used
     */
    public split(text: string): string[] {
        const parts: string[] = [];
        let end: int32 = 0;
        let match = this._next(text, 0);
        while (match !== null) {
            parts.push(Texts.part(text, end, match![0]));
            end = match![1];
            match = this._next(text, end);
        }
        parts.push(Texts.part(text, end, text.length));
        return parts;
    }

    private _next(text: string, from: int32): NativeArray<int32> | null {
        const match = this._pattern.find(text, from);
        if (match !== null && match![0] === match![1]) {
            throw new RangeError('A pattern must not match an empty text');
        }
        return match;
    }
}
