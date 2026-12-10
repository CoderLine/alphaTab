package alphaTab.synth

import alphaTab.Settings
import alphaTab.alphaSynth.platform.SpscAudioSink
import alphaTab.platform.jvm.ISynthAudioDevice
import alphaTab.platform.jvm.JavaSynthPlayerOutputFactory
import alphaTab.synth.player.ISynthPlayerOutputFactory
import alphaTab.synth.player.SynthPlayerFactory

@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
internal class AlphaSynthPartials {
    companion object {
        /** Synthesis threads without audio device; their replies are delivered on the synthesis threads. */
        internal fun _createPlatformOutputs(@Suppress("UNUSED_PARAMETER") settings: Settings): ISynthPlayerOutputFactory =
            JavaSynthPlayerOutputFactory({ action -> action() }) { _, _ -> null }

        internal fun _createPlatformBackingTrackPlayer(
            @Suppress("UNUSED_PARAMETER") outputs: ISynthPlayerOutputFactory,
            @Suppress("UNUSED_PARAMETER") settings: Settings
        ): IAlphaSynth? = null
    }
}

/**
 * Creates the player alphaTab itself uses, playing through the audio device opened by
 * [openAudioDevice].
 *
 * The player synthesizes on threads of its own. [AlphaSynth.createWithPlatformOutput] is this
 * factory without audio device. No SoundFont is loaded: call [IAlphaSynth.loadSoundFont] once the
 * player is ready.
 *
 * ```kotlin
 * import alphaTab.synth.createWithAudioDevice
 *
 * val settings = Settings()
 * settings.player.playerMode = PlayerMode.EnabledSynthesizer
 * val main = Handler(Looper.getMainLooper())
 * val player = AlphaSynth.createWithAudioDevice(settings, { main.post(it) }) { sink, sampleRate ->
 *     AudioTrackSynthDevice(context, sink, sampleRate)
 * }
 * ```
 *
 * @param settings The settings of the player: `player.playerMode` (`Disabled` by default) selects
 * the player, `player.bufferTimeInMilliseconds` sizes the ring the device pulls from.
 * @param postToMain Runs an action on the thread the player's events are raised on, asynchronously
 * (for example the Android main looper). The JVM has no such thread of its own.
 * @param openAudioDevice Opens the audio device of a player: it pulls interleaved stereo frames from
 * the given ring at the given sample rate (Hz) until it is closed. Called once per synthesizer
 * output, on the creating thread; `null` lets that output render without being heard. On Android,
 * `alphaTab.platform.android.AudioTrackSynthDevice` plays through an `AudioTrack`.
 * @return The player; it is not an instance of [AlphaSynth].
 * @throws alphaTab.AlphaTabError For `PlayerMode.Disabled` and the backing-track modes, for which
 * the core package has no output.
 * @since 1.10.0
 */
@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
public fun AlphaSynth.Companion.createWithAudioDevice(
    settings: Settings,
    postToMain: (() -> Unit) -> Unit,
    openAudioDevice: (SpscAudioSink, Int) -> ISynthAudioDevice?
): IAlphaSynth = SynthPlayerFactory.createForPlayerMode(
    { JavaSynthPlayerOutputFactory(postToMain, openAudioDevice) },
    settings
) { _, _ -> null }
