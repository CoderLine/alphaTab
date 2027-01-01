# Transpiler syntax and runtime support reference

Cross-check this document before writing TypeScript that will be transpiled to C# and/or Kotlin.

**Status values:** `✅ yes` · `⚠️ partial` · `❌ no`

---

## Top-level declarations

| Construct | Status | Notes |
|-----------|--------|-------|
| `class` (concrete, abstract) | ✅ yes | Fields, methods, constructors, `extends`, `implements`; generic type parameters with optional constraints |
| `@expand` tag on a generic class | ✅ yes | Its members are copied into every derived class, see [`RUNTIME.md`](RUNTIME.md) |
| `interface` | ✅ yes | Extends multiple interfaces; generic type parameters |
| `enum` (numeric) | ✅ yes | Members may have explicit numeric initialisers. For an unknown name, `Enum[name as keyof typeof Enum]` is an error at run time in C# and Kotlin, unless the result goes to a type with `undefined` or `null` or to `??` |
| `enum` (string-initialised members) | ❌ no | Transformer passes string initialisers through unguarded → invalid C#/Kotlin. Use numeric enums only. |
| `type` alias — function shape | ✅ yes | Emitted as a delegate |
| `type` alias — `T \| null` / `T \| undefined` | ✅ yes | Emitted as nullable `T` |
| `type` alias — `@discriminated` union | ✅ yes | Base interface + one class per member with discriminator field; member properties honour `@target` |
| `type` alias — union of distinct non-null types | ⚠️ partial | Collapses to `object` with warning. Workaround: common base class/interface or `@discriminated`. |
| `type` alias — intersection (`T & U`) | ⚠️ partial | `T & {}` (NonNullable) works; multiple distinct operands → `object` |
| `type` alias — inline type literal (`{ a: number }`) | ❌ no | `Unsupported internal type of kind TypeLiteral`. Workaround: named class/interface. |
| `import` declaration | ✅ yes | Consumed for symbol resolution; not emitted |
| `export default class/interface/enum` | ✅ yes | Becomes the namespace member; `@public` JsDoc overrides visibility |
| `@public` + `@internal web` on a type | ✅ yes | Public in C# and Kotlin, internal on the web: the transpiler ignores `@internal web`, `stripInternal` removes the type from the `.d.ts`. The type must not be exported from `alphaTab.core.ts`. |
| Named export in the same file | ✅ yes | Added as sibling in the same namespace |
| Global variable declaration | ❌ no | `Global statements in modules are not yet supported`. Workaround: wrap in a static class. |
| Global function declaration | ❌ no | Same error as global variable. Workaround: static method on a class. |
| Namespace / module merging | ❌ no | Workaround: flat file-per-class layout |

---

## Class members

| Construct | Status | Notes |
|-----------|--------|-------|
| Property (`public`/`protected`/`private`, `readonly`, `static`, initialiser) | ✅ yes | `readonly` honoured; `static readonly` → `const` candidate |
| Property accessor pair (`get` + `set`) | ✅ yes | C# property / Kotlin `var` |
| Get-only accessor | ✅ yes | C# computed property / Kotlin `val` |
| Method (`public`/`protected`/`private`, `static`, `abstract`, `override`) | ✅ yes | Generic type parameters supported |
| Constructor | ✅ yes | Parameters with optional defaults; calls `super()` |
| `async` method | ✅ yes | `Task<T>` / Kotlin `suspend fun` |
| Generator method (`function*` / `yield`) | ✅ yes | `IEnumerator<T>` / Kotlin `Iterator<T>` |
| Generator `TReturn` type parameter | ⚠️ partial | `yield` works; return type collapses to `IEnumerator<TYield>` |
| `@partial` tag | ✅ yes | `partial class` in C# / `Partials` companion in Kotlin |
| `@target csharp` / `@target kotlin` / `/*@target web*/` | ✅ yes | Conditionally skips emit on the non-matching target |
| `@internal` tag | ✅ yes | Internal in C# and Kotlin, `stripInternal` removes the member from the `.d.ts` |
| `@internal web` tag | ✅ yes | Internal on the web only: the modifier decides in C# and Kotlin, `stripInternal` removes the member from the `.d.ts` |
| `@delegated` tag | ✅ yes | Member body delegated to a per-target hand-written partial |
| `@lateinit` tag (Kotlin only) | ✅ yes | Property emitted as `lateinit var` |
| `@constructs` tag on a static method | ✅ yes | Emitted as a constructor, see [`RUNTIME.md`](RUNTIME.md) |
| `@inline` tag on a method | ✅ yes | `AggressiveInlining` / Kotlin `inline`, see [`RUNTIME.md`](RUNTIME.md) |
| Index signature (`[index: number]: T`) | ⚠️ partial | Index operators on the methods `getAt` and `setAt` of the class, see [`RUNTIME.md`](RUNTIME.md) |

