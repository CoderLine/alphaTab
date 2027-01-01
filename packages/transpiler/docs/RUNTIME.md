# Classes of the shared runtime

`packages/runtime` has the parts of the JavaScript library alphaTab builds on, such as lists, maps and typed arrays, once for all platforms. This page is for the authors of that package. Its source root is marked `isRuntime` in [`TranspilerBase.ts`](../src/TranspilerBase.ts), and only there most of these features exist. [`IR.md`](IR.md) shows one class on its way through the transpiler.

## Copied members: `@expand`

`@expand` on a generic class copies its members into every class derived from it in the same file, before type checking, with the type arguments in place of the type parameters and the name of the derived class in place of the base class. Members the derived class declares itself win. An abstract base class is not emitted, also if the derived class has `@expand` itself. Its `@target` tags then apply to the copied members: `ListStorage` is the part of `List` that C# has by hand.

```ts
/** @expand
 *  @internal */
export abstract class TypedArray<E extends number> {
    private _own: NativeArray<E>;
    protected abstract toElement(value: number): E;
    public slice(begin: number): TypedArray<E> { … }
}
/** @public */
export class Float32Array extends TypedArray<float32> {      // a class without a base: float[] _own, Float32Array Slice(double begin)
    protected override toElement(value: number): float32 { return Math.fround(value) as float32; }
}
```

A static method that creates the derived class declares `static of<E extends number, A extends TypedArray<E>>(this: new (…) => A, …): A` and calls `new this(…)`; every further type parameter becomes the derived class too. Diagnostics name the line of the original source. `super.member()` cannot call a replaced member.

## Classes without boxing for Kotlin

A generic class `@expand` that is not abstract is emitted too. Kotlin boxes its primitive type arguments, so each combination in use needs a derived class, named by `KotlinCollectionNames`: `/** @target kotlin */ export class DoubleList extends List<number> {}`, `DoubleObjectMap<V> extends Map<number, V>`. Kotlin then uses `DoubleList` wherever `List<number>` is written. A combination without a class is an error for all targets. If the program contains such a class `List`, the same holds for `T[]`. A generic method stays boxed: `map<R>(…): List<R>` returns a `List<Double>`.

`DoubleSet` takes the place of `Set<number>`. Loops over it use its iterator, the `DoubleIterator` of Kotlin. `yield` in Kotlin creates an object per step. Write a generator function of the runtime as `const cursor = …; while (cursor.moveNext()) { yield cursor.key; }`: this form becomes a call of `ItemsPartials.iterateCursor`, which creates none. Any other form keeps the `yield` of Kotlin. A parameter `Iterable<number>` accepts every iterable in Kotlin. A loop over it reads the elements of our own classes without objects, those of a `listOf(1.0)` are objects already. `forEach { }` in Kotlin is always the function of its own library, which creates an object per number. Use `for`.

## Results that can be missing

A Kotlin `Double` that can be missing is an object. So `@expand` gives every method with the result `T | undefined` two internal variants in the classes where `T` is a number, copied from its body:

```ts
public pop(): T | undefined {
    const last: int32 = this.count - 1;
    if (last < 0) {
        return undefined;
    }
    return this._take(last);
}
```

| Variant | In place of `undefined` | Printed for |
|---|---|---|
| `popOrThrow(): number` | a `RangeError` | `list.pop()!` |
| `popOrDefault(defaultValue: number): number` | `defaultValue` | `list.pop() ?? d` |

The statement `return undefined;` is replaced, so write every missing result in this way. Any other form, such as `return found ? value : undefined`, is an error of the compiler at the line of the method, and so is a member that already has the name of a variant. Variants have `@target kotlin`: in C#, `double?` is no object.

## Results nobody uses

A call without a use of its result takes the method `<name>WithoutResult`, if the runtime has it: `list.splice(0, 1);` is printed as `spliceWithoutResult`, which does not collect the removed elements.

## Plain arrays: `NativeArray<T>`

`NativeArray<T>` (global, `types/native.d.ts`) is a plain array of fixed length.

