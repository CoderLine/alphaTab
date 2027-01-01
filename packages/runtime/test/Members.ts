/**
 * The type check that our classes offer every member of the browser's classes, for the `lib` of our sources. Each
 * member must accept the same numbers of arguments, and static members are compared too. A gap is an error at the
 * constant of the class: `Type 'true' is not assignable to type '"flat"'`.
 */
import type { ArrayBuffer as OwnArrayBuffer } from 'src/core/ecmaScript/ArrayBuffer';
import type { DataView as OwnDataView } from 'src/core/ecmaScript/DataView';
import type { Int16Array as OwnInt16Array } from 'src/core/ecmaScript/TypedArray';
import type { List, Lists } from 'src/collections/List';
import type { Map as OwnMap } from 'src/collections/Map';
import type { Set as OwnSet } from 'src/core/ecmaScript/Set';

/** The argument counts of one signature, without the value for `this` behind a callback. `number` stands for a rest. */
type CountsOf<Args extends any[]> = Args extends [(...args: any[]) => any, any?]
    ? 1 extends Args['length']
        ? 1
        : 2
    : Args['length'];

/** The argument counts of up to four overloads. */
type Counts<F> = F extends {
    (...args: infer A): any;
    (...args: infer B): any;
    (...args: infer C): any;
    (...args: infer D): any;
}
    ? CountsOf<A> | CountsOf<B> | CountsOf<C> | CountsOf<D>
    : never;

type IsOffered<Browser, Own> = Browser extends (...args: any[]) => any
    ? [Counts<Browser>] extends [Counts<Own>]
        ? true
        : false
    : true;

/** `true`, or the names of the members that are missing or do not take the same arguments. */
type Offers<Own, Browser, Exceptions extends string> = {
    [K in Exclude<keyof Browser, symbol | number | Exceptions>]: K extends keyof Own
        ? IsOffered<Browser[K], Own[K]> extends true
            ? never
            : K
        : K;
} extends infer Gaps
    ? [Gaps[keyof Gaps]] extends [never]
        ? true
        : Gaps[keyof Gaps]
    : never;

/** Without an initial value the transpiler calls {@link List.reduceFromFirst} and {@link List.reduceRightFromLast}. */
type Reduce = 'reduce' | 'reduceRight';

export const list: Offers<List<string>, Array<string>, Reduce | 'flat' | 'toLocaleString'> = true;
/** `isArray` is a question about a type, which the transpiler answers. `from` takes no conversion. */
export const listStatic: Offers<typeof Lists, ArrayConstructor, 'from' | 'isArray' | 'prototype'> = true;
export const map: Offers<OwnMap<string, string>, Map<string, string>, never> = true;
export const set: Offers<OwnSet<string>, Set<string>, never> = true;
/** `BYTES_PER_ELEMENT` is only a static member here. */
export const typedArray: Offers<
    OwnInt16Array,
    Int16Array,
    Reduce | 'BYTES_PER_ELEMENT' | 'toLocaleString' | 'valueOf'
> = true;
export const typedArrayStatic: Offers<typeof OwnInt16Array, Int16ArrayConstructor, 'from' | 'of' | 'prototype'> = true;
/** Buffers have a fixed length. */
export const arrayBuffer: Offers<
    OwnArrayBuffer,
    ArrayBuffer,
    'maxByteLength' | 'resizable' | 'resize' | 'transferToFixedLength'
> = true;
export const arrayBufferStatic: Offers<typeof OwnArrayBuffer, ArrayBufferConstructor, 'isView' | 'prototype'> = true;
export const dataView: Offers<
    OwnDataView,
    DataView,
    'getBigInt64' | 'getBigUint64' | 'getFloat16' | 'setBigInt64' | 'setBigUint64' | 'setFloat16'
> = true;