---

## Statements

| Construct | Status | Notes |
|-----------|--------|-------|
| Block `{ }` | ✅ yes | |
| `var` declaration | ✅ yes | Maps to mutable binding |
| `let` declaration | ✅ yes | Maps to mutable binding |
| `const` declaration | ✅ yes | Maps to mutable binding; does not produce a `readonly` member |
| Array destructuring in variable declaration | ✅ yes | `const [a, b] = expr` → tuple deconstruct |
| Object destructuring in variable declaration | ❌ no | Workaround: temporary variable + explicit property access |
| Rest/spread destructuring | ❌ no | Workaround: manual decomposition. Spread in call args (`...args`) is supported. |
| `if` / `else` | ✅ yes | |
| `do…while` loop | ✅ yes | |
| `while` loop | ✅ yes | |
| `for` loop (C-style) | ✅ yes | |
| `for…of` loop | ✅ yes | Arrays and iterables; initialiser may be a new variable or existing variable |
| `for…of` with destructuring initialiser | ⚠️ partial | `for (const [key, value] of map)` and other tuples. No object destructuring: read the properties inside the loop body |
| `for…in` loop | ✅ yes | Over object keys; emitted as `foreach` over keys |
| `switch` / `case` / `default` | ✅ yes | Implicit fallthrough preserved (may require explicit `goto case` in C#) |
| `break` (unlabelled) | ✅ yes | |
| `continue` (unlabelled) | ✅ yes | |
| `break <label>` | ❌ no | Workaround: boolean flag or extracted function |
| `continue <label>` | ❌ no | Workaround: boolean flag or extracted function |
| Labelled statement | ❌ no | Workaround: boolean flag or extracted function |
| `return` | ✅ yes | |
| `throw` | ✅ yes | |
| `try` / `catch` / `finally` | ✅ yes | |
| `with` statement | ❌ no | Workaround: explicit property access |
| `debugger` statement | ✅ yes | Silently dropped |
| Empty statement | ✅ yes | Silently dropped |
| Local function declaration inside a method | ✅ yes | Emitted as a local lambda |

---

## Expressions

| Construct | Status | Notes |
|-----------|--------|-------|
| Numeric literal (int, float, `0x`/`0b`/`0o`) | ✅ yes | |
| `bigint` literal (`123n`) | ✅ yes | Emitted as `long` cast |
| String literal | ✅ yes | |
| Template literal (interpolated string) | ✅ yes | |
| Tagged template expression | ❌ no | Workaround: regular function call |
| Boolean literal | ✅ yes | |
| `null` | ✅ yes | |
| `this` | ✅ yes | |
| `super` | ✅ yes | |
| Identifier | ✅ yes | |
| Parenthesised expression | ✅ yes | |
| Unary prefix (`!`, `~`, `-`, `+`) | ✅ yes | |
| Prefix increment / decrement (`++x`, `--x`) | ✅ yes | |
| Postfix increment / decrement (`x++`, `x--`) | ✅ yes | |
| Binary arithmetic (`+`, `-`, `*`, `/`, `%`) | ✅ yes | `number + string` coerces via `toInvariantString` |
| Bitwise operators (`&`, `\|`, `^`, `~`) | ✅ yes | Integer-range wrapping applied |
| Shift operators (`<<`, `>>`, `>>>`) | ✅ yes | `>>>` maps to `>>` |
| Logical AND (`&&`) | ✅ yes | |
| Logical OR (`\|\|`) | ✅ yes | |
| Nullish coalescing (`??`) | ✅ yes | |
| Compound assignment (all TS compound ops incl. `??=`, `\|\|=`, `&&=`) | ✅ yes | Bitwise compound ops decomposed into full expression |
| Comparison (`<`, `<=`, `>`, `>=`) | ✅ yes | |
| Equality (`==`, `===`) | ✅ yes | Both map to `==` |
| Inequality (`!=`, `!==`) | ✅ yes | Both map to `!=` |
| `instanceof` | ✅ yes | Emitted as `is` expression |
| `in` | ✅ yes | Emitted as `TypeHelper.In` |
| Conditional (`? :`) | ✅ yes | |
| Assignment (`=`) | ✅ yes | |
| Property access (`a.b`) | ✅ yes | |
| Optional chaining property access (`a?.b`) | ✅ yes | `?.` / null-conditional in both targets |
| Optional chaining index access (`a?.[i]`) | ✅ yes | |
| Optional chaining call (`a?.()`) | ✅ yes | |
| Non-null assertion (`a!`) | ✅ yes | Stripped at IR level; no runtime effect |
| `as` cast / `<Type>` type assertion | ✅ yes | Emitted as cast expression |
| `undefined as unknown as T` | ✅ yes | The default value of `T`: `default(T)` in C#; 0, `false` or `null` in Kotlin. `undefined as T` works too, but not in an `@expand` class, where TypeScript refuses `undefined as number`. `return undefined;` is enough in C# if the method returns `T \| undefined` |
| Element / index access (`a[i]`) | ✅ yes | Array/TypedArray indices cast to `int` |
| Asking for an element that does not exist (`a[i] ?? x`, `a[i] ??= x`, `a[i]?.y`, `a[i] === undefined`) | ❌ no | An error, because reading such an index throws in C# and Kotlin. Supported if the elements themselves can be `null`. Workaround: compare the index with the length first |
| Dynamic tuple index access (`tuple[expr]`) | ⚠️ partial | Numeric literal index → member access; non-literal index → error |
| Call expression | ✅ yes | |
| Optional-chain call | ✅ yes | |
| `new` expression | ✅ yes | Typed-array and collection constructors specially handled |
| Arrow function (`=>`) | ✅ yes | Block or expression body |
| Function expression | ✅ yes | Named or anonymous |
| Array literal `[…]` | ✅ yes | Emitted as list/array creation; tuple context detected |
| Object literal | ✅ yes | Object initialiser; `@record` promotes to `IRecord` class |
| `set` accessor on object literal | ❌ no | Error: `Set accessor declarations in object literals not supported` |
| Array destructuring assignment (`[a, b] = expr`) | ✅ yes | Tuple deconstruct assignment |
| Object destructuring assignment | ❌ no | Workaround: temporary variable + explicit property access |
| Nested / rest tuple deconstruction | ❌ no | Error: `Unsupported tuple destruction` |
| Spread in call args (`...args`) | ✅ yes | |
| `yield` | ✅ yes | |
| `yield*` | ✅ yes | |
| `await` | ✅ yes | |
| `typeof` | ✅ yes | Emitted as `typeof(T)` |
| `delete` | ❌ no | Workaround: assign `null`/`undefined` or use `Map.delete` |
| `void` | ❌ no | Workaround: drop the expression or restructure |
| Class expression (`const C = class { … }`) | ❌ no | Workaround: named class declaration |
| JSX / JsxExpression | ❌ no | Transpiler targets C#/Kotlin only |

---

## Integer types (numeric family)

`types/numeric.d.ts` declares global aliases of `number`. TypeScript and JavaScript see plain numbers (the JS bundle is unchanged); the transpiler emits them as real C#/Kotlin types. The checker resolves the aliases to `number`, so the transpiler reads the written type node and accepts only the global alias (a module-local `type int32 = number` is a plain `number`). The file is listed in `tsconfig.base.json` `include` and in every tsconfig that overrides `include` and compiles alphaTab or alphaSynth sources.

| TS type | C# | Kotlin | Kind in arithmetic |
|---|---|---|---|
| `int8` | `sbyte` | `Byte` | `int32` |
| `uint8` | `byte` | `UByte` | `int32` |
| `int16` | `short` | `Short` | `int32` |
| `uint16` | `ushort` | `UShort` | `int32` |
| `int32` / `int` | `int` | `Int` | `int32` |
| `uint32` | `uint` | `UInt` | `uint32` |
| `float32` | `float` | `Float` | `double` |

Allowed on fields, parameters, returns and locals, in callback signatures and with `| null`. As type arguments of lists and maps they need a class for the combination in `packages/runtime`, see [`RUNTIME.md`](RUNTIME.md#classes-without-boxing-for-kotlin). There are only classes for `number` and `boolean`: `int32[]`, `Array<uint8>` and `Map<int32, string>` are errors. Use `number[]` or an `Int32Array`. `Array<int32 | null>` needs no class, its elements are objects in Kotlin. Unannotated locals stay `number`, except `for` loop counters (below) and collections: a local initialized with a family collection takes its written element type, from `NativeArrays.create<int32>(n)` or `new Array<int32 | null>(n)`, from another family collection (`const c = this.counts`), and from `slice`/`filter` of one. The tuples of a `[int32, string]` slot are `ArrayTuple<int, string>` / `ArrayTuple<Int, String>`. In alphaTab's library sources a family type on a public or protected member is an error (internal-only in 1.x); alphaSynth's source roots, the shared runtime and test files are exempt. The tooling dts plugin rejects a published `.d.ts` that names one.

Code is written as in C#: where C# needs a cast, the TypeScript writes `x as T`.

**Loop counters.** A `for` loop counter without a written type is an `int32` (`for (int i = 0; …)` / `var i: Int = 0`) when all of these hold:
- it is declared with `let` in the loop's initializer, and its initializer is an `int32` value: an integer literal, an `int32` or narrow family value, a bit operation (`x | 0`), or `int32` arithmetic (`i + 1` of an outer counter);
- it is written only by the loop's incrementor, through `i++`, `i--`, `++i`, `--i`, `i += e` or `i -= e` with `e` an `int32` value (several counters: `i++, j--`);
- no closure (arrow function, function expression, class) inside the loop refers to it;
- every other variable of the same declaration list qualifies too (`for (let i = 0, n = arr.length; …)` stays `number`, as C# declares the list with one type).

Everything else stays `number`: `let i = count - 1` with a `number` `count`, a non-integer step (`i += 0.5`, `i += this.ratio`), `i *= 2`, an assignment in the body, a written `let i: number = 0`. The counter then follows the family rules above: `typed[i]` uses `GetAt`/`SetAt`, `arr[i]` drops the `(int)` cast, `i / 2` and `i % n` compute in double, and passing it to a `number` parameter, field or string widens it. Where the parameter has no numeric type on the targets (a type parameter of the called function, `unknown`, `any`, a union), and in a truthiness test, the counter is converted to `double` explicitly. A source root (`SourceRoot.inferLoopCounters`) or the project (`ProjectLayout`'s `inferLoopCounters`) can switch the inference off; both default to on.

| Construct | Emitted |
|---|---|
| Lossless widening C# applies implicitly (`int16` → `int32`, integers and `float32` → `number`, `uint8` → `uint32`, ...) | C# nothing; Kotlin `.toInt()`, `.toDouble()`, ... |
| Integer literal stored into a family slot or used next to a family operand | typed as that type (Kotlin `5u`, `5f`) |
| `+ - *` with narrow operands | computed in `int` |
| `uint32` with a signed integer in `+ - *` and comparisons | `long` (Kotlin `.toLong()` on both sides) |
| `a / b`, and `a % b` with a non-literal `b`, on integers | double: `(double)a / b` |
| `(a % b) as int32` on integers | `(int)(a % b)`, computed in integers; a `b` of 0 throws |
| arithmetic with `float32` operands | each `float32` widened to double first |
| `& \| ^ << >> ~` on `uint32` | operand reinterpreted as `int32`: `unchecked((int)u)` / `u.toInt()` |
| `x >>> n` in family code | `unchecked((uint)x) >> n` / `x.toUInt() shr n`, a `uint32` |
| `i == d` (integer vs `number`) | `i.toDouble() == d` in Kotlin |
| `x as int16` (and the other integer types) | checked cast `(short)x` / `x.toShort()`; a `number` operand goes through `int` |
| `Math.fround(x) as float32` | `(float)x` / `x.toFloat()` |
| `typed[k]` with an `int32`/narrow index `k` | `GetAt(k)` / `getAt(k)` in the element's type (a narrow `k` widened to `int`) |
| `arr[k]` (array) with an `int32` index `k` | `arr[k]`, no `(int)` cast |
| `typed[k] = v` (statement) | `SetAt(k, v)` narrowing as JS stores: `unchecked((short)v)` / `v.toShort()` |
| `typed[k] op= v` with side-effect-free `typed`/`k` | `SetAt(k, (T)(GetAt(k) op v))`; otherwise the indexer |
| `typed.length` compared to or stored into an `int32` | `IntLength` / `intLength` |
| `arr.length`, `text.length` stored into an `int32` slot | C# `Count` / `Length` (already `int`); Kotlin `length.toInt()` / `length` |
| a sum of integer literals (`346 + 5`) stored into an `int32`, `uint32` or `float32` slot | the literals typed as the slot (Kotlin `346 + 5`, `6u + 1u`); a difference or product of literals stays double |
| `m.get(k) ?? 0` with a family value type | the default typed as the value type (Kotlin `?: 0u`), the whole then widened to its slot |
| `Math.min(a, b)` / `Math.max(a, b)` of `int32`/narrow values and integer literals, used as an integer (an `int32` slot, a bit operation, arithmetic with an `int32`) | `System.Math.Min(a, b)` / `minOf(a, b)`, an `int32`; stored as `number` or with a `number` operand, the double `Math.min` stays; `Math.abs` always stays double |
| `s op= v` on a narrow target | `s = (short)(s op v)` |

A bit operation on `number` operands used as an index (`arr[(i + 1) | 0]` with a `number` `i`) keeps the indexer with its `(int)` cast: it reaches `GetAt` and a cast-free `arr[k]` only as `arr[((i + 1) | 0) as int32]`, so unannotated code keeps its output.

An `as` cast is a range promise: JavaScript keeps the value, C#/Kotlin keep the low bits. Mask to wrap identically everywhere: `(x & 0xffff) as uint16`, `((x << 16) >> 16) as int16`.

Rejected by the transpiler, because the cast changes a value that fits: `x as int32` (or another integer type) on a non-integral `number` (allowed: integer values and literals, bit operations, `x | 0`, `x >>> 0`, `Math.floor/ceil/round/trunc/imul/clz32(…)`), and `x as float32` on anything but `Math.fround(…)`, `float32` values and the 8/16-bit types. Missing casts (`const a: int16 = s1 + s2`, `number` into an integer, a `long` result into `int32`, `float32` arithmetic back into a `float32`) are left to the C#/Kotlin compilers, which reject them.

Intended wraps (ToInt32, `>>>`, typed-array stores, integer arithmetic feeding a bit operation) are emitted as `unchecked(…)`, so they wrap also in a C# build with `CheckForOverflowUnderflow`.

---

## Lists, maps and typed arrays

These classes are written once in `packages/runtime` and transpiled with alphaTab. How they are written is described in [`RUNTIME.md`](RUNTIME.md). Their forms in C# and Kotlin:

| TypeScript | C# | Kotlin |
|---|---|---|
| `list[i]` with a `number` that is no integer literal | `list[Positions.Index(i)]` | `list[Positions.index(i)]` |
| `for (const x of list)`, also of a typed array | a `for` loop by index | a `while` loop by index. In both the list can grow and shrink inside the loop |
| `for (const [k, v] of map)`, `for (const v of map.values())`, `map.keys()` | `foreach` | a `while` loop with the cursor of the map, without an object per entry |
| `map.get(k)!`, `list.pop() ?? 0`: a result `number \| undefined` of a list, map or typed array | `map.Get(k).Value`, `list.Pop() ?? 0` | `map.getOrThrow(k)`, `list.popOrDefault(0.0)`, see [below](#results-that-can-be-missing) |
| `list[i] = x;` | `list.SetAt(i, x)`, which grows the list | `list[i] = x` |
| `list.push(x);` | `list.Add(x)` | `list.add(x)` |
| `list.splice(…);` without a use of the result, and every other method `m` of the runtime with a variant `mWithoutResult` | `list.SpliceWithoutResult(…)` | `list.spliceWithoutResult(…)` |
| other uses of `push` | `list.Push(…)` | `list.push(…)` |
| `list.pop()`, `list.shift()` with a use of the result | `list.Pop()` | `list.popOrNull()` |
| `array.buffer` | `array.Buffer` | `array.arrayBuffer`; `buffer` is a `UByteArray` |

### Results that can be missing

`list.pop()`, `list.find(…)`, `map.get(key)` and the like give `undefined` if there is nothing. A Kotlin `Double` cannot be `null`, only an object with the number in it can, which costs an allocation per call. If the element or value is a number, write one of these forms, which need no object:

| TypeScript | Kotlin |
|---|---|
| `list.pop()!` | `list.popOrThrow()`, a `RangeError` if there is nothing |
| `list.pop() ?? d` | `list.popOrDefault(d)`. `d` is a literal, a constant, a parameter or a local variable, because it is evaluated first |

Any other form, also with `?.`, is the warning `boxed-number`, also in the C# transpile, because both have the same sources. Tests are exempt.

---

## Warnings

A warning has a name in brackets at its end and does not fail the transpile. Our sources have none, so that a new one is seen. One that is deliberate is muted on the line before, with a reason:

```ts
// transpiler-ignore boxed-number: runs once per song
const width = widths.get(name);
```

The comment applies to the statement, member or other node behind it, with everything inside. A comment without a reason, with an unknown name or without a warning to mute is reported itself.

| Name | Reported for |
|---|---|
| `boxed-number` | A call whose result is an object for a number in Kotlin, see [results that can be missing](#results-that-can-be-missing) |
| `mixed-union` | A type written in the source, such as `string \| number`, which becomes `object` / `Any`. A type TypeScript infers, such as that of the rows `[[1, 'a'], [2, 'b']]`, is not reported |
| `promise-union` | A union or intersection with a promise, which is left out |
| `unknown-type` | A type without a counterpart, which becomes `object` / `Any` |
| `named-function` | A function expression whose name is left out |
| `sort-without-comparison` | `sort()` of a list or typed array, also in tests. By the specification it orders a list by text, numbers too: 10 comes before 9. Write `sort((a, b) => a - b)` for numbers and `sort((a, b) => a.localeCompare(b))` for texts. `localeCompare` compares the characters by their codes in C# and Kotlin, but by language in JavaScript: `B` comes before `a` only in the former |

---

## Runtime library support

Lists, maps, sets, buffers and typed arrays are written once in TypeScript, in `packages/runtime`, and transpiled with the library. For the rest of the ECMAScript standard library alphaTab ships hand-written C# and Kotlin implementations of a **subset**. There is no API parity guarantee — only the methods alphaTab itself uses are implemented. The notes column lists what is available; anything not mentioned is absent.

| TypeScript type | Status | Supported API |
|----------------|--------|---------------|
| `Array<T>` / `T[]` | ✅ yes | All members of ES2021, written in `packages/runtime`, except `flat`. Reading an index that does not exist is an error; there are no holes. `sort` needs a comparison, see [warnings](#warnings). Static `Array.from()`, `Array.isArray()` |
| `Map<K, V>` | ✅ yes | All members. `null` can be a key, objects are compared by identity. In C#, `forEach` is missing on the public interfaces |
| `Set<T>` | ✅ yes | All members, with `null` as an item too. Objects are compared by identity |
| `Promise<T>` / `async`/`await` | ✅ yes | Full `async`/`await` mapping; `new Promise()`, `then()`, `catch()`, `Promise.resolve()`, `Promise.reject()`, `Promise.race()`, `Promise.withResolvers()` |
| `PromiseLike<T>` | ⚠️ partial | Filtered out of union types; not usable as a standalone return type |
| `Iterable<T>` | ✅ yes | Type mapping only (`IEnumerable<T>` / Kotlin `Iterable<T>`) |
| `Iterator<T>` | ✅ yes | Type mapping only (`IEnumerator<T>` / Kotlin `Iterator<T>`) |
| `Generator<T>` | ✅ yes | Type mapping only (`IEnumerator<T>` / Kotlin `Iterator<T>`) |
| `ArrayLike<T>` | ⚠️ partial | The same type as `Array<T>` |
| `ReadonlyArray<T>` | ⚠️ partial | Mapped to mutable `Array<T>`; type-checker accepts it |
| `ReadonlyMap<K, V>` | ⚠️ partial | Mapped to mutable `Map<K,V>`; type-checker accepts it |
| `ReadonlySet<T>` | ⚠️ partial | Mapped to mutable `Set<T>`; type-checker accepts it |
| `Uint8Array` | ✅ yes | All members of ES2021, on the bytes of an `ArrayBuffer` they share with other arrays |
| `Uint16Array` | ✅ yes | Same as `Uint8Array` |
| `Uint32Array` | ✅ yes | Same as `Uint8Array` |
| `Int8Array` | ❌ no | No runtime class |
| `Int16Array` | ✅ yes | Same as `Uint8Array` |
| `Int32Array` | ✅ yes | Same as `Uint8Array` |
| `Float32Array` | ✅ yes | Same as `Uint8Array` |
| `Float64Array` | ✅ yes | Same as `Uint8Array` |
| `ArrayBuffer` | ✅ yes | `byteLength`, `slice()`, `transfer()`, `detached`. No resizable buffers |
| `DataView` | ✅ yes | All members except those for `bigint` and 16-bit floating point numbers |
| `Error` | ⚠️ partial | Construction + `message`; maps to `Exception` / `Throwable` |
| `RegExp` | ⚠️ partial | `test()`, `exec()`, `text.replace()`, `text.replaceAll()` and `text.split()` with the flags `g`, `i`, `m` and `s`, read by the platform: in .NET `\d` and `\w` also match the digits and letters of other languages, in Java `\s` only matches the white space of ASCII, and `$` in both also matches before a line end at the end of the text. `exec()` gives the text of the match, without groups. A function in `replace()` gets the match and the first group. No `lastIndex`: `test()` and `exec()` always begin at the start. No `match()`, `matchAll()` and `search()`, no named groups |
| `Math` | ⚠️ partial | The constants `PI`, `SQRT2`, `SQRT1_2`, `LN2`, `LN10`, and `abs`, `asin`, `atan`, `atan2`, `ceil`, `cos`, `exp`, `floor`, `fround`, `imul`, `log`, `log2`, `log10`, `max`, `min`, `pow`, `random`, `round`, `sin`, `sqrt`, `tan`, `trunc` |
| `Number` | ⚠️ partial | The constants, `isNaN()`, `isFinite()`, `isInteger()`, `parseInt()`, `parseFloat()`. Of the instance methods `toString()`, also with a radix, and `toFixed()` |
| `string` | ⚠️ partial | `length`, `charAt()`, `charCodeAt()`, `substring()`, `substr()`, `indexOf()`, `includes()`, `lastIndexOf()`, `startsWith()`, `endsWith()`, `split()`, `replace()`, `replaceAll()`, `repeat()`, `padStart()`, `trim()`, `trimStart()`, `trimEnd()`, `toUpperCase()`, `toLowerCase()`, `localeCompare()`, with the results of JavaScript except for these [limits](RUNTIME.md#differences-from-ecma-262). `split()` has no limit, `includes()`, `startsWith()` and `endsWith()` no position, and `padStart()` needs its text. The methods that do not exist are listed in [`Members.ts`](../../runtime/test/Members.ts) |
| `String` (static) | ⚠️ partial | `String.fromCharCode()`, `String.fromCodePoint()` |
| `JSON` | ⚠️ partial | `stringify()` for a text only. No `parse()` |
| `Date` | ⚠️ partial | `Date.now()` only |
| `TextEncoder` | ⚠️ partial | `encode()` only |
| `TextDecoder` | ⚠️ partial | `decode()` of a `Uint8Array`, without options |
| `MessageEvent` | ⚠️ partial | Construction + `data` property |
| `bigint` | ✅ yes | Maps to `long` / `Long`; `BigInt(x)` cast helper |
| Tuple `[T1, T2, …]` | ✅ yes | Construction and indexed member access |
| `Symbol` (runtime values) | ❌ no | `Symbol.iterator` / `Symbol.dispose` rewired to target method names; arbitrary symbol values not supported |
| `WeakMap<K, V>` | ❌ no | No runtime class |
| `WeakSet<T>` | ❌ no | No runtime class |
| `WeakRef<T>` | ❌ no | No runtime class |
| `FinalizationRegistry` | ❌ no | |
| `Proxy` | ❌ no | |
| `Reflect` | ❌ no | |
| `SharedArrayBuffer` | ❌ no | |
| `Atomics` | ❌ no | |
| `Intl.*` | ❌ no | |
| `fetch` | ❌ no | Target is native C#/Kotlin, not browser |
| `XMLHttpRequest` | ❌ no | |
| DOM types | ❌ no | |
| `setTimeout` | ⚠️ partial | Without an id, as there is no `clearTimeout()` |
| `setInterval` | ❌ no | |
| `clearTimeout` | ❌ no | |
| `clearInterval` | ❌ no | |
| `console` | ⚠️ partial | `debug()`, `info()`, `warn()`, `error()` and `log()` |
| `Partial<T>` | ❌ no | Resolves to inline type the IR cannot represent |
| `Required<T>` | ❌ no | |
| `Pick<T, K>` | ❌ no | |
| `Omit<T, K>` | ❌ no | |
| Mapped types | ❌ no | |

---

## Test fixture coverage

| Fixture | What it covers |
|---------|----------------|
| `test/fixtures/_smoke/` | Minimal class with a template-string method; full emit pipeline smoke test |
| `test/fixtures/classes/getters-setters/` | `get`/`set` pair, get-only accessor, ternary in setter body |
| `test/fixtures/expressions/binary/` | Integer bit-ops with wrapping, compound bit-op assignment, arithmetic, string+number concat, `in`, `instanceof` |
| `test/fixtures/types/builtins/` | `Array<T>`, `number[]`, `Map<K,V>`, `Iterable<T>`, `async`/`Promise<T>`, `length` property |
| `test/fixtures/types/nullable-and-union/` | `T \| null`, `T \| undefined`, `??`, `!`, optional chaining `?.`, literal union |
| `test/fixtures/types/integers/` | Numeric family types: slots, arithmetic, bit operations, comparisons, casts, typed-array accessors, collections/callbacks/nullable, collection locals and lambdas, `??` defaults, `Math.min/max`, `int32` arguments from lengths and literal sums, map and tuple literals, shadowed alias, loop-counter inference (with the counters that stay `number`); negative fixtures for casts and the public API |
| `test/fixtures/runtime/` | `@expand`, unboxed variants, `NativeArray`, `@constructs`, `@inline`, index signatures, `sort` without a comparison; negative fixtures under `errors/` |
| `test/fixtures/types/primitives/` | All primitive type mappings (`bool`, `string`, `number` as `double`/`int` via `@target int`, `void`, `object`) |
