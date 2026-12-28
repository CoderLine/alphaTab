/**
 * The playback state the controls keep for the engine they create again.
 *
 * @target web
 */
import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { PlaybackRestore } from '@coderline/alphatab/PlaybackRestore';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import type { InProcessSynthOutput } from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

describe('PlaybackRestoreTests', () => {
    const tex = '\\tempo 120 C4.4 D4.4 E4.4 F4.4 | C4.4 D4.4 E4.4 F4.4 | C4.4 D4.4 E4.4 F4.4';

    async function flush(): Promise<void> {
        for (let i = 0; i < 5; i++) {
            await new Promise<void>(resolve => setImmediate(resolve));
        }
    }

    async function createApi(): Promise<{ api: AlphaTabApiBase<unknown>; output: InProcessSynthOutput }> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.EnabledSynthesizer;
        const facade = new TestPlatformFacade();
        facade.host.width = 800;
        const api = TestUiFacade.createTestApi(facade, settings);
        await flush();
        const output = facade.synthOutputs.last as InProcessSynthOutput;
        api.player!.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        return { api, output };
    }

    async function load(api: AlphaTabApiBase<unknown>, output: InProcessSynthOutput): Promise<void> {
        api.tex(tex);
        await flush();
        output.runPending();
        await flush();
    }

    it('captures-and-applies-position-range-looping-and-speed', async () => {
        const source = await createApi();
        await load(source.api, source.output);
        const range = new PlaybackRange();
        range.startTick = 960;
        range.endTick = 2880;
        source.api.playbackRange = range;
        source.api.isLooping = true;
        source.api.playbackSpeed = 0.5;
        source.api.tickPosition = 1920;
        const restore = PlaybackRestore.capture(source.api);
        expect(restore.tickPosition).toBe(1920);
        expect(restore.rangeStartTick).toBe(960);
        expect(restore.rangeEndTick).toBe(2880);
        expect(restore.isLooping).toBe(true);
        expect(restore.playbackSpeed).toBe(0.5);
        source.api.destroy();

        // a song loaded before the restore is not the restored one
        const target = await createApi();
        await load(target.api, target.output);
        restore.applyTo(target.api);
        expect(target.api.isLooping).toBe(true);
        expect(target.api.playbackSpeed).toBe(0.5);
        expect(target.api.playbackRange).toBeNull();
        expect(target.api.tickPosition).toBe(0);

        await load(target.api, target.output);
        expect(target.api.playbackRange!.startTick).toBe(960);
        expect(target.api.playbackRange!.endTick).toBe(2880);
        expect(target.api.tickPosition).toBe(1920);

        // applied once: a later song keeps its own position
        target.api.tickPosition = 0;
        await load(target.api, target.output);
        expect(target.api.tickPosition).toBe(0);
        target.api.destroy();
    });

    it('without-range-keeps-none', async () => {
        const source = await createApi();
        const restore = PlaybackRestore.capture(source.api);
        expect(restore.rangeStartTick).toBe(-1);
        restore.applyTo(source.api);
        await load(source.api, source.output);
        expect(source.api.playbackRange).toBeNull();
        source.api.destroy();
    });

    it('looping-and-speed-alone-leave-the-next-song-untouched', async () => {
        const restore = new PlaybackRestore();
        restore.tickPosition = 1920;
        restore.rangeStartTick = 960;
        restore.rangeEndTick = 2880;
        restore.isLooping = true;
        restore.playbackSpeed = 0.5;
        const target = await createApi();
        restore.applyLoopingAndSpeedTo(target.api);
        expect(target.api.isLooping).toBe(true);
        expect(target.api.playbackSpeed).toBe(0.5);
        await load(target.api, target.output);
        expect(target.api.playbackRange).toBeNull();
        expect(target.api.tickPosition).toBe(0);
        target.api.destroy();
    });
});
