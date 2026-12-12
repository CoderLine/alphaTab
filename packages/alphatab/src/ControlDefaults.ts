import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';

/**
 * The defaults the alphaTab controls apply to the engines they create.
 * @since 1.10.0
 * @public
 */
export class ControlDefaults {
    /**
     * The settings of an engine a control creates when none are given: the player in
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
