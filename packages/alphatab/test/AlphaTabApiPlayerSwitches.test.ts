import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { PlaybackRestore } from '@coderline/alphatab/PlaybackRestore';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import {
    ExternalMediaSynthOutput,
    type IExternalMediaHandler,
    type IExternalMediaSynthOutput
} from '@coderline/alphatab/synth/ExternalMediaSynthOutput';
import { AudioExportOptions } from '@coderline/alphatab/synth/IAudioExporter';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import { TestPlatform } from 'test/TestPlatform';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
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

    /** {@link tex} with a pre-beat grace note in bar 0: the MIDI file starts 120 ticks (62.5 ms) earlier. */
    const leadInTex = '\\tempo 120 . C4 {gr bb} C4.4*4 | C4.4*4 | C4.4*4 . \\sync 0 0 1000 \\sync 2 0 5000';

    /** A lead-in of 62.5 ms and a media intro of 1000 ms, the media plays at the song tempo. */
    const leadInIntroTex = '\\tempo 120 . C4 {gr bb} C4.4*4 | C4.4*4 . \\sync 0 0 1000 \\sync 1 0 3000';

    function createApi(
        mode: PlayerMode,
        attach: boolean = true,
        scoreTex: string = tex
    ): Promise<PlayerSwitchesTestFixture> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = mode;
        settings.player.enableCursor = true;
        const facade = new TestPlatformFacade();
        facade.host.width = 1300;
        const api = TestUiFacade.createTestApi(facade, settings);
        const rendered = Promise.withResolvers<boolean>();
        api.postRenderFinished.on(() => rendered.resolve(true));
        api.renderScore(ScoreLoader.loadAlphaTex(scoreTex, settings));
        return rendered.promise.then(() => {
            const fixture = new PlayerSwitchesTestFixture(api, facade);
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

    it('a-position-restored-in-midi-loaded-survives-a-reload-with-external-media', () => {
        return createApi(PlayerMode.EnabledExternalMedia).then(f => {
            f.api.tickPosition = 5760;
            PlaybackRestore.capture(f.api).applyTo(f.api);
            f.api.loadMidiForScore();
            expect(f.api.tickPosition).toBe(5760);
            const seekTime = f.handler.seekTimes[f.handler.seekTimes.length - 1];
            expect(seekTime).toBeCloseTo(f.api.tickCache!.tickToTime(5760, true), 6);
            expect(seekTime).toBeCloseTo(4000, 6);
            f.api.destroy();
        });
    });

    /** Reloads the MIDI of a playing API as the docs show it; the position is bar 1 (media 3000 ms). */
    function testReloadDuringPlayback(mode: PlayerMode): Promise<void> {
        return createApi(mode).then(f => {
            const api = f.api;
            api.tickPosition = 3840;
            api.play();

            const tick = api.tickPosition;
            const wasPlaying = api.playerState === PlayerState.Playing;
            let unsubscribe: (() => void) | null = null;
            unsubscribe = api.midiLoaded.on(() => {
                if (unsubscribe === null) {
                    return;
                }
                unsubscribe!();
                api.tickPosition = tick;
            });
            api.loadMidiForScore();
            if (wasPlaying) {
                api.play();
            }

            expect(wasPlaying).toBe(true);
            expect(api.tickPosition).toBe(3840);
            expect(api.playerState).toBe(PlayerState.Playing);
            if (mode === PlayerMode.EnabledExternalMedia) {
                expect(f.handler.seekTimes[f.handler.seekTimes.length - 1]).toBeCloseTo(3000, 6);
                f.handler.report(3500);
                expect(api.tickPosition).toBe(3840 + 960);
            }
            api.destroy();
        });
    }

    it('reloading-during-playback-with-the-synthesizer', () => testReloadDuringPlayback(PlayerMode.EnabledSynthesizer));

    it('reloading-during-playback-with-external-media', () =>
        testReloadDuringPlayback(PlayerMode.EnabledExternalMedia));

    /**
     * The media seek time of a tick and the reported time agree with the tick cache.
     */
    function expectTickCacheFollowsPlayer(f: PlayerSwitchesTestFixture, useSyncPoints: boolean) {
        const tickCache = f.api.tickCache!;
        for (const speed of [1, 0.5]) {
            f.api.playbackSpeed = speed;
            for (const tick of [0, 960, 3840, 5760, 8000, 11000]) {
                f.api.tickPosition = tick;
                expect(f.api.tickPosition).toBe(tick);
                const seekTime = f.handler.seekTimes[f.handler.seekTimes.length - 1];
                const label = `${useSyncPoints} ${speed} ${tick}`;
                expect(Math.abs(seekTime - tickCache.tickToTime(tick, true)), label).toBeLessThan(1);
                expect(Math.abs(tickCache.tickToTime(tick) - f.api.timePosition * speed), label).toBeLessThan(1);
                if (!useSyncPoints) {
                    const leadIn = tickCache.tickToTime(0) - tickCache.tickToTime(-f.api.midiTickShift);
                    expect(tickCache.tickToTime(tick, true), label).toBeCloseTo(tickCache.tickToTime(tick) + leadIn, 9);
                }
            }
        }
        f.api.playbackSpeed = 1;
    }

    function testTickCacheFollowsPlayer(scoreTex: string): Promise<void> {
        return createApi(PlayerMode.EnabledExternalMedia, true, scoreTex).then(f => {
            const tickCache = f.api.tickCache!;
            const masterBar = f.api.score!.masterBars[2];
            // the media time without sync points starts with the lead-in, like the MIDI file
            const leadIn = tickCache.tickToTime(0) - tickCache.tickToTime(-f.api.midiTickShift);
            expect(tickCache.getMasterBarStartTime(masterBar, true)).toBeCloseTo(5000, 6);
            expectTickCacheFollowsPlayer(f, true);

            f.api.useSyncPoints = false;
            expect(tickCache.getMasterBarStartTime(masterBar, true)).toBeCloseTo(4000 + leadIn, 6);
            expectTickCacheFollowsPlayer(f, false);

            f.api.useSyncPoints = true;
            expect(tickCache.getMasterBarStartTime(masterBar, true)).toBeCloseTo(5000, 6);
            expectTickCacheFollowsPlayer(f, true);

            masterBar.syncPoints![0].syncPointValue!.millisecondOffset = 6000;
            f.api.updateSyncPoints();
            expect(tickCache.getMasterBarStartTime(masterBar, true)).toBeCloseTo(6000, 6);
            expectTickCacheFollowsPlayer(f, true);
            f.api.destroy();
        });
    }

    it('tick-cache-follows-the-player', () => testTickCacheFollowsPlayer(tex));

    it('tick-cache-follows-the-player-with-lead-in', () => testTickCacheFollowsPlayer(leadInTex));

    /** Seeks every quarter (and the lead-in start) at speeds 1 and 0.5 and compares with the tick cache. */
    function expectSeeksOnTickCache(f: PlayerSwitchesTestFixture) {
        const tickCache = f.api.tickCache!;
        const endTick = tickCache.masterBars[tickCache.masterBars.length - 1].end;
        const ticks: number[] = [];
        if (f.api.midiTickShift > 0) {
            ticks.push(-f.api.midiTickShift);
        }
        for (let tick = 0; tick < endTick; tick += 960) {
            ticks.push(tick);
        }
        for (const speed of [1, 0.5]) {
            f.api.playbackSpeed = speed;
            for (const tick of ticks) {
                f.api.tickPosition = tick;
                const label = `${speed} ${tick}`;
                expect(f.api.tickPosition, label).toBe(tick);
                const seekTime = f.handler.seekTimes[f.handler.seekTimes.length - 1];
                expect(Math.abs(seekTime - tickCache.tickToTime(tick, true)), label).toBeLessThan(1);
                expect(Math.abs(tickCache.tickToTime(tick) - f.api.timePosition * speed), label).toBeLessThan(1);
            }
        }
        f.api.playbackSpeed = 1;
    }

    it('tick-cache-follows-the-player-with-tempo-change-after-the-last-sync-point', async () => {
        // the media plays the whole song 1000 ms later; the song ends at 4000 + 2 * 4000 ms
        const f = await createApi(
            PlayerMode.EnabledExternalMedia,
            true,
            '\\tempo 120 . C4.4*4 | C4.4*4 | \\tempo 60 C4.4*4 | C4.4*4 . \\sync 0 0 1000'
        );
        // a known media length lets the player continue after the last sync point towards the media end
        f.handler.backingTrackDuration = 20000;
        f.handler.report(0);
        const tickCache = f.api.tickCache!;
        expect(tickCache.tickToTime(3840, true)).toBeCloseTo(3000, 6);
        expect(tickCache.tickToTime(7680, true)).toBeCloseTo(5000, 6);
        expect(tickCache.tickToTime(15360, true)).toBeCloseTo(13000, 6);
        expectSeeksOnTickCache(f);
        f.api.destroy();
    });

    it('tick-cache-follows-the-player-with-lead-in-and-media-intro', async () => {
        // the grace note continues the first sync segment back from the media intro of 1000 ms
        const f = await createApi(PlayerMode.EnabledExternalMedia, true, leadInIntroTex);
        const tickCache = f.api.tickCache!;
        expect(f.api.midiTickShift).toBe(120);
        expect(tickCache.tickToTime(-120, true)).toBeCloseTo(1000 - 62.5, 6);
        expect(tickCache.tickToTime(0, true)).toBeCloseTo(1000, 6);
        expect(tickCache.tickToTime(3840, true)).toBeCloseTo(3000, 6);
        expectSeeksOnTickCache(f);
        f.api.destroy();
    });

    async function testAudioExportFollowsTickCache(scoreTex: string) {
        const f = await createApi(PlayerMode.EnabledExternalMedia, true, scoreTex);
        const tickCache = f.api.tickCache!;
        const tickShift = f.api.midiTickShift;
        const endTick = tickCache.masterBars[tickCache.masterBars.length - 1].end;
        const endTime = tickCache.tickToTime(endTick, true);

        const options = new AudioExportOptions();
        options.sampleRate = 44100;
        options.useSyncPoints = true;
        const exporter = await f.api.exportAudio(options);
        let chunks = 0;
        let chunk = await exporter.render(500);
        // the export starts with the media time of the first played note
        expect(Math.abs(chunk!.currentTime - tickCache.tickToTime(-tickShift, true))).toBeLessThan(1);
        let lastTick = 0;
        while (chunk) {
            // the media time at the end of the song, which sync points the export got
            expect(Math.abs(chunk.endTime - endTime), `${chunk.currentTick}`).toBeLessThan(1);
            expect(chunk.endTick).toBe(endTick + tickShift);
            lastTick = chunk.currentTick;
            chunks++;
            chunk = await exporter.render(500);
        }
        expect(lastTick).toBeGreaterThanOrEqual(endTick + tickShift);
        expect(chunks).toBeGreaterThan(5);
        exporter.destroy();
        f.api.destroy();
    }

    /** An export of bar 1 starts and ends at the times of the tick cache. */
    async function testAudioExportRange(scoreTex: string, useSyncPoints: boolean) {
        const f = await createApi(PlayerMode.EnabledExternalMedia, true, scoreTex);
        f.api.useSyncPoints = useSyncPoints;
        const tickCache = f.api.tickCache!;
        const tickShift = f.api.midiTickShift;

        const options = new AudioExportOptions();
        options.sampleRate = 44100;
        options.useSyncPoints = useSyncPoints;
        const range = new PlaybackRange();
        range.startTick = 3840;
        range.endTick = 7680;
        options.playbackRange = range;
        const exporter = await f.api.exportAudio(options);

        const label = `${useSyncPoints}`;
        let renderedMillis = 0;
        let firstTime = -1;
        let lastTick = 0;
        let chunk = await exporter.render(500);
        while (chunk) {
            if (firstTime < 0) {
                firstTime = chunk.currentTime;
            }
            renderedMillis += (chunk.samples.length / 2 / options.sampleRate) * 1000;
            lastTick = chunk.currentTick;
            chunk = await exporter.render(500);
        }
        exporter.destroy();

        const startTime = tickCache.tickToTime(range.startTick, true);
        const endTime = tickCache.tickToTime(range.endTick, true);
        expect(Math.abs(firstTime - startTime), label).toBeLessThan(1);
        // the export stops with the 64-frame block that reaches the range end
        expect(renderedMillis, label).toBeGreaterThanOrEqual(endTime - startTime - 0.01);
        expect(renderedMillis, label).toBeLessThan(endTime - startTime + 2);
        expect(Math.abs(lastTick - tickShift - range.endTick), label).toBeLessThan(4);
        f.api.destroy();
    }

    it('audio-export-range', async () => {
        await testAudioExportRange(tex, true);
        await testAudioExportRange(tex, false);
    });

    it('audio-export-range-with-lead-in', async () => {
        await testAudioExportRange(leadInTex, true);
        await testAudioExportRange(leadInTex, false);
    });

    it('audio-export-follows-the-tick-cache', () => testAudioExportFollowsTickCache(tex));

    it('audio-export-follows-the-tick-cache-with-lead-in', () => testAudioExportFollowsTickCache(leadInTex));

    it('audio-export-follows-the-tick-cache-with-lead-in-and-media-intro', () =>
        testAudioExportFollowsTickCache(leadInIntroTex));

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
        const facade = new TestPlatformFacade();
        facade.host.width = 1300;
        const api = TestUiFacade.createTestApi(facade, settings);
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
        const api = TestUiFacade.createTestApi(new TestPlatformFacade(), settings);
        expect(api.isSynthesizerEnabled).toBe(true);
        api.settings.player.playerMode = PlayerMode.EnabledExternalMedia;
        expect(api.isSynthesizerEnabled).toBe(false);
        api.destroy();
    });

    /** Records the player events the application gets. */
    function recordEvents(api: AlphaTabApiBase<unknown>, log: string[]): void {
        api.playerStateChanged.on(e => log.push(`state:${e.state as number}${e.stopped ? ':stopped' : ''}`));
        api.playerPositionChanged.on(() => log.push('position'));
        api.playerFinished.on(() => log.push('finished'));
        // the state and position of the time of the subscription are replayed
        log.splice(0, log.length);
    }

    it('destroying-the-api-pauses-the-playing-media', async () => {
        const f = await createApi(PlayerMode.EnabledExternalMedia);
        f.api.play();
        f.handler.report(3000);
        expect(f.handler.isPlaying).toBe(true);
        const seeks = f.handler.seekTimes.length;
        const log: string[] = [];
        recordEvents(f.api, log);

        f.api.destroy();
        expect(f.handler.isPlaying).toBe(false);
        expect(log.join(',')).toBe('state:0');
        // the media stays where it is
        expect(f.handler.seekTimes.length).toBe(seeks);

        // the media reports once more, and the application still holds the API object
        f.handler.report(3050);
        f.facade.synthOutputs.time.advance(200);
        f.api.play();
        f.api.pause();
        expect(log.join(',')).toBe('state:0');
        expect(f.handler.isPlaying).toBe(false);
    });

    it('destroying-the-api-in-the-paused-event-destroys-it-once', async () => {
        const f = await createApi(PlayerMode.EnabledExternalMedia);
        f.api.play();
        const log: string[] = [];
        recordEvents(f.api, log);
        f.api.playerStateChanged.on(e => {
            if (e.state === PlayerState.Paused) {
                f.api.destroy();
            }
        });
        f.api.pause();
        expect(f.handler.isPlaying).toBe(false);
        expect(log.join(',')).toBe('state:0');
        expect(f.api.player).toBe(null);
    });

    async function testModeChangePausesMedia(mode: PlayerMode) {
        const f = await createApi(PlayerMode.EnabledExternalMedia);
        f.api.play();
        f.handler.report(3000);
        const log: string[] = [];
        f.api.playerStateChanged.on(e => log.push(`${e.state as number}`));
        log.splice(0, log.length);

        f.api.settings.player.playerMode = mode;
        f.api.updateSettings();
        expect(f.api.actualPlayerMode).toBe(mode);
        expect(f.handler.isPlaying).toBe(false);
        expect(log[0]).toBe('0');
        expect(f.api.playerState).toBe(PlayerState.Paused);

        f.handler.report(3500);
        expect(f.handler.isPlaying).toBe(false);
        f.api.destroy();
    }

    it('disabling-the-player-pauses-the-playing-media', () => testModeChangePausesMedia(PlayerMode.Disabled));

    it('changing-to-the-synthesizer-pauses-the-playing-media', () =>
        testModeChangePausesMedia(PlayerMode.EnabledSynthesizer));

    it('sync-points-set-in-midi-loaded-reach-the-player-and-the-tick-cache', async () => {
        const f = await createApi(PlayerMode.EnabledExternalMedia);
        let isLoading = false;
        f.api.midiLoaded.on(() => {
            if (isLoading) {
                // bar 0 starts at 2000 ms and bar 2 at 10000 ms: the media plays at half the song tempo
                f.api.score!.masterBars[0].syncPoints![0].syncPointValue!.millisecondOffset = 2000;
                f.api.score!.masterBars[2].syncPoints![0].syncPointValue!.millisecondOffset = 10000;
                f.api.updateSyncPoints();
            }
        });
        isLoading = true;
        f.api.loadMidiForScore();

        expect(f.api.tickCache!.tickToTime(3840, true)).toBeCloseTo(6000, 6);
        // after the last sync point the tempo stays, whatever the length of the media (7000 ms)
        expect(f.api.tickCache!.tickToTime(3 * 3840, true)).toBeCloseTo(14000, 6);
        f.handler.report(6000);
        expect(f.api.tickPosition).toBe(3840);
        expectSeeksOnTickCache(f);
        f.api.destroy();
    });

    it('use-sync-points-disabled-in-midi-loaded-reaches-the-player-and-the-tick-cache', async () => {
        const f = await createApi(PlayerMode.EnabledExternalMedia);
        let isLoading = false;
        f.api.midiLoaded.on(() => {
            if (isLoading) {
                f.api.useSyncPoints = false;
            }
        });
        isLoading = true;
        f.api.loadMidiForScore();
        f.handler.report(2000);
        expect(f.api.tickPosition).toBe(3840);
        expect(f.api.tickCache!.tickToTime(3840, true)).toBeCloseTo(2000, 6);
        f.api.destroy();
    });

    it('pausing-in-the-playing-event-does-not-start-the-media', async () => {
        const f = await createApi(PlayerMode.EnabledExternalMedia);
        let vetoes = 1;
        f.api.playerStateChanged.on(e => {
            if (e.state === PlayerState.Playing && vetoes > 0) {
                vetoes--;
                f.api.pause();
            }
        });
        f.api.play();
        expect(f.api.playerState).toBe(PlayerState.Paused);
        expect(f.handler.isPlaying).toBe(false);
        expect(f.handler.plays).toBe(0);

        f.api.play();
        expect(f.api.playerState).toBe(PlayerState.Playing);
        expect(f.handler.isPlaying).toBe(true);
        f.api.destroy();
    });

    async function flush(): Promise<void> {
        for (let i = 0; i < 5; i++) {
            const turn = Promise.withResolvers<boolean>();
            setImmediate(() => turn.resolve(true));
            await turn.promise;
        }
    }

    /** Bars 1 and 2 are played twice: the played bars are 0, 1, 2, 1, 2, 3, each 3840 ticks and 2000 ms. */
    const repeatTex = '\\tempo 120 . C4.4*4 | \\ro C4.4*4 | \\rc 2 C4.4*4 | C4.4*4';

    /**
     * Plays to `time` (song time from tick 0) and pauses there.
     * @returns The position after the pause.
     */
    async function playAndPauseAt(f: PlayerSwitchesTestFixture, time: number): Promise<number> {
        const api = f.api;
        await flush();
        api.play();
        if (api.actualPlayerMode === PlayerMode.EnabledSynthesizer) {
            // without a sound font the playback runs silently on the platform clock
            f.facade.synthOutputs.time.advance(time + 1);
        } else {
            for (let t = 0; t <= time; t += 50) {
                f.facade.synthOutputs.time.advance(50);
                f.handler.report(t);
            }
        }
        await flush();
        expect(api.playerState).toBe(PlayerState.Playing);
        api.pause();
        await flush();
        expect(api.playerState).toBe(PlayerState.Paused);
        return api.tickPosition;
    }

    async function testPauseInSecondPass(mode: PlayerMode) {
        const hasMedia = mode !== PlayerMode.EnabledSynthesizer;
        const f = await createApi(mode, true, repeatTex);
        if (hasMedia) {
            f.handler.backingTrackDuration = 12000;
        }
        // 7300 ms: the third beat of bar 1 in its second pass, which starts at 6000 ms
        expect(await playAndPauseAt(f, 7300)).toBe(11520 + 2 * 960);
        if (hasMedia) {
            expect(f.handler.seekTimes[f.handler.seekTimes.length - 1]).toBeCloseTo(7000, 6);
        }
        f.api.play();
        expect(f.api.tickPosition).toBe(11520 + 2 * 960);
        f.api.destroy();
    }

    it('pausing-in-the-second-pass-of-a-repeat-stays-there-with-the-synthesizer', () =>
        testPauseInSecondPass(PlayerMode.EnabledSynthesizer));

    it('pausing-in-the-second-pass-of-a-repeat-stays-there-with-external-media', () =>
        testPauseInSecondPass(PlayerMode.EnabledExternalMedia));

    it('pausing-in-the-second-pass-of-a-repeat-stays-there-with-external-media-and-synthesizer', () =>
        testPauseInSecondPass(PlayerMode.EnabledExternalMediaWithSynthesizer));

    it('pausing-in-the-second-pass-of-a-repeat-stays-there-with-a-sound-font', async () => {
        const f = await createApi(PlayerMode.EnabledSynthesizer, true, repeatTex);
        const output = f.facade.synthOutputs.last;
        f.api.player!.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        output.runPending();
        await flush();
        f.api.play();
        output.play(7300);
        await flush();
        f.api.pause();
        // the renderer fades out and reports where it went silent
        output.play(200);
        await flush();
        expect(f.api.tickPosition).toBe(11520 + 2 * 960);
        f.api.destroy();
    });

    it('pausing-in-the-second-pass-with-a-grace-note-before-the-song-stays-there', async () => {
        const f = await createApi(
            PlayerMode.EnabledExternalMedia,
            true,
            '\\tempo 120 . \\ro C4 {gr bb} C4.4*4 | \\rc 2 C4.4*4'
        );
        expect(f.api.midiTickShift).toBe(120);
        f.handler.backingTrackDuration = 9000;
        // the media starts with the lead-in of 62.5 ms; the second pass starts at tick 7680
        expect(await playAndPauseAt(f, 4700)).toBe(7680 + 960);
        f.api.stop();
        // in the lead-in the first beat is the grace note before tick 0
        expect(await playAndPauseAt(f, 50)).toBe(-120);
        f.api.destroy();
    });

    it('pausing-on-a-grace-note-before-the-bar-line-of-a-repeat-stays-there', async () => {
        const f = await createApi(
            PlayerMode.EnabledExternalMedia,
            true,
            '\\tempo 120 . C4.4*4 | \\ro C4 {gr bb} C4.4*4 | \\rc 2 C4.4*4'
        );
        f.handler.backingTrackDuration = 10000;
        // the grace note plays in the last 62.5 ms before the second pass, which starts at 6000 ms
        expect(await playAndPauseAt(f, 5950)).toBe(11520 - 120);
        f.api.destroy();
    });

    it('pausing-in-a-multi-bar-rest-of-the-second-pass-goes-to-the-displayed-beat-before-it', async () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.EnabledExternalMedia;
        settings.player.enableCursor = true;
        const facade = new TestPlatformFacade();
        facade.host.width = 1300;
        const api = TestUiFacade.createTestApi(facade, settings);
        const rendered = Promise.withResolvers<boolean>();
        api.postRenderFinished.on(() => rendered.resolve(true));
        // the bars 1 to 3 are one multi-bar rest
        api.renderScore(
            ScoreLoader.loadAlphaTex(
                '\\track {multiBarRest} \\tempo 120 . \\ro C4.4*4 | r.1 | r.1 | r.1 | \\rc 2 C4.4*4',
                settings
            )
        );
        await rendered.promise;
        expect(api.tickCache!.multiBarRestInfo!.get(1)!.length).toBe(2);
        const f = new PlayerSwitchesTestFixture(api, facade);
        f.attachHandler();
        f.handler.backingTrackDuration = 20000;
        // the second pass starts at 10000 ms, its rest at 12000 ms; 15000 ms is in the second rest bar.
        // a multi-bar rest displays no beat, the cursor stays on the last one before it
        expect(await playAndPauseAt(f, 15000)).toBe(5 * 3840 + 3 * 960);
        api.destroy();
    });

    it('pausing-with-an-outdated-cursor-goes-to-the-beat-of-the-position', async () => {
        const f = await createApi(PlayerMode.EnabledExternalMedia, true, repeatTex);
        f.handler.backingTrackDuration = 12000;
        await flush();
        f.api.play();
        f.handler.report(300);
        await flush();
        // the cursor updates are still pending, as in a hidden browser tab
        f.handler.report(7300);
        f.api.pause();
        expect(f.api.tickPosition).toBe(11520 + 2 * 960);
        await flush();
        expect(f.api.tickPosition).toBe(11520 + 2 * 960);
        f.api.destroy();
    });

    it('pausing-during-the-count-in-and-starting-again-plays-the-count-in-and-the-song', async () => {
        const f = await createApi(PlayerMode.EnabledSynthesizer, true, repeatTex);
        const api = f.api;
        const output = f.facade.synthOutputs.last;
        api.player!.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        output.runPending();
        await flush();
        api.countInVolume = 1;
        api.tickPosition = 3840;
        const states: string[] = [];
        api.playerStateChanged.on(e => states.push(`${e.state as number}`));
        states.splice(0, states.length);

        for (let i = 0; i < 2; i++) {
            // the count-in is one bar, 2000 ms
            api.play();
            output.play(1000);
            await flush();
            api.pause();
            output.play(300);
            await flush();
            expect(api.playerState).toBe(PlayerState.Paused);
            expect(api.tickPosition).toBe(3840);
        }

        api.play();
        output.play(1500);
        await flush();
        expect(api.tickPosition).toBe(3840);
        output.play(1500);
        await flush();
        // 1000 ms into the song, less the frames still in the output
        expect(api.playerState).toBe(PlayerState.Playing);
        expect(api.tickPosition).toBeGreaterThan(3840 + 960);
        expect(api.tickPosition).toBeLessThanOrEqual(3840 + 1920);
        // the end of the count-in reports the playing state again
        expect(states.join(',')).toBe('1,0,1,0,1,1');
        api.destroy();
    });
});

/**
 * The API under test with the external media handler.
 * @internal
 */
class PlayerSwitchesTestFixture {
    public readonly api: AlphaTabApiBase<unknown>;
    public readonly facade: TestPlatformFacade;
    public handler!: PlayerSwitchesTestHandler;

    public constructor(api: AlphaTabApiBase<unknown>, facade: TestPlatformFacade) {
        this.api = api;
        this.facade = facade;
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
    public plays: number = 0;
    public pauses: number = 0;
    public isPlaying: boolean = false;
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
    public play(): void {
        this.plays++;
        this.isPlaying = true;
    }
    public pause(): void {
        this.pauses++;
        this.isPlaying = false;
    }
}
