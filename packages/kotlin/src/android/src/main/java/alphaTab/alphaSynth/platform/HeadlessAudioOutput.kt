package alphaTab.alphaSynth.platform

import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.locks.LockSupport

/**
 * Device-less audio output: a thread that pulls fixed quanta from a [SpscAudioSink] at the
 * real-time rate of the sample rate, as an audio callback would.
 *
 * Quanta are scheduled against [System.nanoTime], so the long-term consumption rate is exact
 * whatever the sleep granularity; after a stall of more than 100 ms the schedule restarts instead
 * of catching up in a burst. Used by tests and by hosts without an audio device (servers, CI).
 * The pulled audio can be observed through [quantumRendered].
 *
 * @param sink Ring to pull from.
 * @param sampleRate Frames per second of wall-clock time.
 * @param quantumFrames Frames per simulated callback.
 */
@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
internal class HeadlessAudioOutput(
    private val sink: SpscAudioSink,
    private val sampleRate: Double,
    private val quantumFrames: Int
) : AutoCloseable {
    private val _buffer = FloatArray(quantumFrames * 2)
    private val _framesPulled = AtomicLong(0)
    private var _thread: Thread? = null

    @Volatile
    private var _stopped = false

    /**
     * Called on the output thread with every pulled quantum (interleaved stereo, valid until the
     * callback returns).
     */
    @Volatile
    public var quantumRendered: ((FloatArray, Int) -> Unit)? = null

    /** Frames pulled so far, including silence. */
    public val framesPulled: Long
        get() = _framesPulled.get()

    /** Starts pulling. */
    public fun start() {
        if (_thread != null) {
            return
        }
        _stopped = false
        val thread = Thread({ run() }, "alphaSynth headless output")
        thread.isDaemon = true
        thread.priority = Thread.MAX_PRIORITY
        _thread = thread
        thread.start()
    }

    /** Stops pulling and waits for the output thread to exit. */
    override fun close() {
        _stopped = true
        _thread?.join()
        _thread = null
    }

    private fun run() {
        val quantumNanos = quantumFrames * 1_000_000_000.0 / sampleRate
        var origin = System.nanoTime()
        var quanta = 0L
        while (!_stopped) {
            val now = System.nanoTime()
            var due = origin + (quanta * quantumNanos).toLong()
            if (now - due > 100_000_000L) {
                origin = now
                quanta = 0
                due = now
            }
            if (now >= due) {
                sink.read(_buffer, 0, quantumFrames)
                _framesPulled.addAndGet(quantumFrames.toLong())
                quantumRendered?.invoke(_buffer, quantumFrames)
                quanta++
                continue
            }
            LockSupport.parkNanos(due - now)
        }
    }
}
