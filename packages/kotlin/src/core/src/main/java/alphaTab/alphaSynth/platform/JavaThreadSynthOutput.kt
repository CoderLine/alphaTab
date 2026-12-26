@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.alphaSynth.platform

import alphaTab.alphaSynth.player.AlphaSynthWorkerMessage
import alphaTab.alphaSynth.player.ISynthOutput
import alphaTab.alphaSynth.player.ISynthOutputDevices
import alphaTab.alphaSynth.player.SynthOutputDevice
import alphaTab.core.ecmaScript.ArrayBuffer
import alphaTab.synth.SynthAudioSink

/**
 * Main-side [ISynthOutput] for the JVM and Android: connects a `SynthPlayer` to a
 * [JavaThreadSynthWorker].
 *
 * [sendMessage] queues the message for the worker thread (thread-safe; ownership of transferred
 * buffers passes to the worker, nothing is copied). Worker replies are marshalled with
 * [postToMain] (e.g. `Handler(Looper.getMainLooper())::post`), so [onMessage] and therefore every
 * `SynthPlayer` event run on the thread that callback targets. Replies that arrive before
 * [onMessage] is assigned are kept and delivered on assignment. The audio device reads [sink];
 * this class does not open a device.
 *
 * @param sampleRate Device sample rate the engine renders at.
 * @param bufferTimeMilliseconds Audio buffered ahead of the device (ring size).
 * @param postToMain Runs an action on the main (UI) thread, asynchronously.
 */
internal class JavaThreadSynthOutput(
    override val sampleRate: Double,
    bufferTimeMilliseconds: Double,
    private val postToMain: (() -> Unit) -> Unit
) : ISynthOutput, ISynthOutputDevices, AutoCloseable {
    private val _pending = ArrayList<AlphaSynthWorkerMessage>()
    private var _onMessage: ((AlphaSynthWorkerMessage) -> Unit)? = null

    /** The synthesis thread host. */
    public val worker: JavaThreadSynthWorker =
        JavaThreadSynthWorker(sampleRate, bufferTimeMilliseconds) { msg -> postToMain { deliver(msg) } }

    /** The ring a device output pulls from. */
    public val sink: SynthAudioSink
        get() = worker.sink

    override var onMessage: ((arg1: AlphaSynthWorkerMessage) -> Unit)?
        get() = _onMessage
        set(value) {
            _onMessage = value
            if (value == null) {
                return
            }
            while (_pending.isNotEmpty() && _onMessage === value) {
                value(_pending.removeAt(0))
            }
        }

    override fun sendMessage(
        msg: AlphaSynthWorkerMessage,
        transfer: alphaTab.collections.List<ArrayBuffer>
    ) {
        worker.post(msg)
    }

    /** Always empty: the audio device is opened by the host application, not by this class. */
    override suspend fun enumerateOutputDevices(): alphaTab.collections.List<SynthOutputDevice> =
        alphaTab.collections.List()

    /** No-op: device routing is the host application's concern. */
    override suspend fun setOutputDevice(device: SynthOutputDevice?) {
    }

    /** Always `null` (system default). */
    override suspend fun getOutputDevice(): SynthOutputDevice? = null

    /** No-op: the device output runs independently of the player state. */
    override fun activate() {
    }

    /** Stops the worker thread. Detach the device output first. */
    override fun close() {
        worker.close()
    }

    private fun deliver(msg: AlphaSynthWorkerMessage) {
        val handler = _onMessage
        if (handler == null || _pending.isNotEmpty()) {
            _pending.add(msg)
            return
        }
        handler(msg)
    }
}
