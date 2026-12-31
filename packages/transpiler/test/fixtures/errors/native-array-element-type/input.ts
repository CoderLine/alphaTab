/** @internal */
export class NativeArrays {
    /** @target web */
    public static create<T>(count: int32): NativeArray<T> {
        return new Array<number>(count).fill(0) as unknown as NativeArray<T>;
    }
}

/** @internal */
export class User {
    public create(): NativeArray<int32> {
        return NativeArrays.create(4);
    }
}