| TypeScript | C# | Kotlin |
|---|---|---|
| `NativeArray<float32>` | `float[]` | `FloatArray` |
| `NativeArray<uint8>`, `<uint16>`, `<uint32>` | `byte[]`, `ushort[]`, `uint[]` | `ByteArray`, `ShortArray`, `IntArray`; an element is converted where it is read or assigned by a statement `array[i] = value`, other forms (`+=`, `++`, `?.[i]`) do not work |
| `NativeArray<T>`, `NativeArray<string>` | `T[]`, `string[]` | `Array<T>`, `Array<String>`, filled with `null` |
| `NativeArrays.create<float32>(n)` | `new float[n]` | `FloatArray(n)` |
| `array.length`, `array[i]` | `Length`, `[i]` | `size`, `[i]` |

`NativeArrays` is a `@partial` class of the runtime; the transpiler knows its method `create`, which needs the written element type. `create<T>(0)` is one shared array. In Kotlin, `has(array, index)` becomes the comparison itself.

## Constructors: `@constructs`

`@constructs` on a static method emits it as a constructor, and its calls as `new`. The body is `return new C(…);` or `const c = new C(…); …; return c;`, where `c` becomes `this`. All constructors of a class need parameters both languages can tell apart.

## Inlined methods: `@inline`

`@inline` needs an internal method no other class overrides. C# gets `[MethodImpl(MethodImplOptions.AggressiveInlining)]`. In Kotlin it is an `inline fun`, and the non-public fields of its class are emitted as `@JvmField internal`, so that callers read them without a getter. The compiler of Kotlin reports a method that cannot be inlined.

## Index operators

`[index: number]: number;` in a class emits the operators for `int` and `double` indexes on `getAt(index: int32)` and `setAt(index: int32, value)`. A `double` index goes through `Positions.index`, which gives -1 for a number with a fraction, so `list[1.5]` is a missing index. If the class has `toElement(value: number)`, it converts the stored value; without it, Kotlin has only the operators for `Int`. `for…of` needs `implements Iterable<T>` and `*[Symbol.iterator](): Iterator<T>`.

## Members that differ by language

The public API of 1.x has signatures JavaScript does not have. These tags keep both apart. All of them can go with 2.0:

| Tag | Effect |
|---|---|
| `@targetName kotlin map` | The member has this name in one language |
| `@internal csharp`, `@internal kotlin` | Internal in one language only |
| `@result web` | The method returns nothing in C# and Kotlin. A use of the result does not compile there |
| `@open` | Kotlin: classes written by hand derive from the class |
| `@extensionMethods` | C#: the methods of `List<T>` extend `IList<T>`, which takes the place of the class. The static methods of `Texts` extend their first parameter; the part of the class written by hand is `static`. A method that returns `T \| undefined` exists twice, for objects and for values (`double?`) |

## Texts and numbers

Every language has its own type for texts and numbers, so their methods are static ones here: `Texts` and `Numbers` take the text or number as the first argument. The transpiled sources call `text.substring(a, b)` as usual. In C#, `Texts` has `@extensionMethods` and its methods are printed as extension methods of `string`. `@targetName csharp SubstringIndex` gives a method another name if `string` has its own one, which C# would prefer. Kotlin and the numbers go through a helper in `Globals.kt` or `TypeHelper.cs`, which only forwards.

| Method | Where its rule is |
|---|---|
| `charAt`, `charCodeAt`, `substring`, `substr`, `indexOf`, `split`, `replaceAll` with a text, `repeat`, `padStart`, `trim`, `trimEnd`, `String.fromCharCode`, `String.fromCodePoint` | `Texts` |
| `toString()`, also in templates, `toString(radix)`, `parseFloat`, `parseInt`, `Math.round` | `Numbers` |
| `toUpperCase`, `toLowerCase`, `includes`, `lastIndexOf`, `startsWith`, `endsWith` without a position, all other methods of `Math` | the platform |

In `Texts` and `Numbers` themselves, call the native members and not the methods of `string` they implement: `text.substring(a, b)` would be printed as the method itself and never end. A platform supplies these members, marked `@partial`:

| Member | Contract |
|---|---|
| `Texts.unitAt`, `part`, `find`, `_ofUnit` | the UTF-16 unit at an index, a part, the first index of a text, the text of a unit. All positions are inside of the text |
| `Numbers._shortest`, `_parse` | the shortest digits of a number, the value of checked digits |

## Encodings, patterns, enums and JSON

