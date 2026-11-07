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
    Enum = 6
}

/** Whether values of `kind` are 32-bit integers on both targets. */
export function isInt32Family(kind: NumericKind): boolean {
    return kind === NumericKind.Int32 || kind === NumericKind.Uint32;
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
        default:
            return NumericKind.None;
    }
}
