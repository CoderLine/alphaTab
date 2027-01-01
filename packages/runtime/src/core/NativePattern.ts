/**
 * A compiled regular expression of the platform.
 * @target web
 * @internal
 */
export class NativePattern {
    private static readonly _kept: Map<string, NativePattern> = new Map<string, NativePattern>();

    private readonly _regex: RegExp;

    public constructor(source: string, ignoresCase: boolean) {
        this._regex = new RegExp(source, ignoresCase ? 'dgi' : 'dg');
    }

    /** The pattern of `key`, which is created once. Can be called from several threads. */
    public static keep(key: string, create: () => NativePattern): NativePattern {
        const pattern = NativePattern._kept.get(key) ?? create();
        NativePattern._kept.set(key, pattern);
        return pattern;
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
