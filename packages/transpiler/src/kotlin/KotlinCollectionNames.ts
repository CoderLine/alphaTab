import { PrimitiveType } from '../ir/Ir';

/**
 * Names of the specialised Kotlin collections and array tuples (`alphaTab.collections.IntList`,
 * `alphaTab.core.IIntObjectArrayTuple`, …) for primitive element, key and value types.
 *
 * The Kotlin printer builds the emitted class names from these tables, and the Kotlin runtime's
 * collection generator (`packages/kotlin/scripts/generateCollections.ts`) generates the classes
 * from them, so every name the printer can emit has a class.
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
        [PrimitiveType.Int, 'Int'],
        [PrimitiveType.Double, 'Double']
    ]);
}
