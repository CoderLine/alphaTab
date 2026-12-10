/**
 * The platform player of the web in an environment without Web Audio API (Node.js).
 *
 * @target web
 */
import { AlphaTabError } from '@coderline/alphatab/AlphaTabError';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import { AlphaSynth } from '@coderline/alphatab/synth/AlphaSynth';
import { describe, expect, it } from 'vitest';

describe('AlphaSynthPlatformOutputTests', () => {
    it('rejects-environments-without-web-audio', () => {
        const modes = [PlayerMode.EnabledSynthesizer, PlayerMode.EnabledBackingTrack, PlayerMode.EnabledExternalMedia];
        for (const mode of modes) {
            const settings = new Settings();
            settings.player.playerMode = mode;
            expect(() => AlphaSynth.createWithPlatformOutput(settings)).toThrow(AlphaTabError);
        }
    });
});
