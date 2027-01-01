/** @internal */
export class Item {
    public name: string = '';
}

/** @internal */
export class MissingIndexUser {
    private _names: string[] = [];
    private _optional: (string | null)[] = [];
    private _items: Item[] = [];
    private _flags: boolean[] = [];

    public read(index: number, samples: Float32Array, maybe: Item[] | null): string {
        if (this._flags[index] === undefined || samples[index] !== undefined || this._items[index] == null) {
            return this._names[index] ?? 'none';
        }
        this._names[index] ??= 'new';
        // questions about null elements and about a missing list
        const allowed = this._optional[index] ?? maybe?.[index] ?? this._items[index].name;
        return (this._items[index] as Item)?.name + (allowed as string);
    }
}
