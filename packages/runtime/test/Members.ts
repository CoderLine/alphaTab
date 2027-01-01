/**
 * The type check that our classes offer every member of the browser's classes, for the `lib` of our sources: lists,
 * maps, sets, typed arrays and buffers, `String`, `Number`, `RegExp`, `JSON`, `TextDecoder`, `TextEncoder` and
 * `console`. Members that are missing on purpose, or written by hand, stand in the lists below. Each
 * member must accept the same numbers of arguments, and static members are compared too. A gap is an error at the
 * constant of the class: `Type 'true' is not assignable to type '"flat"'`.
 */
import type { ArrayBuffer as OwnArrayBuffer } from 'src/core/ecmaScript/ArrayBuffer';
import type { DataView as OwnDataView } from 'src/core/ecmaScript/DataView';
import type { Int16Array as OwnInt16Array } from 'src/core/ecmaScript/TypedArray';
import type { JSON as OwnJson } from 'src/core/ecmaScript/JSON';
import type { RegExp as OwnRegExp } from 'src/core/ecmaScript/RegExp';
import type { TextDecoder as OwnTextDecoder } from 'src/core/ecmaScript/TextDecoder';
import type { TextEncoder as OwnTextEncoder } from 'src/core/ecmaScript/TextEncoder';
import type { Console as OwnConsole } from 'src/core/Console';
import type { List, Lists } from 'src/collections/List';
import type { Map as OwnMap } from 'src/collections/Map';
import type { Numbers } from 'src/core/Numbers';
import type { Set as OwnSet } from 'src/core/ecmaScript/Set';
import type { Texts } from 'src/core/Texts';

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

/** `Texts` and `Numbers` have static methods, whose first parameter is the text or number. */
type Methods<Own> = {
    [K in keyof Own]: Own[K] extends (self: any, ...args: infer A) => infer R ? (...args: A) => R : Own[K];
};

/** Not supported: nobody uses these members, so C# and Kotlin do not have them. */
type NotSupported = {
    string:
        | ('codePointAt' | 'concat' | 'match' | 'matchAll' | 'normalize' | 'padEnd' | 'search' | 'slice')
        | ('toLocaleLowerCase' | 'toLocaleUpperCase')
        | ('anchor' | 'big' | 'blink' | 'bold' | 'fixed' | 'fontcolor' | 'fontsize' | 'italics' | 'link' | 'small')
        | ('strike' | 'sub' | 'sup');
    stringStatic: 'raw';
    number: 'toExponential' | 'toLocaleString' | 'toPrecision';
    numberStatic: 'EPSILON' | 'isSafeInteger';
    regExp:
        | ('compile' | 'dotAll' | 'flags' | 'global' | 'hasIndices' | 'ignoreCase' | 'lastIndex' | 'multiline')
        | ('source' | 'sticky' | 'unicode');
    json: 'parse';
    textDecoder: 'encoding' | 'fatal' | 'ignoreBOM';
    textEncoder: 'encodeInto' | 'encoding';
    console:
        | ('Console' | 'assert' | 'clear' | 'count' | 'countReset' | 'dir' | 'dirxml' | 'group' | 'groupCollapsed' | 'groupEnd')
        | ('profile' | 'profileEnd' | 'table' | 'time' | 'timeEnd' | 'timeLog' | 'timeStamp' | 'trace');
};

/** Not supported: the last parameter, for example the limit of `split`. */
type NotSupportedParameter = {
    string: 'endsWith' | 'includes' | 'padStart' | 'split' | 'startsWith';
    json: 'stringify';
    textDecoder: 'decode';
    textEncoder: 'encode';
};

/** Written by hand in C# and Kotlin, or the member of the platform. */
type ByPlatform = {
    string: 'lastIndexOf' | 'length' | 'localeCompare' | 'toLowerCase' | 'toString' | 'toUpperCase' | 'valueOf';
    /** Any number of codes, with `Texts` for each. */
    stringStatic: 'fromCharCode' | 'fromCodePoint' | 'prototype';
    /** {@link Numbers.toText} and {@link Numbers.toRadix} are `toString`. */
    number: 'toFixed' | 'toString' | 'valueOf';
    numberStatic:
        | ('MAX_SAFE_INTEGER' | 'MAX_VALUE' | 'MIN_SAFE_INTEGER' | 'MIN_VALUE' | 'NEGATIVE_INFINITY' | 'NaN')
        | ('POSITIVE_INFINITY' | 'isFinite' | 'isInteger' | 'isNaN' | 'prototype');
};

/** `trimRight` is printed as `trimEnd`, and in C# `trimLeft` as `trimStart`. */
type OldNames = 'trimLeft' | 'trimRight';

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

type StringExceptions = NotSupported['string'] | NotSupportedParameter['string'] | ByPlatform['string'] | OldNames;
export const text: Offers<Methods<typeof Texts>, string, StringExceptions> = true;
export const textStatic: Offers<
    typeof Texts,
    StringConstructor,
    NotSupported['stringStatic'] | ByPlatform['stringStatic']
> = true;
export const number: Offers<Methods<typeof Numbers>, number, NotSupported['number'] | ByPlatform['number']> = true;
export const numberStatic: Offers<
    typeof Numbers,
    NumberConstructor,
    NotSupported['numberStatic'] | ByPlatform['numberStatic']
> = true;
export const regExp: Offers<OwnRegExp, RegExp, NotSupported['regExp']> = true;
export const json: Offers<typeof OwnJson, JSON, NotSupported['json'] | NotSupportedParameter['json']> = true;
export const textDecoder: Offers<
    OwnTextDecoder,
    TextDecoder,
    NotSupported['textDecoder'] | NotSupportedParameter['textDecoder']
> = true;
export const textEncoder: Offers<
    OwnTextEncoder,
    TextEncoder,
    NotSupported['textEncoder'] | NotSupportedParameter['textEncoder']
> = true;
export const consoleOutput: Offers<OwnConsole, Console, NotSupported['console']> = true;
