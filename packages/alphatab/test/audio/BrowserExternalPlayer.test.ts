/**
 * Tests for the players the browser UI facade creates for backing tracks and external
 * media. Uses stubbed browser globals and worker hooks, so web-only.
 *
 * @target web
 */

import { WebPlayerClock } from '@coderline/alphasynth/webaudio/WebPlayerClock';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { BrowserUiFacade } from '@coderline/alphatab/platform/javascript/BrowserUiFacade';
import { WebWorkerFactories } from '@coderline/alphatab/platform/javascript/WebWorkerFactories';
import { Settings } from '@coderline/alphatab/Settings';
import type { IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IAudioExporterWorker } from '@coderline/alphatab/synth/IAudioExporter';
import { TestPlatform } from 'test/TestPlatform';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The state of a {@link BrowserUiFacade} its player factories read.
 */
interface BrowserFacadeState {
    // biome-ignore lint/style/useNamingConvention: the private field of the facade
    _api: { settings: Settings; player?: unknown; loadSoundFontFromUrl?: (url: string, append: boolean) => void };
}

describe('BrowserExternalPlayerTests', () => {
    let previousCreateWorker: (settings: Settings) => Worker;
    let workers: number;

    beforeEach(() => {
        previousCreateWorker = WebWorkerFactories.createAlphaSynthWebWorker;
        workers = 0;
        WebWorkerFactories.createAlphaSynthWebWorker = () => {
            workers++;
            return {
                addEventListener: () => {},
                postMessage: () => {},
                terminate: () => {}
            } as unknown as Worker;
        };
        vi.stubGlobal('window', {
            setInterval: () => 1,
            clearInterval: () => {}
        });
        vi.stubGlobal('document', {
            createElement: () => ({ style: {}, addEventListener: () => {} }),
            body: { appendChild: () => {}, removeChild: () => {} }
        });
    });

    afterEach(() => {
        WebWorkerFactories.createAlphaSynthWebWorker = previousCreateWorker;
        vi.unstubAllGlobals();
    });

    /** A facade whose player factories run as in the browser, without a rendering container. */
    function facade(settings: Settings = new Settings(), loads: string[] = []): BrowserUiFacade {
        const state = Object.create(BrowserUiFacade.prototype) as BrowserFacadeState;
        state._api = {
            settings: settings,
            player: {},
            loadSoundFontFromUrl: (url: string, append: boolean) => {
                loads.push(`${url}:${append}`);
            }
        };
        return state as unknown as BrowserUiFacade;
    }

    async function soundFontLoads(mode: PlayerMode, externalMedia: boolean): Promise<string[]> {
        const settings = new Settings();
        settings.player.playerMode = mode;
        settings.player.soundFont = 'sound.sf2';
        const loads: string[] = [];
        const f = facade(settings, loads);
        const player = externalMedia ? f.createExternalMediaPlayer()! : f.createBackingTrackPlayer()!;
        expect(player.isReady).toBe(true);
        await new Promise<void>(resolve => setTimeout(resolve, 10));
        // the synthesizer starts with the sound font only, no worker before
        expect(workers).toBe(0);
        player.destroy();
        return loads;
    }

    it('media-players-with-synthesizer-load-the-sound-font-when-ready', async () => {
        expect(await soundFontLoads(PlayerMode.EnabledBackingTrackWithSynthesizer, false)).toEqual(['sound.sf2:false']);
        expect(await soundFontLoads(PlayerMode.EnabledExternalMediaWithSynthesizer, true)).toEqual(['sound.sf2:false']);
    });

    it('media-players-without-synthesizer-load-no-sound-font', async () => {
        expect(await soundFontLoads(PlayerMode.EnabledBackingTrack, false)).toEqual([]);
        expect(await soundFontLoads(PlayerMode.EnabledExternalMedia, true)).toEqual([]);
    });

    it('backing-track-player-starts-no-worker', () => {
        const player: IAlphaSynth | null = facade().createBackingTrackPlayer();
        expect(player).not.toBeNull();
        expect(workers).toBe(0);
        expect(player!.isReady).toBe(true);
        player!.destroy();
    });

    it('external-media-player-starts-no-worker', () => {
        const player: IAlphaSynth | null = facade().createExternalMediaPlayer();
        expect(player).not.toBeNull();
        expect(workers).toBe(0);
        expect(player!.isReady).toBe(true);
        player!.destroy();
    });

    it('web-player-clock-ticks-until-stopped', () => {
        vi.useFakeTimers();
        try {
            const clock = new WebPlayerClock();
            const first = clock.now();
            expect(Math.abs(first - (performance.timeOrigin + performance.now()))).toBeLessThan(50);
            let ticks = 0;
            clock.startTicking(50, () => {
                ticks++;
            });
            vi.advanceTimersByTime(120);
            expect(ticks).toBe(2);
            // a restart begins a new period
            clock.startTicking(50, () => {
                ticks += 10;
            });
            vi.advanceTimersByTime(40);
            expect(ticks).toBe(2);
            vi.advanceTimersByTime(10);
            expect(ticks).toBe(12);
            clock.stopTicking();
            vi.advanceTimersByTime(500);
            expect(ticks).toBe(12);
            expect(clock.now()).toBeGreaterThanOrEqual(first);
        } finally {
            vi.useRealTimers();
        }
    });

    it('media-mode-sf3-loads-without-decoding', async () => {
        // FluidR3Mono_GM.sf3 (14.6 MB) with a song of 14 programs and 10 drum keys
        const sf3 = await TestPlatform.loadFile('../alphasynth/test-data/core/FluidR3Mono_GM.sf3');
        const midi = new MidiFile();
        const handler = new AlphaSynthMidiFileHandler(midi);
        handler.addTempo(0, 120);
        handler.addTimeSignature(0, 4, 4);
        const programs = [0, 4, 25, 27, 29, 30, 33, 48, 52, 56, 61, 65, 73, 81];
        for (let i = 0; i < programs.length; i++) {
            const channel = i >= 9 ? i + 1 : i;
            handler.addProgramChange(i, 0, channel, programs[i]);
            for (let key = 40; key < 76; key += 3) {
                handler.addNote(i, key * 10, 100, key, 100, channel);
            }
        }
        for (const key of [35, 36, 38, 40, 42, 44, 46, 49, 51, 57]) {
            handler.addNote(14, 100, 100, key, 100, 9);
        }
        handler.finishTrack(0, 3840);

        const player = facade().createExternalMediaPlayer()!;
        player.loadMidiFile(midi);
        let loaded = 0;
        let failed = 0;
        player.soundFontLoaded.on(() => {
            loaded++;
        });
        player.soundFontLoadFailed.on(() => {
            failed++;
        });
        loaded = 0;
        const start = performance.now();
        player.loadSoundFont(sf3, false);
        const elapsed = performance.now() - start;
        expect(failed).toBe(0);
        expect(loaded).toBe(1);
        expect(elapsed).toBeLessThan(250);
        expect(workers).toBe(0);
        player.destroy();
    });

    it('audio-export-without-player-starts-a-worker', () => {
        const exporter: IAudioExporterWorker = facade().createWorkerAudioExporter(null);
        expect(workers).toBe(1);
        exporter.destroy();
    });
});
