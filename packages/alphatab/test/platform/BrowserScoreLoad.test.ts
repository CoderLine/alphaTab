/**
 * Pins how the web platform loads the score data of `load` and downloads SoundFonts.
 *
 * @target web
 */
import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { AlphaTabSource } from '@coderline/alphatab/AlphaTabSource';
import { EventEmitterOfT } from '@coderline/alphatab/EventEmitter';
import { FileLoadError } from '@coderline/alphatab/FileLoadError';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { BrowserPlatformFacade } from '@coderline/alphatab/platform/javascript/BrowserPlatformFacade';
import { Settings } from '@coderline/alphatab/Settings';
import { DeprecatedSoundFontUrls } from '@coderline/alphatab/synth/DeprecatedSoundFontUrls';
import { TestPlatform } from 'test/TestPlatform';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A request the test answers.
 */
class FakeRequest {
    public static last: FakeRequest;

    public status: number = 0;
    public statusText: string = '';
    public response: ArrayBuffer | null = null;
    public responseType: string = '';
    public onload: (() => void) | null = null;
    public onerror: ((e: { type: string }) => void) | null = null;
    public onprogress: ((e: { loaded: number; total: number }) => void) | null = null;

    public constructor() {
        FakeRequest.last = this;
    }

    public open(): void {}
    public send(): void {}

    public get responseText(): string {
        throw new Error('InvalidStateError: the response is an array buffer');
    }

    public respond(status: number, statusText: string, data: Uint8Array): void {
        this.status = status;
        this.statusText = statusText;
        this.response = data.slice().buffer as ArrayBuffer;
        this.onload!();
    }
}

describe('BrowserScoreLoadTests', () => {
    function createFacade(): BrowserPlatformFacade {
        // the constructor requires a browser; load only needs the API object for its settings
        const facade = Object.create(BrowserPlatformFacade.prototype) as BrowserPlatformFacade;
        (facade as unknown as Record<string, unknown>)._api = { settings: new Settings() };
        return facade;
    }

    it('asset-sources-load-as-urls-relative-to-the-page', () => {
        const facade = createFacade();
        const loadAsync = vi.spyOn(ScoreLoader, 'loadScoreAsync').mockImplementation(() => {});
        try {
            const accepted = facade.load(
                AlphaTabSource.asset('files/song.gp'),
                () => {},
                () => {}
            );
            expect(accepted).toBe(true);
            expect(loadAsync).toHaveBeenCalledTimes(1);
            expect(loadAsync.mock.calls[0][0]).toBe('files/song.gp');
        } finally {
            loadAsync.mockRestore();
        }
    });

    describe('downloads', () => {
        const html = new TextEncoder().encode('<!DOCTYPE html><html></html>');
        let api: AlphaTabApiBase<unknown> | null = null;
        let facade: BrowserPlatformFacade;
        let events: string[];
        let failures: Error[];

        beforeEach(() => {
            vi.stubGlobal('XMLHttpRequest', FakeRequest);
            events = [];
            failures = [];
        });

        afterEach(() => {
            api?.destroy();
            api = null;
            vi.unstubAllGlobals();
        });

        /** The downloads of a browser facade for an API object which plays in process. */
        function createPlayer(): AlphaTabApiBase<unknown> {
            const settings = new Settings();
            settings.core.engine = 'svg';
            settings.core.useWorkers = false;
            settings.player.playerMode = PlayerMode.EnabledSynthesizer;
            const created = TestUiFacade.createTestApi(new TestPlatformFacade(), settings);
            created.error.on(() => events.push('error'));
            created.soundFontLoaded.on(() => events.push('soundFontLoaded'));
            created.soundFontLoadFailed.on(e => {
                events.push('soundFontLoadFailed');
                failures.push(e);
            });

            facade = Object.create(BrowserPlatformFacade.prototype) as BrowserPlatformFacade;
            const state = facade as unknown as Record<string, unknown>;
            state._api = created;
            state._deprecatedSoundFontUrls = new DeprecatedSoundFontUrls();
            state.soundFontLoad = new EventEmitterOfT();
            facade.triggerEvent = () => {};
            api = created;
            return created;
        }

        async function download(): Promise<FakeRequest> {
            await new Promise<void>(resolve => setImmediate(resolve));
            facade.loadSoundFontFromUrl('/sound.sf2', false);
            return FakeRequest.last;
        }

        it('soundfont-http-errors-keep-the-loaded-soundfont', async () => {
            const player = createPlayer();
            player.tex('C4 D4 E4 F4');
            const soundFont = await TestPlatform.loadFile('test-data/audio/default.sf2');
            (await download()).respond(200, 'OK', soundFont);
            expect(events).toEqual(['soundFontLoaded']);
            expect(player.isReadyForPlayback).toBe(true);

            events = [];
            const request = await download();
            request.respond(404, 'Not Found', html);
            expect(events).toEqual(['error', 'soundFontLoadFailed']);
            expect(failures[0]).toBeInstanceOf(FileLoadError);
            expect(failures[0].message).toBe('Could not load /sound.sf2: HTTP 404 Not Found');
            expect((failures[0] as FileLoadError).xhr.status).toBe(404);
            expect(player.isReadyForPlayback).toBe(true);
        });

        it('soundfont-network-errors-have-a-message', async () => {
            createPlayer();
            (await download()).onerror!({ type: 'error' });
            expect(events).toEqual(['error', 'soundFontLoadFailed']);
            expect(failures[0]).toBeInstanceOf(FileLoadError);
            expect(failures[0].message.startsWith('Could not load /sound.sf2: No data received.')).toBe(true);
        });

        it('soundfont-html-pages-fail-as-invalid-data', async () => {
            createPlayer();
            (await download()).respond(200, 'OK', html);
            expect(events).toEqual(['error', 'soundFontLoadFailed']);
            expect(failures[0]).not.toBeInstanceOf(FileLoadError);
        });

        it('soundfont-status-0-loads-only-with-data', async () => {
            createPlayer();
            const soundFont = await TestPlatform.loadFile('test-data/audio/default.sf2');
            (await download()).respond(0, '', soundFont);
            expect(events).toEqual(['soundFontLoaded']);
            events = [];
            (await download()).respond(0, '', new Uint8Array(0));
            expect(events).toEqual(['error', 'soundFontLoadFailed']);
            expect(failures[0]).toBeInstanceOf(FileLoadError);
        });

        it('soundfont-downloads-end-silently-after-destroy', async () => {
            const player = createPlayer();
            const request = await download();
            let progress = 0;
            facade.soundFontLoad.on(() => progress++);
            request.onprogress!({ loaded: 1, total: 2 });
            expect(progress).toBe(1);

            player.destroy();
            (facade as unknown as Record<string, unknown>)._isDestroyed = true;
            request.onprogress!({ loaded: 2, total: 2 });
            request.respond(404, 'Not Found', html);
            request.onerror!({ type: 'error' });
            expect(progress).toBe(1);
            expect(events).toEqual([]);
        });

        it('score-http-errors-name-the-url-and-status', () => {
            const errors: Error[] = [];
            ScoreLoader.loadScoreAsync(
                '/song.gp',
                () => {},
                e => errors.push(e)
            );
            FakeRequest.last.respond(403, '', html);
            expect(errors.length).toBe(1);
            expect(errors[0]).toBeInstanceOf(FileLoadError);
            expect(errors[0].message).toBe('Could not load /song.gp: HTTP 403');
        });
    });
});
