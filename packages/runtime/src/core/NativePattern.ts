/**
 * A compiled regular expression of the platform.
 * @target web
 * @internal
 */
export class NativePattern {
    private readonly _regex: RegExp;

    public constructor(source: string, ignoresCase: boolean) {
        this._regex = new RegExp(source, ignoresCase ? 'gi' : 'g');
    }

    /**
     * The first match from `from` on: its start and end, then the start and end of the first group. Without a group
     * the last two are equal.
     */
    public find(text: string, from: int32): NativeArray<int32> | null {
        this._regex.lastIndex = from;
        const match = this._regex.exec(text);
        if (match === null) {
            return null;
        }
        const start: int32 = match.index;
        const group = match[1] ?? '';
        const groupStart: int32 = start + match[0].indexOf(group);
        return [start, start + match[0].length, groupStart, groupStart + group.length];
    }
}
