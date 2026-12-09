package alphaTab.platform.android

import alphaTab.alphaSynth.platform.SpscAudioSink
import alphaTab.alphaSynth.platform.android.AudioTrackSynthOutput
import alphaTab.alphaSynth.player.SynthOutputDevice
import alphaTab.platform.jvm.ISynthAudioDevice
import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager

/**
 * The Android device of the synthesizer player: an [AudioTrackSynthOutput] playing the ring of the
 * synthesis thread, routable to the output devices of the [AudioManager].
 *
 * Device selection may run on any thread (a player following a media applies a device chosen
 * before its synthesizer existed in a coroutine of its own) and is ignored once the device is
 * closed.
 */
@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
internal class AudioTrackSynthDevice(
    private val context: Context,
    sink: SpscAudioSink,
    sampleRate: Int
) : ISynthAudioDevice {
    private val _output = AudioTrackSynthOutput(sink, sampleRate)
    private val _lock = Any()

    @Volatile
    private var _selected: SynthOutputDevice? = null
    private var _closed = false

    init {
        _output.start()
    }

    private fun devices(): kotlin.collections.List<AudioDeviceInfo> {
        val audioService = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager?
            ?: return emptyList()
        return audioService.getDevices(AudioManager.GET_DEVICES_OUTPUTS).filter { it.isSink }
    }

    override suspend fun enumerateOutputDevices(): alphaTab.collections.List<SynthOutputDevice> =
        alphaTab.collections.List(devices().map { SynthOutputDevice(it.id.toString(), it.productName.toString(), false) })

    override suspend fun setOutputDevice(device: SynthOutputDevice?) {
        val info = devices().firstOrNull { device != null && it.id.toString() == device.deviceId }
        synchronized(_lock) {
            if (_closed) {
                return
            }
            _output.setOutputDevice(info)
            _selected = device
        }
    }

    override suspend fun getOutputDevice(): SynthOutputDevice? = _selected

    override fun close() {
        synchronized(_lock) {
            _closed = true
            _output.close()
        }
    }
}
