/**
 * Verbosity threshold of {@link Logger}. Numeric values match alphaTab's
 * `LogLevel` so a host can pass its setting through unchanged.
 *
 * @internal
 */
export enum LogLevel {
    /** No output. */
    None = 0,
    /** Diagnostic detail: commands, transport transitions. */
    Debug = 1,
    /** Notable lifecycle events such as a loaded MIDI. */
    Info = 2,
    /** Recoverable problems. */
    Warning = 3,
    /** Failures reported to the host. */
    Error = 4
}