The rules are in the shared classes, and each platform supplies one small native part, whose contract is written at its TypeScript version for the tests.

| Class | Shared | By hand in each language |
|---|---|---|
| `TextDecoder`, `TextEncoder` | the further names of UTF-8, UTF-16 and Windows-1252, the byte order mark, the `RangeError` for an unknown encoding | `Encodings.decode` and `encode`: the conversion |
| `RegExp` | the flag `g`, `test`, `replace`, `split` | `NativePattern.find`: one search |
| `JsonHelper` | which value stands for which enum member, access to maps | `_asMap`: the maps of the platform |
| `JSON.stringify` for texts, `Console` | everything | `Console._write` |

`Enums` finds the members of an enum type: `byName`, `byNumber` and `values`. It is written by hand in C# and Kotlin, and `packages/alphatab/src/core/Enums.ts` is the version of the browser. An enum passed as a value is `typeof(Clef)` in C# and the companion object of the enum in Kotlin, which works without reflection, also in minified apps. `DynamicValue[name as keyof typeof DynamicValue]` is printed as `Enums.byName`. Its result is `null` for an unknown name, so give it a type with `null`; without it, C# and Kotlin do not compile.

A pattern in the sources of the library may consist of characters, classes such as `[^a-z]`, one group and `+`, with the flag `g` or none. Everything else is an error of the transpiler, because the platforms differ there: `\s` and `\d`, `*` on an empty text, upper and lower case. The tests may use more. There is no cache: keep a pattern that is used often in a static field.

## Unused members

Internal members of the shared runtime are only emitted if the printed sources call them, separately for each class. `@used` keeps a member that only code written by hand calls.

A class that is written by hand in one language has `@target` tags for the other ones and for `web`. Its name can still be used.

## Callbacks

A method whose callback gets the collection as its last parameter, `(item, index, list) => …`, has an overload for callbacks without index and collection. A function passed by name takes the item only; one with the index too needs a lambda: `list.map((x, i) => withIndex(x, i))`. In Kotlin the method itself is internal.

A Kotlin function type takes and returns objects: `(Double) -> Boolean` creates one per call, unless the function that calls it is `inline`. So a method that only calls its callback is `inline` in Kotlin if a number goes in or out. This includes public ones such as `DoubleList.filter`. Their code is put into apps, which is why the internal members they use are `@PublishedApi`. A public method that uses private members, like those of the typed arrays, stays a call and creates the objects. A result whose type is a type parameter, as in `reduce`, is an object too.

`sort` is too long to be put into its callers. Its comparison has a type of its own, the alias `Order<T>`. With `@target kotlin` and `@expand`, an alias of a function type becomes a `fun interface` in Kotlin, with `DoubleOrder` in place of `Order<number>`; `list.sort { a, b -> a - b }` stays as it is. C# has the plain function type.

`BoxedNumbersTest.kt` counts the bytes these methods allocate. Add new methods with a callback there.

## Defaults

A public method with default values is `@JvmOverloads` in Kotlin, so that Java can omit the parameters too. A method with a variable number of arguments is not: `list.splice(1.0)` works in Kotlin only.

## Unsigned arrays in public members: `UnsignedArray<T>`

`UnsignedArray<T>` is Kotlin's `UByteArray`, `UShortArray` or `UIntArray`, for members with `@target kotlin`. In alphaTab's own classes such a public member is also `@internal web`. `NativeArrays.toUnsigned` and `ofUnsigned` convert without a copy.

## Differences from ECMA-262

