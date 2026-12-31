/** @public */
export class Samples {
    private _items: number[] = [];
    private readonly _start: int32 = 0;
    private _name: string = '';
    /** @internal */
    public count: int32 = 0;
    public label: string = '';

    /**
     * @inline
     * @internal
     */
    public getAt(index: int32): number {
        return index < this.count ? this._items[this._start + index] : this.other();
    }

    /**
     * @inline
     * @internal
     */
    public describe(): string {
        return this.label;
    }

    /** @internal */
    public other(): number {
        return this._name.length;
    }
}
