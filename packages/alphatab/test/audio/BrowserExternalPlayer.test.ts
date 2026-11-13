/**
 * Tests for the players the browser UI facade creates for backing tracks and external
 * media. Uses stubbed browser globals and worker hooks, so web-only.
 *
 * @target web
 */

import { BrowserUiFacade } from '@coderline/alphatab/platform/javascript/BrowserUiFacade';
import { Settings } from '@coderline/alphatab/Settings';
import type { IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IAudioExporterWorker } from '@coderline/alphatab/synth/IAudioExporter';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The state of a {@link BrowserUiFacade} its player factories read.
 */
interface BrowserFacadeState {
    // biome-ignore lint/style/useNamingConvention: the private field of the facade
    _api: { settings: Settings };
}

describe('BrowserExternalPlayerTests', () => {
    let previousCreateWorker: (settings: Settings) => Worker;
    let workers: number;

    beforeEach(() => {
        previousCreateWorker = BrowserUiFacade.createAlphaSynthWebWorker;
        workers = 0;
        BrowserUiFacade.createAlphaSynthWebWorker = () => {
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
        BrowserUiFacade.createAlphaSynthWebWorker = previousCreateWorker;
        vi.unstubAllGlobals();
    });

    /** A facade whose player factories run as in the browser, without a rendering container. */
    function facade(): BrowserUiFacade {
        const state = Object.create(BrowserUiFacade.prototype) as BrowserFacadeState;
        state._api = { settings: new Settings() };
        return state as unknown as BrowserUiFacade;
    }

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

    it('audio-export-without-player-starts-a-worker', () => {
        const exporter: IAudioExporterWorker = facade().createWorkerAudioExporter(null);
        expect(workers).toBe(1);
        exporter.destroy();
    });
});
