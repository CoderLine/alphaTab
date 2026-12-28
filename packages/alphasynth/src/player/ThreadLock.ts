/**
 * Mutual exclusion for state two threads use: a player without a UI thread is called by the
 * application while a synthesis thread or a clock delivers to it.
 *
 * @partial
 * @internal
 */
export class ThreadLock {
    /**
     * Runs `action` while no other thread runs one for the same `owner`. Keep `action` to reading and
     * changing fields: calling listeners or other objects from it can block two threads forever.
     * @target web
     * @partial
     */
    public static run<T>(_owner: unknown, action: () => T): T {
        return action();
    }
}
