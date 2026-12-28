package alphaTab.alphaSynth.player

/** Platform half of the transpiled `ThreadLock`. */
internal class ThreadLockPartials {
    companion object {
        internal fun <T> run(owner: Any?, action: () -> T): T = synchronized(owner!!) { action() }
    }
}