The classes behave as [ECMA-262](https://tc39.es/ecma262/) defines, also where it surprises: `sort` without a comparison orders numbers by their text, and `indexOf`, `includes` and the keys of a map compare objects by identity, whatever their `Equals` or `equals` says. The maintainer has granted these differences in C# and Kotlin, and no others:

- Reading an index that does not exist throws, in lists and typed arrays.
- There are no holes: every index below the length has an element. New ones are 0, `false` or `null`.
- Writing `list[-1]` throws. In JavaScript it adds a property to the array.
- The callbacks of `find`, `findIndex`, `findLast` and `findLastIndex` also visit elements they have removed meanwhile. They get `null` or `NaN` instead of `undefined`. A list of booleans has no such value and throws.

The first three also hold when the classes run in JavaScript, as in the tests.

For texts and numbers, we build what our sources can meet. In C# and Kotlin the rest is an error or one of these differences:

- `toString(radix)` writes whole numbers up to 2^53. Everything else throws.
- `split` and `replaceAll` with an empty text throw.
- `replaceAll` and `replace` insert the replacement as it is. A literal with a pattern such as `$$`, `$&`, `$1`, `` $` `` or `$'` is an error of the transpiler.
- `charAt` and `charCodeAt` take the last 32 bits of the index: indexes above 2^31 and infinite ones can find a letter.
- `parseInt` can round numbers above 2^53 differently in the last digit.
- `parseFloat('Infinity')` is `NaN`.
- `toString()` can write more digits than needed for numbers above 1e16 in Kotlin before Java 19 and on Android, and below 1e-300 with .NET Framework.
- `Math.pow` with the base 1 or -1 and an exponent that is `NaN` or infinite is 1 in C#.
- `toUpperCase` and `toLowerCase` are the conversions of the platform for all languages alike: C# keeps letters whose other case has more than one letter, such as `ß`, and the dotless `ı`. The Greek sigma at the end of a word becomes `σ` in C#.

For encodings, patterns and enums the same rule applies:

- `TextDecoder` has no options. Encodings other than UTF-8, UTF-16 and Windows-1252 are those of the platform, with its names and tables. With .NET Framework and other hosts of `netstandard2.0`, an encoding the host does not know is a `RangeError`.
- In Kotlin, the five bytes without a meaning in Windows-1252 (0x81, 0x8D, 0x8F, 0x90, 0x9D) become U+FFFD instead of control characters.
- For broken UTF-16, and in Kotlin for surrogates written as UTF-8, the number of U+FFFD can differ. In Kotlin, half a surrogate pair also takes the next letter with it.
- `TextEncoder` writes half a surrogate pair as `?` in Kotlin instead of U+FFFD.
- `RegExp`: `test` always begins at the start, also with the flag `g`. `exec` gives the text of the match only. In Kotlin, a class such as `[^a]` matches an emoji once and not twice.
- An enum in Kotlin has no value for a number without a member: `JsonHelper.parseEnum` gives `null` there.

## Tests in all languages

The tests in `packages/alphatab/test`, `packages/alphasynth/test` and `packages/runtime/test/common` are transpiled too, except files that begin with `/** @target web */`. `describe` is a class, `it` a test method. `expect` is the class `Expectation` in `packages/alphatab/test`, which has the rules of vitest: `VitestExpectation.test.ts` runs both with the values of `ExpectationCases.ts`.

- Its matchers are those with a method in `Expectation`. For a new one, write the method and add its cases to the table.
- `toEqual` compares lists, typed arrays, maps and sets at any depth, but not the properties of objects. It fails for two different objects, also after `not`.
- `toMatchSnapshot` reads the file vitest writes. Objects need a plugin in `PrettyFormat.ts`.
- `Completion<T>` is a promise a test settles itself. `VisualTestHelper.render` waits for a layout.
- C# and Kotlin run `TestPlatform.runLater(action)` at once, vitest in a later turn.

What a language has to supply is in `TestPlatform.cs` and `TestPlatformPartials.kt`: reading, writing, deleting and listing files, a timer, the class of a value, the elements of a collection, the entries of a map and the values of an enum.

## The tests of this package

`npm test -w packages/runtime` runs the tests of the package.

- `List.test.ts`, `Map.test.ts` and `Binary.test.ts` make the same random calls on our classes and on those of the JavaScript engine and compare every result. The engine is the reference, so no expected values are written down. The calls include positions like `NaN` or 1.5, callbacks and loops that change the collection, and buffers that were handed over.
- `Texts.test.ts`, `Numbers.test.ts`, `Encodings.test.ts` and `Patterns.test.ts` do the same for texts, numbers, encodings, patterns and `JSON`.
- `common` has [tests for all languages](#tests-in-all-languages). The classes of the engine give the expected checksums.
- `Members.ts` is a type check: it reports a member of the JavaScript class that ours does not have.

For a new member, add a call to the list of random calls in the test of its class. If the results differ, correct the class. Only the maintainer grants a difference from ECMA-262: it goes into the [list above](#differences-from-ecma-262) and gets a test of its own.
