/**
 * Pins that a destroyed API object no longer keeps the loaded model alive and ignores late events
 * of the components it destroyed.
 *
 * @target web
 */
import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import type { EventEmitter, EventEmitterOfT } from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import type { InitialSource } from '@coderline/alphatab/platform/IPlatformFacade';
import { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import type { ScoreRendererWrapper } from '@coderline/alphatab/rendering/ScoreRendererWrapper';
import { Settings } from '@coderline/alphatab/Settings';
import { AlphaSynth } from '@coderline/alphatab/synth/AlphaSynth';
import type { IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import { PlayerStateChangedEventArgs } from '@coderline/alphatab/synth/PlayerStateChangedEventArgs';
import { PositionChangedEventArgs } from '@coderline/alphatab/synth/PositionChangedEventArgs';
import { TestOutput } from 'test/audio/TestOutput';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class DestroyTestOutput extends TestOutput {
    public destroyCalls: number = 0;

    public override destroy(): void {
        this.destroyCalls++;
    }
}

/**
 * @internal
 */
class DestroyTestPlatform extends TestPlatformFacade {
    public player: IAlphaSynth | null = null;
    public initialRenderCalls = 0;
    /** Whether the player is the deprecated {@link AlphaSynth} on a {@link DestroyTestOutput}. */
    public useAlphaSynth: boolean = false;
    public output: DestroyTestOutput | null = null;

    public override initialSource(): InitialSource | null {
        this.initialRenderCalls++;
        return super.initialSource();
    }

    public override createWorkerPlayer(): IAlphaSynth | null {
        if (this.useAlphaSynth) {
            const output = new DestroyTestOutput();
            this.output = output;
            const synth = new AlphaSynth(output, 500);
            this.player = synth;
            return synth;
        }
        const player = super.createWorkerPlayer();
        this.player = player;
        return player;
    }
}

describe('AlphaTabApiDestroyTests', () => {
    async function flush(): Promise<void> {
        for (let i = 0; i < 5; i++) {
            await new Promise<void>(resolve => setImmediate(resolve));
        }
    }

    async function createLoadedApi(
        log: string[],
        useAlphaSynth: boolean = false
    ): Promise<{ api: AlphaTabApiBase<unknown>; facade: DestroyTestPlatform }> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.EnabledSynthesizer;
        settings.player.enableCursor = true;
        const facade = new DestroyTestPlatform();
        facade.useAlphaSynth = useAlphaSynth;
        facade.host.width = 1300;
        const api = TestUiFacade.createTestApi(facade, settings);
        await flush();

        const rendered = Promise.withResolvers<void>();
        const unsubscribe = api.postRenderFinished.on(() => rendered.resolve());
        api.renderScore(
            ScoreLoader.loadAlphaTex(
                '\\track "A" C4 D4 E4 F4 | G4 A4 B4 C5 \\track "B" C4 D4 E4 F4 | G4 A4 B4 C5',
                settings
            )
        );
        await rendered.promise;
        unsubscribe();
        await flush();

        api.error.on(e => log.push(`error:${e.message}`));
        api.renderStarted.on(() => log.push('renderStarted'));
        api.renderFinished.on(() => log.push('renderFinished'));
        api.postRenderFinished.on(() => log.push('postRenderFinished'));
        api.playerStateChanged.on(() => log.push('playerStateChanged'));
        api.playerPositionChanged.on(() => log.push('playerPositionChanged'));
        api.playerFinished.on(() => log.push('playerFinished'));
        log.length = 0;
        return { api, facade };
    }

    it('skips-initial-render-when-destroyed-before-it-runs', async () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        const destroyed = new DestroyTestPlatform();
        TestUiFacade.createTestApi(destroyed, settings).destroy();
        const alive = new DestroyTestPlatform();
        const api = TestUiFacade.createTestApi(alive, new Settings());
        await flush();

        expect(destroyed.initialRenderCalls).toBe(0);
        expect(alive.initialRenderCalls).toBe(1);
        api.destroy();
    });

    it('releases-model-references', async () => {
        const log: string[] = [];
        const { api } = await createLoadedApi(log);
        expect(api.score !== null).toBe(true);
        expect(api.tracks.length).toBe(1);
        expect(api.tickCache !== null).toBe(true);
        expect(api.boundsLookup !== null).toBe(true);
        expect(api.player !== null).toBe(true);

        api.destroy();

        expect(api.score).toBe(null);
        expect(api.tracks.length).toBe(0);
        expect(api.tickCache).toBe(null);
        expect(api.boundsLookup).toBe(null);
        expect(api.player).toBe(null);
        expect((api.renderer as ScoreRendererWrapper).instance).toBe(undefined);
    });

    it('alphasynth-releases-player-and-output', async () => {
        const log: string[] = [];
        const { api, facade } = await createLoadedApi(log, true);
        expect(api.player !== null).toBe(true);
        expect(facade.output!.destroyCalls).toBe(0);

        api.destroy();

        expect(api.player).toBe(null);
        expect(facade.output!.destroyCalls).toBe(1);
        // the destroyed synthesizer no longer serves its output
        facade.output!.next();
        expect(facade.output!.sampleCount).toBe(0);
    });

    async function testLateComponentEvents(useAlphaSynth: boolean) {
        const log: string[] = [];
        const { api, facade } = await createLoadedApi(log, useAlphaSynth);
        const player = facade.player!;
        const renderer = (api.renderer as ScoreRendererWrapper).instance!;

        api.destroy();
        await flush();
        log.length = 0;

        (player.stateChanged as EventEmitterOfT<PlayerStateChangedEventArgs>).trigger(
            new PlayerStateChangedEventArgs(PlayerState.Playing, false)
        );
        (player.positionChanged as EventEmitterOfT<PositionChangedEventArgs>).trigger(
            new PositionChangedEventArgs(0, 1000, 0, 1000, false, 120, 120)
        );
        (player.finished as EventEmitter).trigger();
        (renderer.preRender as EventEmitterOfT<boolean>).trigger(false);
        (renderer.renderFinished as EventEmitterOfT<RenderFinishedEventArgs>).trigger(new RenderFinishedEventArgs());
        (renderer.postRenderFinished as EventEmitter).trigger();
        facade.host.width = 800;
        await new Promise<void>(resolve => setTimeout(resolve, 50));
        await flush();

        expect(log.join(',')).toBe('');
        expect(api.score).toBe(null);
    }

    it('ignores-late-component-events', async () => {
        await testLateComponentEvents(false);
    });

    it('alphasynth-ignores-late-component-events', async () => {
        await testLateComponentEvents(true);
    });
});
