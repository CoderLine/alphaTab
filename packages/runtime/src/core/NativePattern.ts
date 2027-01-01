/**
 * A compiled regular expression of the platform, which reads the source and the flags `i`, `m` and `s` its own way.
 * In C# and Kotlin it is compiled once.
 * @target web
 * @internal
 */
export class NativePattern {
    private readonly _regex: RegExp;

    public constructor(source: string, flags: string) {
        this._regex = new RegExp(source, `dg${flags.replace('g', '')}`);
    }

    /**
     * The first match from `from` on: its start and end, then those of all groups. Both are -1 for a group without a
     * match.
     */
    public find(text: string, from: int32): NativeArray<int32> | null {
        this._regex.lastIndex = from;
        const match = this._regex.exec(text);
        return match === null ? null : match.indices!.flatMap(range => range ?? [-1, -1]);
    }
}
