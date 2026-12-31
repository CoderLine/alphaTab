/**
 * @partial
 * @internal
 */
export class NativeArrays {
    /** @target web */
    public static create<T>(count: int32): NativeArray<T> {
        return new Array<number>(count).fill(0) as unknown as NativeArray<T>;
    }

    /**
     * @target web
     * @partial
     */
    public static fill<T>(target: NativeArray<T>, value: T, from: int32, to: int32): void {
        (target as unknown as T[]).fill(value, from, to);
    }
}

/** @internal */
export class NativeArrayUser<T> {
    private _items: NativeArray<T> = NativeArrays.create<T>(4);
    private _floats: NativeArray<float32>;
    private _spare: NativeArray<uint8> | null = null;

    public constructor(size: number) {
        this._floats = NativeArrays.create<float32>(Math.trunc(size) as int32);
    }

    public set(index: int32, item: T): T {
        this._items[index] = item;
        return this._items[index];
    }

    public sum(): number {
        const floats = this._floats;
        let sum = 0;
        for (let i: int32 = 0; i < floats.length; i++) {
            sum += floats[i];
        }
        return sum;
    }

    public clear(): void {
        NativeArrays.fill<float32>(this._floats, 0, 0, this._floats.length);
        this._spare = NativeArrays.create<uint8>(2);
        this._spare[0] = 200;
    }

    public release(): void {
        this._items = NativeArrays.create<T>(0);
        this._floats = NativeArrays.create<float32>(0);
    }

    public kinds(): number {
        const ints: NativeArray<int32> = NativeArrays.create<int32>(1);
        const shorts = NativeArrays.create<int16>(2);
        const doubles = NativeArrays.create<number>(3);
        const flags = NativeArrays.create<boolean>(4);
        const names = NativeArrays.create<string>(5);
        return ints.length + shorts.length + doubles.length + flags.length + names.length;
    }
}
