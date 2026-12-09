/**
 * Fields of members that are not visible outside the assembly lower to
 * plain C# fields; the public API and members C# only accepts as
 * properties keep auto-properties.
 */

/**
 * @internal
 */
export interface HasSize {
    width: number;
}

/**
 * @internal
 */
export interface Named {
    name: string;
}

/**
 * @record
 * @internal
 */
export interface Point {
    x: number;
    y: number;
}

/**
 * @public
 */
export class PublicApi {
    public visible: number = 0;
    protected forSubclasses: number = 0;
    public readonly fixed: string = 'a';
    public static shared: number = 0;

    /**
     * @internal
     */
    public internalOnly: number = 0;

    /**
     * @internal
     */
    public static internalShared: number = 0;
}

/**
 * @internal
 */
export class Base {
    public width: number = 0;
    public plain: number = 0;
    public overridden: number = 0;
    protected forSubclasses: number = 0;
    public static readonly limit: number = 4;
    public static readonly table: Int32Array = new Int32Array(4);
}

/**
 * @internal
 */
export class Derived extends Base implements HasSize, Named {
    public name: string = '';
    public override overridden: number = 1;
    public readonly ownReadonly: number;
    public point: Point = { x: 0, y: 0 };

    public constructor() {
        super();
        this.ownReadonly = 2;
    }

    public get computed(): number {
        return this.plain + this.ownReadonly;
    }
}
