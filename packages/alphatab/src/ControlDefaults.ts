import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';

/**
 * The defaults the alphaTab controls apply to the API objects they create.
 * @remarks
 * The .NET controls (WPF, WinForms, Avalonia, MAUI) and the Android controls (View and Compose) apply them; the web
 * API object does not use them in 1.x.
 * @since 1.10.0
 * @public
 */
export class ControlDefaults {
    private constructor() {}

    /**
     * The settings of an API object a control creates when none are given: the player in
     * {@link PlayerMode.EnabledAutomatic}, with cursors, seek by click and playback range selection (reset by a
     * click) enabled.
     */
    public static createSettings(): Settings {
        const settings = new Settings();
        settings.player.playerMode = PlayerMode.EnabledAutomatic;
        settings.player.enableCursor = true;
        settings.player.enableSeekToClick = true;
        settings.player.enablePlaybackRangeSelection = true;
        settings.player.resetPlaybackRangeOnClick = true;
        return settings;
    }
}
