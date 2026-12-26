/**
 * Class with a mix of public and @internal members, pinning the
 * transpiler's per-member visibility lowering.
 *
 * @public
 */
export class Mixed {
    public publicField: number = 0;

    /**
     * @internal
     */
    public internalField: number = 0;

    public publicMethod(): number {
        return this.publicField;
    }

    /**
     * @internal
     */
    public internalMethod(): number {
        return this.internalField;
    }

    /**
     * @internal web
     */
    public platformField: number = 0;

    /**
     * @internal web
     */
    public get platformAccessor(): number {
        return this.platformField;
    }

    /**
     * @internal web
     */
    public platformMethod(): number {
        return this.platformField;
    }

    /**
     * @internal web
     */
    protected platformProtectedMethod(): number {
        return this.platformField;
    }
}

/**
 * Type visible in C# and Kotlin only.
 *
 * @public
 * @internal web
 */
export class PlatformOnly {
    public value: number = 0;

    /**
     * @internal
     */
    public internalValue: number = 0;
}

/**
 * Enum visible in C# and Kotlin only.
 *
 * @public
 * @internal web
 */
export enum PlatformOnlyKind {
    First = 0,
    Second = 1
}
