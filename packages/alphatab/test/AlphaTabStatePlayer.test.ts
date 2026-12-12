/**
 * The readiness for playback and the player state of {@link AlphaTabState}, with the in-process synthesizer.
 *
 * @target web
 */
import { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { AlphaTabStateProperty } from '@coderline/alphatab/AlphaTabState';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import type { InProcessSynthOutput } from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

describe('AlphaTabStatePlayerTests', () => {
    async function flush(): Promise<void> {
        for (let i = 0; i < 5; i++) {
            await new Promise<void>(resolve => setImmediate(resolve));
        }
    }

    it('readiness-and-player-state-follow-the-player', async () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.EnabledSynthesizer;
        const facade = new TestUiFacade();
        facade.rootContainer.width = 800;
        const api = new AlphaTabApiBase<unknown>(facade, settings);
        const state = api.engine.state;
        const readiness: boolean[] = [];
        state.changed.on(p => {
            if (p === AlphaTabStateProperty.IsReadyForPlayback) {
                readiness.push(state.isReadyForPlayback);
            }
        });
        await flush();
        const output = facade.synthOutputs.last as InProcessSynthOutput;

        api.player!.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        api.tex('\\tempo 240 C4.4 D4.4 E4.4 F4.4');
        await flush();
        output.runPending();
        await flush();
        expect(state.isReadyForPlayback).toBe(true);
        expect(readiness).toEqual([true]);

        const playing = Promise.withResolvers<void>();
        state.changed.on(p => {
            if (p === AlphaTabStateProperty.PlayerState && state.playerState === PlayerState.Playing) {
                playing.resolve();
            }
        });
        api.play();
        output.runPending();
        await playing.promise;
        expect(state.playerState).toBe(PlayerState.Playing);
        api.destroy();
    });
});
