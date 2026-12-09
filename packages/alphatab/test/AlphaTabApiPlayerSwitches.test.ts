import { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import {
    ExternalMediaSynthOutput,
    type IExternalMediaHandler,
    type IExternalMediaSynthOutput
} from '@coderline/alphatab/synth/ExternalMediaSynthOutput';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

/**
 * The player switches of the API (`isSynthesizerEnabled`, `isMediaEnabled`, the two volumes,
 * `useSyncPoints`) and the player modes as presets of them, on alphaTab's built-in players.
 */
describe('AlphaTabApiPlayerSwitchesTests', () => {
    /**
     * Three bars at 120 BPM (3840 ticks, 2000 ms per bar); the media starts bar 0 at 1000 ms and
     * plays at the song tempo, so media time m is song time m - 1000.
     */
    const tex = '\\tempo 120 . C4.4*4 | C4.4*4 | C4.4*4 . \\sync 0 0 1000 \\sync 2 0 5000';

    function createApi(mode: PlayerMode, attach: boolean = true): Promise<PlayerSwitchesTestFixture> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = mode;
        settings.player.enableCursor = true;
        const facade = new TestUiFacade();
        facade.rootContainer.width = 1300;
        const api = new AlphaTabApiBase<unknown>(facade, settings);
        const rendered = Promise.withResolvers<boolean>();
        api.postRenderFinished.on(() => rendered.resolve(true));
        api.renderScore(ScoreLoader.loadAlphaTex(tex, settings));
        return rendered.promise.then(() => {
            const fixture = new PlayerSwitchesTestFixture(api);
            if (attach) {
                fixture.attachHandler();
            }
            return fixture;
        });
    }

    it('media-time-reads-on-the-sync-points-and-use-sync-points-false-keeps-them-cleared', () => {
        return createApi(PlayerMode.EnabledExternalMedia).then(f => {
            // paused: every changed media time places the position at its tick
            f.handler.report(3500);
            // song time 2500 ms: tick 4800
            expect(f.api.tickPosition).toBe(4800);

            f.api.useSyncPoints = false;
            f.handler.report(3600);
            // score tempo: 3600 ms is tick 6912
            expect(f.api.tickPosition).toBe(6912);

            // a new MIDI generation keeps the sync points cleared
            f.api.loadMidiForScore();
            f.handler.report(3700);
            expect(f.api.tickPosition).toBe(7104);

            f.api.useSyncPoints = true;
            f.handler.report(3800);
            // song time 2800 ms: tick 5376
            expect(f.api.tickPosition).toBe(5376);
            f.api.destroy();
        });
    });

    it('presets-of-one-media-kind-keep-the-player-position-and-state', () => {
        return createApi(PlayerMode.EnabledExternalMedia).then(f => {
            expect(f.api.isSynthesizerEnabled).toBe(false);
            expect(f.api.isMediaEnabled).toBe(true);
            f.api.play();
            f.handler.report(3000);
            const output = f.api.player!.output;
            const tick = f.api.tickPosition;
            expect(tick).toBe(3840);
            f.api.isMediaEnabled = false;
            expect(f.handler.pauses).toBe(1);

            f.api.settings.player.playerMode = PlayerMode.EnabledExternalMediaWithSynthesizer;
            f.api.updateSettings();
            expect(f.api.player!.output).toBe(output);
            expect(f.api.actualPlayerMode).toBe(PlayerMode.EnabledExternalMediaWithSynthesizer);
            expect(f.api.isSynthesizerEnabled).toBe(true);
            // the preset attaches the media again: it is sent to the media time of the position
            expect(f.api.isMediaEnabled).toBe(true);
            expect(f.handler.seekTimes[f.handler.seekTimes.length - 1]).toBe(3000);
            expect(f.api.playerState).toBe(PlayerState.Playing);
            expect(f.api.tickPosition).toBe(tick);

            f.api.settings.player.playerMode = PlayerMode.EnabledExternalMedia;
            f.api.updateSettings();
            expect(f.api.player!.output).toBe(output);
            expect(f.api.isSynthesizerEnabled).toBe(false);
            expect(f.api.playerState).toBe(PlayerState.Playing);
            expect(f.api.tickPosition).toBe(tick);
            f.api.destroy();
        });
    });

    it('media-volume-multiplies-with-the-master-volume', () => {
        return createApi(PlayerMode.EnabledExternalMedia).then(f => {
            f.api.masterVolume = 0.5;
            f.api.mediaVolume = 0.5;
            expect(f.handler.masterVolume).toBeCloseTo(0.25, 6);
            f.api.masterVolume = 1;
            expect(f.handler.masterVolume).toBeCloseTo(0.5, 6);
            f.api.synthesizerVolume = 0.2;
            expect(f.api.synthesizerVolume).toBe(0.2);
            expect(f.handler.masterVolume).toBeCloseTo(0.5, 6);
            f.api.destroy();
        });
    });

    it('a-handler-attached-later-gets-the-media-volume-and-the-playback-rate', () => {
        return createApi(PlayerMode.EnabledExternalMedia, false).then(f => {
            f.api.masterVolume = 0.5;
            f.api.mediaVolume = 0.5;
            f.api.playbackSpeed = 0.75;
            f.attachHandler();
            expect(f.handler.masterVolume).toBeCloseTo(0.25, 6);
            expect(f.handler.playbackRate).toBeCloseTo(0.75, 6);
            f.api.destroy();
        });
    });

    it('synthesizer-switch-reads-the-preset-and-an-explicit-set-before-the-player-exists', () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.EnabledAutomatic;
        const facade = new TestUiFacade();
        facade.rootContainer.width = 1300;
        const api = new AlphaTabApiBase<unknown>(facade, settings);
        expect(api.player).toBe(null);
        expect(api.isSynthesizerEnabled).toBe(true);
        expect(api.isMediaEnabled).toBe(true);
        api.isSynthesizerEnabled = false;

        const rendered = Promise.withResolvers<boolean>();
        api.postRenderFinished.on(() => rendered.resolve(true));
        api.renderScore(ScoreLoader.loadAlphaTex(tex, settings));
        return rendered.promise.then(() => {
            expect(api.actualPlayerMode).toBe(PlayerMode.EnabledSynthesizer);
            expect(api.isSynthesizerEnabled).toBe(false);
            const player = api.player;
            expect(player).not.toBe(null);
            api.destroy();
        });
    });

    it('synthesizer-switch-reads-the-preset-of-the-configured-mode-before-the-player-exists', () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.EnabledAutomatic;
        const api = new AlphaTabApiBase<unknown>(new TestUiFacade(), settings);
        expect(api.isSynthesizerEnabled).toBe(true);
        api.settings.player.playerMode = PlayerMode.EnabledExternalMedia;
        expect(api.isSynthesizerEnabled).toBe(false);
        api.destroy();
    });
});

/**
 * The API under test with the external media handler.
 * @internal
 */
class PlayerSwitchesTestFixture {
    public readonly api: AlphaTabApiBase<unknown>;
    public handler!: PlayerSwitchesTestHandler;

    public constructor(api: AlphaTabApiBase<unknown>) {
        this.api = api;
    }

    public attachHandler(): void {
        const output = this.api.player!.output;
        if (output instanceof ExternalMediaSynthOutput) {
            this.handler = new PlayerSwitchesTestHandler(output);
            output.handler = this.handler;
        }
    }
}

/**
 * An external media whose time moves only when the test reports one.
 * @internal
 */
class PlayerSwitchesTestHandler implements IExternalMediaHandler {
    private readonly _output: IExternalMediaSynthOutput;
    public seekTimes: number[] = [];
    public pauses: number = 0;
    public backingTrackDuration: number = 7000;
    public playbackRate: number = 1;
    public masterVolume: number = 1;

    public constructor(output: IExternalMediaSynthOutput) {
        this._output = output;
    }

    public report(time: number): void {
        this._output.updatePosition(time);
    }

    public seekTo(time: number): void {
        this.seekTimes.push(time);
    }
    public play(): void {}
    public pause(): void {
        this.pauses++;
    }
}
