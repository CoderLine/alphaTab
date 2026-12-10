package alphaTab.platform.android

import alphaTab.alphaSynth.platform.SpscAudioSink
import alphaTab.alphaSynth.platform.android.AudioTrackSynthOutput
import alphaTab.platform.jvm.ISynthAudioDevice
import alphaTab.synth.ISynthOutputDevice
import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager

/**
 * The Android device of the synthesizer player: an `AudioTrack` playing the ring of the synthesis
 * thread, routable to the output devices of the [AudioManager]. The `AlphaTabView` plays through it;
 * without a view it is the device of `AlphaSynth.createWithAudioDevice`:
 *
 * ```kotlin
 * val player = AlphaSynth.createWithAudioDevice(settings, { main.post(it) }) { sink, sampleRate ->
 *     AudioTrackSynthDevice(context, sink, sampleRate)
 * }
 * ```
 *
 * The device plays from creation to [close]. Device selection may run on any thread (a player
 * following a media applies a device chosen before its synthesizer existed in a coroutine of its
 * own) and is ignored once the device is closed.
 *
 * @param context The context whose [AudioManager] lists the output devices.
 * @param sink The ring the device plays from.
 * @param sampleRate The sample rate of the ring (Hz).
 * @since 1.10.0
 */
@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
public class AudioTrackSynthDevice(
    private val context: Context,
    sink: SpscAudioSink,
    sampleRate: Int
) : ISynthAudioDevice {
    private val _output = AudioTrackSynthOutput(sink, sampleRate)
    private val _lock = Any()

    @Volatile
    private var _selected: ISynthOutputDevice? = null
    private var _closed = false

    init {
        _output.start()
    }

    private fun devices(): kotlin.collections.List<AudioDeviceInfo> {
        val audioService = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager?
            ?: return emptyList()
        return audioService.getDevices(AudioManager.GET_DEVICES_OUTPUTS).filter { it.isSink }
    }

    override suspend fun enumerateOutputDevices(): alphaTab.collections.List<ISynthOutputDevice> =
        alphaTab.collections.List(devices().map {
            AudioTrackOutputDevice(it.id.toString(), it.productName.toString())
        })

    override suspend fun setOutputDevice(device: ISynthOutputDevice?) {
        val info = devices().firstOrNull { device != null && it.id.toString() == device.deviceId }
        synchronized(_lock) {
            if (_closed) {
                return
            }
            _output.setOutputDevice(info)
            _selected = device
        }
    }

    override suspend fun getOutputDevice(): ISynthOutputDevice? = _selected

    override fun close() {
        synchronized(_lock) {
            _closed = true
            _output.close()
        }
    }
}

/** An output device of the [AudioManager]. */
@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
private class AudioTrackOutputDevice(override val deviceId: String, override val label: String) : ISynthOutputDevice {
    override val isDefault: Boolean = false
}
