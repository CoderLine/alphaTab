/**
 * Covers per-target JSDoc filtering: members tagged for one specific
 * output language are only emitted into that target. The untagged
 * `common()` method must appear in both goldens, while `csharpOnly()`
 * appears only in the C# golden and `kotlinOnly()` only in the Kotlin
 * golden. The class is final in Kotlin: the only class derived from it
 * is not emitted.
 *
 * @public
 */
export class TargetFilter {
    public common(): number {
        return 0;
    }

    /**
     * @target csharp
     */
    public csharpOnly(): number {
        return 1;
    }

    /**
     * @target kotlin
     */
    public kotlinOnly(): number {
        return 2;
    }
}

/**
 * @target web
 * @internal
 */
export class WebTargetFilter extends TargetFilter {}
