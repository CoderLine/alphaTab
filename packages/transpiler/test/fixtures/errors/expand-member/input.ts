/**
 * @expand
 * @internal
 */
export abstract class Storage<T> {
    public item: T | null = null;

    public power(): number {
        return 2 ** 3;
    }
}

/** @internal */
export class DoubleStorage extends Storage<number> {
    public own(): number {
        return 3 ** 3;
    }
}

/** @internal */
export class IntStorage extends Storage<int32> {}
