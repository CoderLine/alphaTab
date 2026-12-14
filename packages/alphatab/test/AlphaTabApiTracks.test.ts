import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import { TestPlatform } from 'test/TestPlatform';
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

    /** The mix factor the synthesizer of `platform` got last for `channel`; 1 without any. */
    function mixFactor(platform: TestPlatformFacade, channel: number): number {
        let factor = 1;
        for (const msg of platform.synthOutputs.last.sentOf('alphasynth.setVolume')) {
            if (msg.cmd === 'alphasynth.setVolume' && msg.channel === channel) {
                factor = msg.volume;
            }
        }
        return factor;
    }

    it('track-mix-factor-starts-at-1-and-survives-reloads-of-the-same-score', async () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.EnabledSynthesizer;
        const platform = new TestPlatformFacade();
        platform.host.width = 800;
        const api = TestUiFacade.createTestApi(platform, settings);
        const score = ScoreLoader.loadAlphaTex('\\track "A" { volume 8 } C4 \\track "B" D4', settings);
        const soundFont = await TestPlatform.loadFile('test-data/audio/default.sf2');
        api.renderScore(score);
        api.loadSoundFont(soundFont, false);
        platform.synthOutputs.last.runPending();
        expect(api.isReadyForPlayback).toBe(true);

        // the notated volume reaches the synthesizer as MIDI volume only
        const info = score.tracks[0].playbackInfo;
        expect(info.volume).toBe(8);
        expect(mixFactor(platform, info.primaryChannel)).toBe(1);
        expect(mixFactor(platform, info.secondaryChannel)).toBe(1);

        api.changeTrackVolume([score.tracks[0]], 0.25);
        api.loadMidiForScore();
        api.loadSoundFont(soundFont, false);
        platform.synthOutputs.last.runPending();
        expect(api.isReadyForPlayback).toBe(true);
        expect(mixFactor(platform, info.primaryChannel)).toBe(0.25);
        expect(mixFactor(platform, info.secondaryChannel)).toBe(0.25);

        // the next file starts at its notated level
        const next = ScoreLoader.loadAlphaTex('\\track "A" C4', settings);
        api.renderScore(next);
        expect(next.tracks[0].playbackInfo.primaryChannel).toBe(info.primaryChannel);
        expect(mixFactor(platform, info.primaryChannel)).toBe(1);
        expect(mixFactor(platform, info.secondaryChannel)).toBe(1);
        api.destroy();
    });
});
