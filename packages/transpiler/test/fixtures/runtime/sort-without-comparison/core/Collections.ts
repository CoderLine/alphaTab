/**
 * @open
 * @public
 */
export class List<T> {
    public sort(_compare: ((a: T, b: T) => number) | null = null): List<T> {
        return this;
    }
}

/** @public */
export class Float32Array {
    public sort(_compare: ((a: number, b: number) => number) | null = null): Float32Array {
        return this;
    }
}
