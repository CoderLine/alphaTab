package alphaTab.synth

/**
 * The audio device a synthesizer player plays on: pulls the rendered audio from a [SynthAudioSink]
 * for the lifetime of the player and optionally routes it to a selectable output device.
 *
 * Opened by the opener given to `AlphaSynth.createWithAudioDevice` (on Android the `AlphaTabView`
 * opens an `AudioTrackSynthDevice`) for every synthesizer output of a player, and closed when the
 * player is destroyed, before its synthesis thread stops. The device keeps pulling while the player
 * is paused or stopped: pause, stop and seek are applied in the ring, and reported positions only
 * advance while the device pulls.
 * @since 1.10.0
 */
public interface ISynthAudioDevice : AutoCloseable {
    /** Lists the selectable output devices; empty where the device cannot be chosen. */
    public suspend fun enumerateOutputDevices(): alphaTab.collections.List<ISynthOutputDevice>

    /** Routes the audio to the device with the [ISynthOutputDevice.deviceId] of [device], or to the system default for `null`. */
    public suspend fun setOutputDevice(device: ISynthOutputDevice?)

    /** The selected device, `null` for the system default. */
    public suspend fun getOutputDevice(): ISynthOutputDevice?
}
