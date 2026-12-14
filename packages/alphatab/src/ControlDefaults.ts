import { Color } from '@coderline/alphatab/model/Color';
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

    /**
     * The default fill of the cursor highlighting the played bar in the controls.
     * @internal
     */
    public static get barCursorColor(): Color {
        return new Color(255, 242, 0, 64);
    }

    /**
     * The default fill of the cursor marking the played beat in the controls.
     * @internal
     */
    public static get beatCursorColor(): Color {
        return new Color(64, 64, 255, 191);
    }

    /**
     * The default fill of the playback range selection in the controls.
     * @internal
     */
    public static get selectionColor(): Color {
        return new Color(64, 64, 255, 25);
    }
}
