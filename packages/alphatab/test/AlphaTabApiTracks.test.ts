import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

describe('AlphaTabApiTracksTests', () => {
    it('track-indexes-outside-the-score-are-ignored', () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.Disabled;
        const platform = new TestPlatformFacade();
        platform.host.width = 800;
        const api = TestUiFacade.createTestApi(platform, settings);
        const score = ScoreLoader.loadAlphaTex('\\track "A" C4 \\track "B" D4', settings);

        api.renderScore(score, [1, 2, -1, 5]);
        expect(api.tracks.length).toBe(1);
        expect(api.tracks[0]).toBe(score.tracks[1]);

        api.destroy();
    });
});
