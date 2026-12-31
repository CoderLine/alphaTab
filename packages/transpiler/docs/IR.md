# Transpiler IR

The transpiler turns alphaTab's TypeScript into C# and Kotlin. Between reading and printing it works on an intermediate representation (IR), which is defined in [`Ir.ts`](../src/ir/Ir.ts) and is the same for both languages. The code imports it as `cs`.

What TypeScript can be written is described in [`SYNTAX.md`](SYNTAX.md), how the classes of `packages/runtime` are written in [`RUNTIME.md`](RUNTIME.md).

## Stages

```
TypeScript source
       │
       ▼
0. ClassExpansion  ── on the text: copies the members of `@expand` classes into the derived classes
       │
       ▼
   TypeScript      ── parses and checks the expanded sources
       │
       ▼
1. AstTransformer  ── one file after the other: TypeScript nodes become IR nodes
       │
       ▼
2. Passes          ── the whole program: change the IR in place
       │
       ▼
3. AstPrinter      ── one file after the other: writes .cs or .kt, changes nothing
```

A language differs in its transforms (`CSharpLanguage.ts`, `KotlinLanguage.ts` on top of the common ones in `src/transforms`), its list of passes, its printer and its [`TargetStrategy`](../src/TargetStrategy.ts) for names and types.

`npm run transpile` in `packages/csharp` or `packages/kotlin` runs all stages.

## One example from start to end

The runtime has one list, in `packages/runtime/src/collections/List.ts`:

```ts
/** @expand
 *  @extensionMethods … */
export class List<T> extends ListStorage<T> implements Iterable<T> {
    /** @targetName kotlin popOrNull */
    public pop(): T | undefined {
        const last: int32 = this.count - 1;
        if (last < 0) {
            return undefined;
        }
        return this._take(last);
    }
}
/** @target kotlin */
export class DoubleList extends List<number> {}
```

A user of it, anywhere in alphaTab, writes `const widths: number[] = [];` and `const last = widths.pop() ?? 0;`.

| Stage | What happens | C# | Kotlin |
|---|---|---|---|
| 0. `ClassExpansion` | The members of `ListStorage` and `List` are copied into `DoubleList` with `number` for `T`. `pop` also gets the variants `popOrThrow` and `popOrDefault`, because its result can be missing and is a number | `DoubleList` is not used | `DoubleList` is a class of its own |
| 1. `AstTransformer` | `widths.pop() ?? 0` is recognised as a use with a default (`UnboxedResults.ts`) | `Pop() ?? 0` | `popOrDefault(0.0)` |
| 2. `UnboxedClassesPass` | `List<number>` becomes the class for numbers | only checked | `DoubleList` |
| 2. `ExtensionMethodsPass` | The class becomes a static class with extension methods, and `IList<T>` takes its place everywhere | `IList<double>` | not run |
| 2. `UnusedMembersPass` | Internal members without a call are removed | from the extension methods | from every class: `DoubleList` keeps `popOrDefault` only if it is called |
| 3. `AstPrinter` | The text is written | below | below |

```csharp
System.Collections.Generic.IList<double> widths = new AlphaTab.Collections.List<double>();
double last = widths.Pop() ?? 0;
```

```kotlin
var widths: alphaTab.collections.DoubleList = alphaTab.collections.DoubleList()
var last: Double = widths.popOrDefault(0.0)
```

## Passes and their order

The lists are in [`CSharpEmitter.ts`](../src/csharp/CSharpEmitter.ts) and [`KotlinEmitter.ts`](../src/kotlin/KotlinEmitter.ts). A pass that is not marked runs for both.

