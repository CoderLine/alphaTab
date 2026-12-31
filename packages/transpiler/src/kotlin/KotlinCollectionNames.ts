import { PrimitiveType } from '../ir/Ir';

/** The signed types a `NativeArray` of unsigned numbers is stored in: `NativeArray<uint8>` is a `ByteArray`. */
export const unsignedStorageTypes: ReadonlyMap<PrimitiveType, PrimitiveType> = new Map([
    [PrimitiveType.Byte, PrimitiveType.SByte],
    [PrimitiveType.UShort, PrimitiveType.Short],
    [PrimitiveType.UInt, PrimitiveType.Int]
]);

/**
 * Names of the specialised Kotlin collections and array tuples (`alphaTab.collections.DoubleList`,
 * `alphaTab.core.IDoubleObjectArrayTuple`, …) for primitive element, key and value types.
 *
 * The Kotlin printer builds the emitted class names from these tables. The collections are in `packages/runtime`, the
 * tuples in `ArrayTuple.kt`.
 */
export class KotlinCollectionNames {
    /**
     * The name part of the specialised collections, `{Elem}List`, `{Key}{Value}Map`,
     * `{Key}ObjectMap<V>` and `Object{Value}Map<K>`, per non-nullable primitive type. Types
     * without an entry use the generic `List<T>` and `Map<K, V>`, or the `Object` variants.
     */
    public static readonly containerTypeNames: ReadonlyMap<PrimitiveType, string> = new Map([
        [PrimitiveType.Bool, 'Boolean'],
        [PrimitiveType.Int, 'Int'],
        [PrimitiveType.Double, 'Double'],
        [PrimitiveType.SByte, 'Byte'],
        [PrimitiveType.Byte, 'UByte'],
        [PrimitiveType.Short, 'Short'],
        [PrimitiveType.UShort, 'UShort'],
        [PrimitiveType.UInt, 'UInt'],
        [PrimitiveType.Float, 'Float']
    ]);

    /**
     * The name part of the two-element array tuples, `{T0}{T1}ArrayTuple`, per primitive type.
     * Types without an entry are written `Object` and become a type argument of the tuple.
     */
    public static readonly tupleTypeNames: ReadonlyMap<PrimitiveType, string> = new Map([
        [PrimitiveType.Bool, 'Boolean'],
        [PrimitiveType.Double, 'Double']
    ]);

    /** The tuples without boxed values, `{T0}{T1}ArrayTuple`. All other ones are `ArrayTuple<T0, T1>`. */
    public static readonly unboxedTuples: ReadonlySet<string> = new Set([
        'ObjectBoolean',
        'ObjectDouble',
        'DoubleObject',
        'DoubleDouble',
        'DoubleBoolean'
    ]);
}
