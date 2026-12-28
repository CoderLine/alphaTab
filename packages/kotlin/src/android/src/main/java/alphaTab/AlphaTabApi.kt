package alphaTab

import alphaTab.platform.android.AndroidEnvironment
import alphaTab.platform.android.AndroidPlatformFacade
import alphaTab.platform.shim.PlatformBinding
import android.content.Context

/**
 * The alphaTab engine on Android without a view of its own: it loads, lays out, renders and plays
 * scores, and the alphaTab controls display it.
 *
 * The engine outlives its hosts. Keep it where state survives configuration changes, typically a
 * `ViewModel`, and call [destroy] when it is no longer needed (e.g. in `onCleared`). Hosts attach
 * and detach as they come and go; while no host is attached the engine keeps playing and keeps the
 * layout, and the next host shows it without reloading.
 *
 * @param context Any context; the engine keeps only its application context.
 * @param settings The settings of the engine, available as [settings] afterwards. The default is
 *   [ControlDefaults.createSettings], the settings of the alphaTab controls: the player enabled, with
 *   cursors, seek by tap and playback range selection.
 * @since 1.10.0
 */
public class AlphaTabApi private constructor(
    private val facade: AndroidPlatformFacade<Settings>,
    settings: Settings
) : AlphaTabApiBase<Settings>(PlatformBinding(facade) { it }, settings) {
    public constructor(context: Context, settings: Settings = ControlDefaults.createSettings()) :
        this(createFacade(context), settings)

    /**
     * Whether the engine requests the audio focus when playback starts, abandons it on pause, and
     * pauses when another app takes the focus or the headphones are unplugged. Turn it off when
     * the app manages the audio focus itself, e.g. through a `MediaSession`. Default: `true`.
     */
    public var handleAudioFocus: Boolean
        get() = facade.handleAudioFocus
        set(value) {
            facade.handleAudioFocus = value
        }

    private companion object {
        fun createFacade(context: Context): AndroidPlatformFacade<Settings> {
            AndroidEnvironment.initializeAndroid(context)
            return AndroidPlatformFacade(context)
        }
    }
}
