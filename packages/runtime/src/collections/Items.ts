/**
 * What the collections ask the platform about a value of any type. The calls name no type argument, so that a platform
 * can have further versions for its primitive types.
 * @partial
 * @internal
 */
export class Items {
    /**
     * The equality of `===`.
     * @target web
     * @partial
     */
    public static isEqual<T>(a: T, b: T): boolean {
        return a === b;
    }

    /**
     * SameValueZero (7.2.9): as `===`, but `NaN` equals itself.
     * @target web
     * @partial
     */
    public static isSame<T>(a: T, b: T): boolean {
        // biome-ignore lint/suspicious/noSelfCompare: true for NaN only, for any type
        return a === b || (a !== a && b !== b);
    }

    /**
     * Whether a list can contain `undefined`. Not on platforms with a single value for `undefined` and `null`: there it
     * is `null`.
     * @target web
     * @partial
     */
    public static hasUndefined(): boolean {
        return true;
    }

    /**
     * The text of a value as `String(item)` gives it.
     * @target web
     * @partial
     */
    public static toText<T>(item: T): string {
        return String(item);
    }

    /**
     * The texts in one, with `separator` between them.
     * @target web
     * @partial
     */
    public static joinTexts(texts: NativeArray<string>, separator: string): string {
        return Array.from(texts as ArrayLike<string>).join(separator);
    }

    /**
     * An iterator over the items at 0, 1, ... below `count`, which is asked for before each item.
     * @target web
     * @partial
     */
    public static *iterate<T>(count: () => int32, item: (index: int32) => T): Iterator<T> {
        for (let i: int32 = 0; i < count(); i++) {
            yield item(i);
        }
    }
}
