package alphaTab.alphaSynth.platform

import alphaTab.alphaSynth.player.PlayerState
import alphaTab.alphaSynth.player.SynthPlayer
import alphaTab.core.ecmaScript.Float32Array
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/** A main-thread event loop for tests: actions posted from other threads run on the test thread while it pumps. */
internal class MainThreadLoop {
    private val _queue = LinkedBlockingQueue<() -> Unit>()

    fun post(action: () -> Unit) {
        _queue.add(action)
    }

    /** Runs posted actions until [condition] holds or the timeout expires. */
    fun runUntil(timeoutMs: Long, condition: () -> Boolean): Boolean {
        val end = System.nanoTime() + timeoutMs * 1_000_000L
        while (!condition()) {
            val left = (end - System.nanoTime()) / 1_000_000L
            if (left <= 0) {
                return false
            }
            val action = _queue.poll(minOf(left, 20L), TimeUnit.MILLISECONDS)
            action?.invoke()
        }
        return true
    }

    /** Runs posted actions for [ms] milliseconds. */
    fun runFor(ms: Long) {
        runUntil(ms) { false }
    }
}

/** Sample buffers for the ring tests. */
internal object SinkTestData {
    fun constant(frames: Int, value: Float): Float32Array {
        return Float32Array(FloatArray(frames * 2) { value })
    }
}

/** Records [SynthPlayer] events with wall-clock timestamps. */
@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
internal class PlayerProbe(player: SynthPlayer) {
    private val _start = System.nanoTime()
    var ready = false
    var bankLoaded = false
    var midiLoaded = false
    var finished = 0
    var state = PlayerState.Paused
    var stopped = false
    val positionWallMs = ArrayList<Double>()
    val positionTimeMs = ArrayList<Double>()
    val positionTick = ArrayList<Double>()

    init {
        player.ready.on { ready = true }
        player.bankLoaded.on { bankLoaded = true }
        player.midiLoaded.on { midiLoaded = true }
        player.playbackEnded.on { finished++ }
        player.stateChanged.on { e ->
            state = e.state
            stopped = e.stopped
        }
        player.positionChanged.on { p ->
            positionWallMs.add((System.nanoTime() - _start) / 1e6)
            positionTimeMs.add(p.currentTime)
            positionTick.add(p.currentTick)
        }
    }

    val positionCount: Int
        get() = positionTimeMs.size

    val lastTimeMs: Double
        get() = if (positionTimeMs.isEmpty()) -1.0 else positionTimeMs[positionTimeMs.size - 1]

    val lastTick: Double
        get() = if (positionTick.isEmpty()) -1.0 else positionTick[positionTick.size - 1]
}
