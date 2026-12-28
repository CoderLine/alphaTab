/**
 * A module-local type of a family name is not the global alias (§9.2): `int32` here is a plain
 * `number` and is emitted as `double`.
 * @internal
 */
type int32 = number;

/**
 * @internal
 */
export class ShadowedAlias {
    public value: int32 = 0;

    public twice(x: int32): int32 {
        return x * 2;
    }
}
