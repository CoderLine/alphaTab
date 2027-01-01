// In Kotlin written by hand as an `Exception`: classes derived from `Error` are a `Throwable` there, which apps
// with `catch (e: Exception)` do not catch.
/**
 * @target web
 * @target csharp
 * @public
 */
export class RangeError extends Error {
    public constructor(message: string) {
        super(message);
    }
}
