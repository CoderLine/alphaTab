/**
 * Family types on the public API (§9.8, §9.10 C1): rejected; internal and private members and
 * internal types are fine.
 * @public
 */
export class PublicApi {
    public count: int32 = 0;
    protected level: uint8 = 0;
    /** @internal */
    public internalCount: int32 = 0;
    private _hidden: int16 = 0;

    public constructor(public size: float32, private _rate: uint32) {}

    public read(index: int32): number {
        return index + this._hidden + this._rate;
    }

    public get length(): uint16 {
        return 0;
    }

    public handlers: Array<(x: int) => void> = [];

    /** @internal */
    public internalRead(index: int32): int32 {
        return index;
    }
}

/**
 * @public
 */
export type PublicCallback = (value: int32) => void;

/**
 * @internal
 */
export class InternalApi {
    public count: int32 = 0;
}
