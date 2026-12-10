package alphaTab.platform.jvm

import alphaTab.alphaSynth.platform.JavaThreadSynthOutput
import alphaTab.alphaSynth.platform.NanoTimeSynthClock
import alphaTab.alphaSynth.platform.SpscAudioSink
import alphaTab.alphaSynth.player.AlphaSynthWorkerMessage
import alphaTab.alphaSynth.player.SynthOutputDevice
import alphaTab.core.ecmaScript.ArrayBuffer
import alphaTab.synth.ISynthOutputDevice
import alphaTab.synth.player.IPlayerClock
import alphaTab.synth.player.ISynthPlayerOutput
import alphaTab.synth.player.ISynthPlayerOutputFactory
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import kotlin.math.max
import kotlin.math.roundToLong

/**
 * The audio device a synthesizer player plays on: pulls the rendered audio from a [SpscAudioSink]
 * for the lifetime of the player and optionally routes it to a selectable output device.
 *
 * Opened by the opener given to `AlphaSynth.createWithAudioDevice` (on Android the `AlphaTabView`
 * opens an `AudioTrackSynthDevice`) for every synthesizer output of a player, and closed when the
 * player is destroyed, before its synthesis thread stops. The device keeps pulling while the player
 * is paused or stopped: pause, stop and seek are applied in the ring, and reported positions only
 * advance while the device pulls.
 */
@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
public interface ISynthAudioDevice : AutoCloseable {
    /** Lists the selectable output devices; empty where the device cannot be chosen. */
    public suspend fun enumerateOutputDevices(): alphaTab.collections.List<ISynthOutputDevice>

    /** Routes the audio to the device with the [ISynthOutputDevice.deviceId] of [device], or to the system default for `null`. */
    public suspend fun setOutputDevice(device: ISynthOutputDevice?)

    /** The selected device, `null` for the system default. */
    public suspend fun getOutputDevice(): ISynthOutputDevice?
}

/**
 * The JVM [ISynthPlayerOutput]: a [JavaThreadSynthOutput] plus, for synthesized playback, the
 * [ISynthAudioDevice] pulling from its ring. Device selection goes to the device; without one the
 * output has no devices.
 */
@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
internal class JavaSynthPlayerOutput(
    val output: JavaThreadSynthOutput,
    device: ISynthAudioDevice?
) : ISynthPlayerOutput {
    /** Read by device selection, which may run on another thread than [destroy]. */
    @Volatile
    private var device: ISynthAudioDevice? = device

    override val sampleRate: Double
        get() = output.sampleRate

    override var onMessage: ((arg1: AlphaSynthWorkerMessage) -> Unit)?
        get() = output.onMessage
        set(value) {
            output.onMessage = value
        }

    override fun sendMessage(msg: AlphaSynthWorkerMessage, transfer: alphaTab.collections.List<ArrayBuffer>) {
        output.sendMessage(msg, transfer)
    }

    override fun activate() {
        output.activate()
    }

    override suspend fun enumerateOutputDevices(): alphaTab.collections.List<SynthOutputDevice> {
        val d = device ?: return output.enumerateOutputDevices()
        val result = alphaTab.collections.List<SynthOutputDevice>()
        for (selectable in d.enumerateOutputDevices()) {
            result.push(toSynthOutputDevice(selectable))
        }
        return result
    }

    override suspend fun setOutputDevice(device: SynthOutputDevice?) {
        val d = this.device
        if (d != null) {
            d.setOutputDevice(if (device == null) null else alphaTab.synth.player.SynthPlayerOutputDevice(device))
        } else {
            output.setOutputDevice(device)
        }
    }

    override suspend fun getOutputDevice(): SynthOutputDevice? {
        val d = device ?: return output.getOutputDevice()
        val selected = d.getOutputDevice() ?: return null
        return toSynthOutputDevice(selected)
    }

    private fun toSynthOutputDevice(device: ISynthOutputDevice): SynthOutputDevice =
        SynthOutputDevice(device.deviceId, device.label, device.isDefault)

    /** Stops the device, then the synthesis thread. */
    override fun destroy() {
        device?.close()
        device = null
        output.close()
    }
}

/**
 * Creates the synthesizer outputs on the JVM: synthesis threads ([JavaThreadSynthOutput]) whose
 * replies are posted to the UI thread, with an [ISynthAudioDevice] for synthesized playback.
 *
 * @param postToMain Runs an action on the UI thread, asynchronously.
 * @param openDevice Opens the audio device pulling from a ring at a sample rate (`null`: the player
 * renders but nothing plays).
 */
@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
internal class JavaSynthPlayerOutputFactory(
    private val postToMain: (() -> Unit) -> Unit,
    private val openDevice: (SpscAudioSink, Int) -> ISynthAudioDevice?
) : ISynthPlayerOutputFactory {
    companion object {
        /** The sample rate synthesized playback renders and the device plays at. */
        const val SAMPLE_RATE: Int = 44100

        /** Ring size of outputs nobody plays; they only carry the control messages. */
        private const val SILENT_BUFFER_TIME_MILLISECONDS: Double = 100.0
    }

    override fun createAudioOutput(settings: alphaTab.Settings): ISynthPlayerOutput {
        val output = JavaThreadSynthOutput(
            SAMPLE_RATE.toDouble(),
            settings.player.bufferTimeInMilliseconds,
            postToMain
        )
        val device = try {
            openDevice(output.sink, SAMPLE_RATE)
        } catch (e: Throwable) {
            output.close()
            throw e
        }
        return JavaSynthPlayerOutput(output, device)
    }

    override fun createSilentOutput(sampleRate: Double): ISynthPlayerOutput =
        JavaSynthPlayerOutput(JavaThreadSynthOutput(sampleRate, SILENT_BUFFER_TIME_MILLISECONDS, postToMain), null)

    override fun createClock(): IPlayerClock = JavaPlayerClock(postToMain)
}

/**
 * The JVM clock of a player following a media: the time of [NanoTimeSynthClock], which the
 * synthesis threads read too, and a scheduled tick posted to the UI thread. Start and stop are
 * called on the UI thread; a tick posted before a stop or restart is dropped when it runs.
 *
 * @param postToMain Runs an action on the UI thread, asynchronously.
 */
@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
internal class JavaPlayerClock(private val postToMain: (() -> Unit) -> Unit) : IPlayerClock {
    companion object {
        /** One daemon thread schedules the ticks of all player clocks; it only posts them. */
        private val scheduler: ScheduledExecutorService by lazy {
            Executors.newSingleThreadScheduledExecutor { runnable ->
                Thread(runnable, "alphaTab player clock").apply { isDaemon = true }
            }
        }
    }

    @Volatile
    private var generation: Int = 0
    private var future: ScheduledFuture<*>? = null

    override fun now(): Double = NanoTimeSynthClock.milliseconds()

    override fun startTicking(intervalMs: Double, onTick: () -> Unit) {
        stopTicking()
        val ticking = generation
        val period = max(1L, intervalMs.roundToLong())
        future = scheduler.scheduleAtFixedRate({
            postToMain {
                if (generation == ticking) {
                    onTick()
                }
            }
        }, period, period, TimeUnit.MILLISECONDS)
    }

    override fun stopTicking() {
        generation++
        future?.cancel(false)
        future = null
    }
}
