package alphaTab.alphaSynth.platform

import alphaTab.alphaSynth.player.ISynthClock

/**
 * The JVM [ISynthClock]: the time of [System.nanoTime] in milliseconds, which all threads of the
 * process share. The player clock of the UI thread reads the same time, so a media line published
 * there can be followed on a synthesis thread.
 */
@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
internal object NanoTimeSynthClock : ISynthClock {
    /** The current [System.nanoTime] time in milliseconds. */
    fun milliseconds(): Double = System.nanoTime() / 1_000_000.0

    override fun now(): Double = milliseconds()
}
