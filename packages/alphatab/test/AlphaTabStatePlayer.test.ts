/**
 * The readiness for playback and the player state of {@link AlphaTabState}, with the in-process synthesizer.
 *
 * @target web
 */
import { AlphaTabStateProperty } from '@coderline/alphatab/AlphaTabState';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import type { InProcessSynthOutput } from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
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
        const facade = new TestPlatformFacade();
        facade.host.width = 800;
        const api = TestUiFacade.createTestApi(facade, settings);
        const state = api.state;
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

    it('position-and-playback-range-follow-the-player', async () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.EnabledSynthesizer;
        const facade = new TestPlatformFacade();
        facade.host.width = 800;
        const api = TestUiFacade.createTestApi(facade, settings);
        const state = api.state;
        const changed: AlphaTabStateProperty[] = [];
        state.changed.on(p => {
            changed.push(p);
        });
        await flush();
        const output = facade.synthOutputs.last as InProcessSynthOutput;

        api.player!.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        api.tex('\\tempo 120 C4.4 D4.4 E4.4 F4.4 | C4.4 D4.4 E4.4 F4.4');
        await flush();
        output.runPending();
        await flush();
        expect(state.position.currentTick).toBe(0);
        expect(state.position.endTick).toBe(7680);
        expect(state.position.endTime).toBeGreaterThan(0);

        const range = new PlaybackRange();
        range.startTick = 960;
        range.endTick = 2880;
        api.playbackRange = range;
        await flush();
        expect(state.playbackRange!.startTick).toBe(960);
        expect(state.playbackRange!.endTick).toBe(2880);
        expect(changed).toContain(AlphaTabStateProperty.PlaybackRange);

        api.playbackRange = null;
        await flush();
        expect(state.playbackRange).toBe(null);
        api.destroy();
    });
});
