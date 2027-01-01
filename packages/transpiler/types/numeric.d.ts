// Global numeric type aliases understood by the C#/Kotlin transpiler.
// A script file (no import/export): the aliases are global and must be declared
// exactly once per program, so the file is listed in the tsconfig `include`s.
// For TypeScript and JavaScript every alias is `number`; the transpiler emits the
// matching C#/Kotlin type (see packages/transpiler/docs/SYNTAX.md, "Integer types").

/**
 * Signed 8-bit integer: C# `sbyte`, Kotlin `Byte`.
 * @internal
 */
type int8 = number;

/**
 * Unsigned 8-bit integer: C# `byte`, Kotlin `UByte`.
 * @internal
 */
type uint8 = number;

/**
 * Signed 16-bit integer: C# `short`, Kotlin `Short`.
 * @internal
 */
type int16 = number;

/**
 * Unsigned 16-bit integer: C# `ushort`, Kotlin `UShort`.
 * @internal
 */
type uint16 = number;

/**
 * Signed 32-bit integer: C# `int`, Kotlin `Int`.
 * @internal
 */
type int32 = number;

/**
 * Signed 32-bit integer, the same type as {@link int32}.
 * @internal
 */
type int = number;

/**
 * Unsigned 32-bit integer: C# `uint`, Kotlin `UInt`.
 * @internal
 */
type uint32 = number;

/**
 * IEEE single-precision float: C# `float`, Kotlin `Float`.
 * @internal
 */
type float32 = number;

/**
 * Kotlin only: `UnsignedArray<uint8>` is a `UByteArray`, `uint16` and `uint32` in the same way. They stand in the
 * public API of 1.x.
 * @internal
 */
interface UnsignedArray<T> {
    readonly length: int32;
    [index: number]: T;
}
