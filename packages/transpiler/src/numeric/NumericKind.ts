import * as cs from '../ir/Ir';

/**
 * The numeric representation of a value in the emitted C#/Kotlin code.
 *
 * TypeScript has a single `number`; the targets distinguish integer and
 * floating-point types. Every numeric decision of the transpiler (which
 * casts to insert, which literals need a Kotlin `.0`) is a decision about
 * these kinds. `Boolean` and `None` exist so that the conversion step can
 * tell "not a number" apart from "a number of unknown width".
 */
export enum NumericKind {
    /** Not a numeric value (string, object, any, unknown, ...). */
    None = 0,
    /** A `boolean`: never converted by numeric conversions. */
    Boolean = 1,
    /** IEEE double: a TypeScript `number` slot. */
    Double = 2,
    /** 32-bit signed integer: bit-operation results, integer literals. */
    Int32 = 3,
    /** 32-bit unsigned integer: the result of `>>>`. */
    Uint32 = 4,
    /** 64-bit signed integer: a TypeScript `bigint`. */
    Int64 = 5,
    /** An enum value: integer valued, converts to a number only through an explicit cast. */
    Enum = 6,
    /** Signed 8-bit integer: an `int8` slot (C# `sbyte`, Kotlin `Byte`). */
    Int8 = 7,
    /** Unsigned 8-bit integer: a `uint8` slot (C# `byte`, Kotlin `UByte`). */
    Uint8 = 8,
    /** Signed 16-bit integer: an `int16` slot (C# `short`, Kotlin `Short`). */
    Int16 = 9,
    /** Unsigned 16-bit integer: a `uint16` slot (C# `ushort`, Kotlin `UShort`). */
    Uint16 = 10,
    /** IEEE single: a `float32` slot (C# `float`, Kotlin `Float`). */
    Float32 = 11
}

/**
 * Whether values of `kind` compute as 32-bit integers on both targets: `int32`, `uint32` and the
 * 8- and 16-bit types, which C# and Kotlin promote to `int` in arithmetic.
 */
export function isInt32Family(kind: NumericKind): boolean {
    return kind === NumericKind.Int32 || kind === NumericKind.Uint32 || isNarrowInteger(kind);
}

/** The 8- and 16-bit integer kinds: storage types that compute as `int32`. */
export function isNarrowInteger(kind: NumericKind): boolean {
    return (
        kind === NumericKind.Int8 ||
        kind === NumericKind.Uint8 ||
        kind === NumericKind.Int16 ||
        kind === NumericKind.Uint16
    );
}

/** The unsigned integer kinds: `uint8`, `uint16`, `uint32`. */
export function isUnsignedInteger(kind: NumericKind): boolean {
    return kind === NumericKind.Uint8 || kind === NumericKind.Uint16 || kind === NumericKind.Uint32;
}

/** The bit width of an integer family kind (8, 16 or 32); 0 for other kinds. */
export function integerWidth(kind: NumericKind): number {
    switch (kind) {
        case NumericKind.Int8:
        case NumericKind.Uint8:
            return 8;
        case NumericKind.Int16:
        case NumericKind.Uint16:
            return 16;
        case NumericKind.Int32:
        case NumericKind.Uint32:
            return 32;
        default:
            return 0;
    }
}

/** The IR primitive type a declaration of `kind` is emitted as, or `null` if the kind has none. */
export function primitiveTypeOfKind(kind: NumericKind): cs.PrimitiveType | null {
    switch (kind) {
        case NumericKind.Double:
            return cs.PrimitiveType.Double;
        case NumericKind.Int32:
            return cs.PrimitiveType.Int;
        case NumericKind.Int64:
            return cs.PrimitiveType.Long;
        case NumericKind.Boolean:
            return cs.PrimitiveType.Bool;
        case NumericKind.Int8:
            return cs.PrimitiveType.SByte;
        case NumericKind.Uint8:
            return cs.PrimitiveType.Byte;
        case NumericKind.Int16:
            return cs.PrimitiveType.Short;
        case NumericKind.Uint16:
            return cs.PrimitiveType.UShort;
        case NumericKind.Uint32:
            return cs.PrimitiveType.UInt;
        case NumericKind.Float32:
            return cs.PrimitiveType.Float;
        default:
            return null;
    }
}

/** The kind an IR primitive type holds; `None` for non-numeric primitives. */
export function kindOfPrimitiveType(type: cs.PrimitiveType): NumericKind {
    switch (type) {
        case cs.PrimitiveType.Double:
            return NumericKind.Double;
        case cs.PrimitiveType.Int:
            return NumericKind.Int32;
        case cs.PrimitiveType.Long:
            return NumericKind.Int64;
        case cs.PrimitiveType.Bool:
            return NumericKind.Boolean;
        case cs.PrimitiveType.SByte:
            return NumericKind.Int8;
        case cs.PrimitiveType.Byte:
            return NumericKind.Uint8;
        case cs.PrimitiveType.Short:
            return NumericKind.Int16;
        case cs.PrimitiveType.UShort:
            return NumericKind.Uint16;
        case cs.PrimitiveType.UInt:
            return NumericKind.Uint32;
        case cs.PrimitiveType.Float:
            return NumericKind.Float32;
        default:
            return NumericKind.None;
    }
}
