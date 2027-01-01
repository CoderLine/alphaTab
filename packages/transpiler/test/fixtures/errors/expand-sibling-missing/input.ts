/**
 * @expand
 * @internal
 */
export class Storage<T> {
    public item: T | null = null;
}

/**
 * @expand
 * @internal
 */
export class List<T> extends Storage<T> {}

/** @internal */
export class DoubleList extends List<number> {}
