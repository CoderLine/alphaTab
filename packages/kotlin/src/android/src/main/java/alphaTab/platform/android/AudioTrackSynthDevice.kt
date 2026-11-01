package alphaTab.platform.android

import alphaTab.alphaSynth.platform.SpscAudioSink
import alphaTab.alphaSynth.platform.android.AudioTrackSynthOutput
import alphaTab.alphaSynth.player.SynthOutputDevice
import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager

/**
 * The Android device of the synthesizer player: an [AudioTrackSynthOutput] playing the ring of the
 * synthesis thread, routable to the output devices of the [AudioManager].
 */
@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
internal class AudioTrackSynthDevice(
    private val context: Context,
    sink: SpscAudioSink,
    sampleRate: Int
) : ISynthAudioDevice {
    private val _output = AudioTrackSynthOutput(sink, sampleRate)
    private var _selected: SynthOutputDevice? = null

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
        _output.setOutputDevice(devices().firstOrNull { device != null && it.id.toString() == device.deviceId })
        _selected = device
    }

    override suspend fun getOutputDevice(): SynthOutputDevice? = _selected

    override fun close() {
        _output.close()
    }
}
