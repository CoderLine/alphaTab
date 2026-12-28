package alphaTab.alphaSynth.platform

import alphaTab.alphaSynth.core.audio.ogg.VorbisDecoder
import alphaTab.alphaSynth.player.AlphaSynthWorkerMessage
import alphaTab.alphaSynth.player.ISynthAudioSink
import alphaTab.alphaSynth.player.SynthWorkerHandler
import alphaTab.alphaSynth.player.SynthWorkerOutput
import alphaTab.core.ecmaScript.Float32Array
import alphaTab.synth.SynthAudioSink
import java.util.ArrayDeque
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.locks.LockSupport

/** The producer side of a [SynthAudioSink] for the [SynthWorkerHandler]. */
private class SynthAudioSinkProducer(private val _sink: SynthAudioSink) : ISynthAudioSink {
    override val writableFrames: Double
        get() = _sink.writableFrames

    override fun write(samples: Float32Array, frames: Double) {
        _sink.write(samples, frames)
    }

    override fun commit() {
        _sink.commit()
    }

    override fun flush(fadeFrames: Double): Double = _sink.flush(fadeFrames)

    override fun playOneShot(samples: Float32Array, frames: Double, fadeFrames: Double) {
        _sink.playOneShot(samples, frames, fadeFrames)
    }
}

/**
 * Runs a [SynthWorkerHandler] on a dedicated Java thread, the native counterpart of the web
 * `SynthWorkerHost`.
 *
 * The thread owns the handler and the producer side of its [SynthAudioSink]. It runs an event loop
 * modelled on a Web Worker: control messages from [post] (any thread) are tasks;
 * `scheduleMicrotask` callbacks run after the current task; `scheduleTimeout` callbacks run after
 * pending messages and audio signals, so render bursts never hold back control messages. When the
 * audio thread consumes frames it unparks the loop, which forwards the sink's reports to
 * [SynthWorkerHandler.onSamplesPlayed] and calls [SynthWorkerHandler.requestRender]. The thread
 * parks ([LockSupport]) while idle.
 *
 * Messages to the main side go to `_sendToMain` on the worker thread; the caller marshals them to
 * its UI thread ([JavaThreadSynthOutput]). Exceptions thrown by the handler are reported through
 * [onError] and do not stop the thread.
 *
 * @param sampleRate Device sample rate the engine renders at.
 * @param bufferTimeMilliseconds Ring size, the audio buffered ahead of the device.
 * @param _sendToMain Receives every handler message, on the worker thread.
 */
internal class JavaThreadSynthWorker(
    private val sampleRate: Double,
    bufferTimeMilliseconds: Double,
    private val _sendToMain: (AlphaSynthWorkerMessage) -> Unit
) : SynthWorkerOutput, AutoCloseable {
    /** The ring the device output reads from ([SynthAudioSink.read]). */
    public val sink: SynthAudioSink = SynthAudioSink(sampleRate, bufferTimeMilliseconds)

    /** The hosted handler. Only touch it from the worker thread. */
    public val handler: SynthWorkerHandler = SynthWorkerHandler(VorbisDecoder()).also {
        it.clock = NanoTimeSynthClock
    }

    /** Called on the worker thread when the handler throws. */
    @Volatile
    public var onError: ((Throwable) -> Unit)? = null

    private val _messages = ConcurrentLinkedQueue<AlphaSynthWorkerMessage>()
    private val _microtasks = ArrayDeque<() -> Unit>()
    private val _timeouts = ArrayDeque<() -> Unit>()
    private val _audioSignal = AtomicBoolean(false)
    private val _messagesPosted = AtomicLong(0)
    private val _messagesHandled = AtomicLong(0)
    private val _errorCount = AtomicLong(0)
    private val _report = LongArray(2)

    @Volatile
    private var _stopped = false
    private val _thread: Thread = Thread({ run() }, "alphaSynth worker")

    init {
        sink.dataConsumed = { signalAudio() }
        _thread.isDaemon = true
        _thread.priority = Thread.MAX_PRIORITY - 1
        _thread.start()
    }

    /** Control messages posted so far. */
    public val messagesPosted: Long
        get() = _messagesPosted.get()

    /** Control messages handled so far. */
    public val messagesHandled: Long
        get() = _messagesHandled.get()

    /** Exceptions thrown by the handler so far. */
    public val errorCount: Long
        get() = _errorCount.get()

    /** True when called on the worker thread. */
    public val isWorkerThread: Boolean
        get() = Thread.currentThread() === _thread

    /** Queues a control message for the handler. Thread-safe. */
    public fun post(message: AlphaSynthWorkerMessage) {
        _messages.add(message)
        _messagesPosted.incrementAndGet()
        LockSupport.unpark(_thread)
    }

    /** Stops the thread after the current task and waits for it to exit. */
    override fun close() {
        if (_stopped) {
            return
        }
        _stopped = true
        sink.dataConsumed = null
        LockSupport.unpark(_thread)
        if (!isWorkerThread) {
            _thread.join()
        }
    }

    private fun signalAudio() {
        _audioSignal.set(true)
        LockSupport.unpark(_thread)
    }

    private fun run() {
        guard { handler.init(SynthAudioSinkProducer(sink), sampleRate, this) }
        runMicrotasks()
        while (!_stopped) {
            var worked = false
            while (!_stopped) {
                val message = _messages.poll() ?: break
                guard { handler.handleMessage(message) }
                _messagesHandled.incrementAndGet()
                runMicrotasks()
                worked = true
            }
            if (_audioSignal.getAndSet(false)) {
                deliverReports()
                guard { handler.requestRender() }
                runMicrotasks()
                worked = true
            }
            val due = _timeouts.size
            var i = 0
            while (i < due && !_stopped) {
                guard(_timeouts.poll()!!)
                runMicrotasks()
                worked = true
                i++
            }
            if (!worked && !_stopped) {
                // A permit from an unpark since the last park makes this return at once.
                LockSupport.park(this)
            }
        }
        guard { handler.destroy() }
    }

    private fun deliverReports() {
        while (sink.tryTakeReport(_report)) {
            try {
                handler.onSamplesPlayed(_report[0].toDouble(), _report[1].toDouble())
            } catch (e: Throwable) {
                reportError(e)
            }
            runMicrotasks()
        }
    }

    private fun runMicrotasks() {
        while (true) {
            val task = _microtasks.poll() ?: break
            guard(task)
        }
    }

    private inline fun guard(action: () -> Unit) {
        try {
            action()
        } catch (e: Throwable) {
            reportError(e)
        }
    }

    private fun reportError(e: Throwable) {
        _errorCount.incrementAndGet()
        onError?.invoke(e)
    }

    override fun sendToMain(msg: AlphaSynthWorkerMessage) {
        _sendToMain.invoke(msg)
    }

    override fun scheduleMicrotask(callback: () -> Unit) {
        _microtasks.add(callback)
    }

    override fun scheduleTimeout(callback: () -> Unit) {
        _timeouts.add(callback)
    }
}
