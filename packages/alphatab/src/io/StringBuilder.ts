/**
 * Builds a string from many appended parts. C# and Kotlin provide their own implementation backed by
 * their `StringBuilder`, where repeated string concatenation copies the whole string on every append.
 * @target web
 * @internal
 */
export class StringBuilder {
    private _value: string = '';

    /**
     * The number of UTF-16 code units appended since the creation or the last {@link clear}.
     */
    public get length(): number {
        return this._value.length;
    }

    public append(value: string): void {
        this._value += value;
    }

    public clear(): void {
        this._value = '';
    }

    public toString(): string {
        return this._value;
    }
}
