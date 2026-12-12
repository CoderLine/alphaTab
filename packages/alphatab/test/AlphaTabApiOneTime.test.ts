/**
 * The release of the resources `playBeat`/`playNote` keep: on request and after the idle
 * time of `player.oneTimeSynthesizerIdleTimeoutInMilliseconds`.
 *
 * @target web
 */
import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import type { InProcessSynthOutput } from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

/**
 * A throttle the test fires by hand.
 * @internal
 */
class ManualThrottle {
    public readonly action: () => void;
    public readonly delay: number;
    public calls: number = 0;

    public constructor(action: () => void, delay: number) {
        this.action = action;
        this.delay = delay;
    }
}

/**
 * @internal
 */
class ManualThrottlePlatform extends TestPlatformFacade {
    public readonly throttles: ManualThrottle[] = [];

    public override throttle(action: () => void, delay: number): () => void {
        const throttle = new ManualThrottle(action, delay);
        this.throttles.push(throttle);
        return () => {
            throttle.calls++;
        };
    }

    /** The throttles of the one-time release (the resize throttle has a far shorter delay). */
    public get releaseThrottles(): ManualThrottle[] {
        return this.throttles.filter(t => t.delay >= 10000);
    }
}

describe('AlphaTabApiOneTimeTests', () => {
    async function flush(): Promise<void> {
        for (let i = 0; i < 5; i++) {
            await new Promise<void>(resolve => setImmediate(resolve));
        }
    }

    async function createApi(): Promise<[AlphaTabApiBase<unknown>, ManualThrottlePlatform, InProcessSynthOutput]> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.useWorkers = false;
        settings.player.playerMode = PlayerMode.EnabledSynthesizer;
        const facade = new ManualThrottlePlatform();
        facade.host.width = 1300;
        const api = TestUiFacade.createTestApi(facade, settings);
        await flush();
        const output = facade.synthOutputs.last as InProcessSynthOutput;
        api.player!.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        const rendered = Promise.withResolvers<void>();
        api.postRenderFinished.on(() => rendered.resolve());
        api.renderScore(ScoreLoader.loadAlphaTex('C4.4 D4.4', settings));
        await rendered.promise;
        await flush();
        output.runPending();
        return [api, facade, output];
    }

    function beat(api: AlphaTabApiBase<unknown>) {
        return api.score!.tracks[0].staves[0].bars[0].voices[0].beats[0];
    }

    it('release-on-request', async () => {
        const [api, , output] = await createApi();
        api.playBeat(beat(api));
        api.releaseOneTimeSynthesizer();
        expect(output.sentOf('alphasynth.releaseOneShot').length).toBe(1);
        expect(output.handler.oneShotRenderer).toBeNull();
        api.destroy();
    });

    it('idle-release-after-last-preview', async () => {
        const [api, facade, output] = await createApi();
        api.playBeat(beat(api));
        api.playNote(beat(api).notes[0]);
        expect(output.sink.oneShots.length).toBe(2);
        expect(facade.releaseThrottles.length).toBe(1);
        const throttle = facade.releaseThrottles[0];
        expect(throttle.delay).toBe(60000);
        expect(throttle.calls).toBe(2);
        expect(output.sentOf('alphasynth.releaseOneShot').length).toBe(0);
        expect(output.handler.oneShotRenderer).not.toBeNull();

        throttle.action();
        expect(output.sentOf('alphasynth.releaseOneShot').length).toBe(1);
        expect(output.handler.oneShotRenderer).toBeNull();
        api.destroy();
    });

    it('idle-release-clamped-to-10-seconds', async () => {
        const [api, facade] = await createApi();
        api.settings.player.oneTimeSynthesizerIdleTimeoutInMilliseconds = 2000;
        api.playBeat(beat(api));
        expect(facade.releaseThrottles.length).toBe(1);
        expect(facade.releaseThrottles[0].delay).toBe(10000);
        api.settings.player.oneTimeSynthesizerIdleTimeoutInMilliseconds = 20000;
        api.playBeat(beat(api));
        expect(facade.releaseThrottles.length).toBe(2);
        expect(facade.releaseThrottles[1].delay).toBe(20000);
        api.destroy();
    });

    it('idle-release-never-with-minus-one', async () => {
        const [api, facade, output] = await createApi();
        api.playBeat(beat(api));
        const armed = facade.releaseThrottles[0];
        api.settings.player.oneTimeSynthesizerIdleTimeoutInMilliseconds = -1;
        api.playBeat(beat(api));
        expect(armed.calls).toBe(1);
        expect(facade.releaseThrottles.length).toBe(1);
        // a release armed before the change does not fire either
        armed.action();
        expect(output.sentOf('alphasynth.releaseOneShot').length).toBe(0);
        api.destroy();
    });
});