| Pass | Does | Why here |
|---|---|---|
| `ResolveTypesPass` | Replaces every type that was left open during the transform | First: the namespaces of all files are known now, and all other passes read types |
| `CallbackOverloadsPass` | Adds the overloads for callbacks without index and collection | Before `UnboxedClassesPass`: it finds these callbacks by their last parameter, whose type is still the class itself |
| `UnboxedClassesPass` | Puts `DoubleList` in place of `List<number>` (Kotlin), reports a combination without a class (both) | After the overloads, so that their types are replaced too |
| `RecordPostProcessPass` (Kotlin) | Completes the classes made from interfaces | Needs resolved types |
| `SmartCastLoweringPass` | Nothing yet: the casts TypeScript narrows without are written in stage 1, by `SmartCastLowering` in the same file | |
| `AsyncRewritePass`, `PartialsPass`, `DoubleSuffixPass` (Kotlin) | `suspend`, names of hand-written companions, `0` as `0.0` | On the expressions of all passes before |
| `ExtensionMethodsPass` (C#) | Turns the class tagged `@extensionMethods` into extension methods on `IList<T>` | After the overloads, which become extension methods too |
| `RewriteVisibilitiesPass` | Marks what is overridden as virtual | Needs all members |
| `NumericApiPass`, `NumericInvariantPass` | Check that the public API has no integer types and that no conversion of numbers is missing | After every pass that changes expressions |
| `UnusedMembersPass` | Removes internal members of the runtime without a call | Last: only now all calls and all classes are final |

To add a pass, implement [`IrPass`](../src/passes/IrPass.ts), put it into the lists, and write a fixture for it.

## Where a name comes from

The first of these that has an answer gives the name of a member:

1. The runtime. `EmitterContextBase.getRuntimeMember(type, name)` finds the member in `packages/runtime`, and its tag `@targetName kotlin popOrNull` is the name. A call without a use of its result takes `<name>WithoutResult`, if the runtime has it.
2. The tables of the language for types written by hand, such as `String`: `_getSymbolName` in `KotlinLanguage.ts`, and for C# the one in `src/transforms/Calls.ts`.
3. The name in TypeScript, in the spelling of the language (`toMethodNameCase`, `toPropertyNameCase`).

The class of the runtime for a type of JavaScript (`Array` → `List`) comes from `runtimeClassOf` in [`typeRegistry.ts`](../src/typeRegistry.ts), the name for a type of number (`DoubleList`) from [`KotlinCollectionNames`](../src/kotlin/KotlinCollectionNames.ts).

## What exists only for 1.x

The public API of 1.x has members JavaScript does not have, and compiled apps call them. With 2.0 these can go:

- the tags `@targetName`, `@internal csharp`, `@internal kotlin`, `@result`, `@hidden`, `@open` and `@extensionMethods`, and the members of the runtime that have them only for that,
- the overloads for omitted parameters,
- `UnsignedArray<T>`: Kotlin's `UByteArray` in public members,
- the rule that an unused `pop()` calls the public `pop()` in Kotlin.

## Invariants

The following invariants must hold whenever the IR enters the printer stage:

1. **No `UnresolvedTypeNode`.** Every `TypeNode` reachable from any `SourceFile` must be a concrete kind (`PrimitiveTypeNode`, `ArrayTypeNode`, `MapTypeNode`, `ArrayTupleNode`, `FunctionTypeNode`, `TypeReference`, or a `NamedTypeDeclaration`). The `resolve-types` pass enforces this.
2. **Every node has a `parent`.**
3. **Override propagation has run.** After `rewrite-visibilities`, every method or property that overrides a virtual base must have either `isOverride: true` (set by the transformer) or, after the pass, `isVirtual: true` if it is itself an override target. The pass also sets `hasVirtualMembersOrSubClasses` on enclosing types.
4. **Naming conventions applied.** All identifier strings on member-access nodes have already been routed through the target's `toMethodNameCase` / `toPropertyNameCase`; the printer does not re-case.
5. **Smart-cast lowering applied.** The transformer wraps any expression that requires a runtime type narrowing through `SmartCastResolver`. Printers do no type inference of their own.
6. **Numeric conversions explicit.** Every conversion between integer and floating-point values of computed expressions is a `CastExpression` in the IR (integer literals are typed for Kotlin by `DoubleSuffixPass`), decided by `NumericConversion` from the kinds of `NumericKindAnalysis` (`src/numeric/`). A conversion C# performs implicitly (`int` to `double`) carries `isImplicit: true`: the C# printer writes only the operand, the Kotlin printer the conversion. `NumericInvariantPass` reports an internal error for a `/` between two 32-bit integers and for a 32-bit integer stored into a `double` slot without a conversion. Slots and values of the numeric family types (`int16`, `uint32`, `float32`, ..., read from the written type nodes by `NumericTypeNodes`) carry their own `PrimitiveType` (`Short`, `UInt`, `Float`, ...), as do `for` loop counters inferred as `int32` (`NumericKindAnalysis.inferredKindOf`, resolved per function to a fixed point and switched per source root by `ProjectLayout.infersLoopCounters`); their conversions follow C#'s implicit conversions and are decided by `NumericKindAnalysis.familyKindOf` and the family rules of `NumericConversion`. An integer literal typed by a family slot carries `literalType` (Kotlin writes `5u`, `5f`). Written family types also reach values whose declaration has no type: `NumericKindAnalysis.writtenTypeNodeOf` returns, for an unannotated local, the written type of the collection it is initialized with, with the type parameters of a call's signature substituted by the written types at the call (synthetic type nodes, read only for their type arguments). An intended wrap carries `isUnchecked` (`CastExpression`, `BinaryExpression`): the C# printer writes `unchecked(…)` for the checked C# test run; Kotlin ignores it.

## How a change is checked

The tests of the transpiler (`npm test`) print small sources and compare the result with the files in `test/fixtures`. An intended change is written with `UPDATE_FIXTURES=1 npx vitest run`.

The fixtures do not have every form alphaTab uses. So compare the complete output as well:

1. Before the change, run `npm run transpile` in `packages/csharp` and `packages/kotlin`, and copy the folders `Generated`, `main-generated` and `test-generated`. Git ignores them.
2. After the change, transpile again and compare with `diff -r`.
3. Explain every changed line. A change of the transpiler that is meant to change nothing has no difference in both languages.

A change of `packages/runtime` also needs the builds of both languages: C# and Kotlin refuse sources that TypeScript accepts.
