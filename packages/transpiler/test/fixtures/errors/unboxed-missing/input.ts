/**
 * @expand
 * @internal
 */
export class List<T> {
    public item: T | null = null;
}

/** @target kotlin
 * @internal */
export class DoubleList extends List<number> {}

/** @internal */
export class User {
    public numbers: List<number> = new List<number>();
    public shorts: List<int16> = new List<int16>();
    public ints: int32[] = [];
}
