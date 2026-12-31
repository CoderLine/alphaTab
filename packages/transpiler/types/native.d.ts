// Global type of the platforms' plain arrays, understood by the C#/Kotlin transpiler.
// A script file like numeric.d.ts, listed in the tsconfig `include`s of the packages that use it
// (see packages/transpiler/docs/RUNTIME.md, "Plain arrays").

/**
 * An array of fixed length: `float[]` in C#, `FloatArray` in Kotlin.
 * @internal
 */
interface NativeArray<T> {
    readonly length: int32;
    [index: number]: T;
}
