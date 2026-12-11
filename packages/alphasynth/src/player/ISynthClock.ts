/**
 * A monotonic clock in milliseconds whose readings are comparable across the threads of the
 * process, so a moment observed in one thread can be compared with "now" in another.
 * Implemented per platform: on the web `performance.timeOrigin + performance.now()`, on .NET a
 * `Stopwatch`, on Android `System.nanoTime()`. Only differences between readings are meaningful.
 *
 * @internal
 */
export interface ISynthClock {
    /** The current time in milliseconds. */
    now(): number;
}
