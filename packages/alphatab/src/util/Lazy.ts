/**
 * @internal
 */
export class Lazy<T extends object> {
    private readonly _factory: () => T;
    private _value: T | null = null;

    public constructor(factory: () => T) {
        this._factory = factory;
    }

    public get value(): T {
        if (this._value === null) {
            this._value = this._factory();
        }
        return this._value!;
    }

    public reset(): void {
        this._value = null;
    }
}
