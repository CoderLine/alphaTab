/**
 * What the browser platform reports to the `error` event about the setup of the page and the browser.
 *
 * @target web
 */
import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import type { SettingsJson } from '@coderline/alphatab/generated/SettingsJson';
import { type ILogger, Logger } from '@coderline/alphatab/Logger';
import { AlphaTabSurface } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import { BrowserPlatformFacade } from '@coderline/alphatab/platform/javascript/BrowserPlatformFacade';
import { Settings } from '@coderline/alphatab/Settings';
import type { FontLoadingChecker } from '@coderline/alphatab/util/FontLoadingChecker';
import { type FakeDocument, FakeWindow } from 'test/platform/javascript/host/FakeDom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('BrowserSetupErrorsTests', () => {
    let previousLog: ILogger;
    let frames: (() => void)[] = [];
    const facades: BrowserPlatformFacade[] = [];

    beforeEach(() => {
        previousLog = Logger.log;
        Logger.log = { debug: () => {}, info: () => {}, warning: () => {}, error: () => {} };
        frames = [];
        // biome-ignore lint/style/useNamingConvention: the constant of the DOM global
        vi.stubGlobal('Node', { DOCUMENT_FRAGMENT_NODE: 11 });
        vi.stubGlobal('window', {
            setTimeout: () => 0,
            setInterval: () => 0,
            clearInterval: () => {},
            requestAnimationFrame: (action: () => void) => frames.push(action)
        });
    });

    afterEach(() => {
        for (const facade of facades.splice(0)) {
            facade.destroy();
        }
        Logger.log = previousLog;
        vi.unstubAllGlobals();
    });

    /** A document whose music font fails to load, or never settles, and whose style elements have the given sheet. */
    function createDocument(musicFont: 'fails' | 'pending', sheet: unknown): FakeDocument {
        const document = new FakeWindow().document;
        const createElement = document.createElement.bind(document);
        return Object.assign(document, {
            createElement: (tag: string) => Object.assign(createElement(tag), { sheet }),
            fonts: {
                ready: Promise.resolve(),
                load: (font: string) =>
                    musicFont === 'fails' && font.includes('alphaTab')
                        ? Promise.reject(new Error('404'))
                        : new Promise(() => {})
            }
        });
    }

    function createFacade(document: FakeDocument, errors: Error[]): BrowserPlatformFacade {
        const element = document.createElement('div');
        document.body.appendChild(element);
        // the constructor requires a browser
        const facade = Object.create(BrowserPlatformFacade.prototype) as BrowserPlatformFacade;
        const state = facade as unknown as Record<string, unknown>;
        state.rootElement = element;
        state._fontCheckers = new Map<string, FontLoadingChecker>();
        const settings = new Settings();
        settings.core.useWorkers = false;
        const surface = new AlphaTabSurface(
            () => 0,
            () => {}
        );
        const api = { settings, surface, onError: (e: Error) => errors.push(e) };
        facade.initialize(api as unknown as AlphaTabApiBase<SettingsJson | Settings>);
        facades.push(facade);
        return facade;
    }

    function runFrame(): void {
        for (const action of frames.splice(0)) {
            action();
        }
    }

    it('missing-music-font-is-reported-to-every-api-object', async () => {
        const document = createDocument('fails', {});
        const first: Error[] = [];
        createFacade(document, first);
        await vi.waitFor(() => expect(frames.length).toBe(1));
        runFrame();
        expect(first.length).toBe(1);
        expect(first[0].message).toMatch(/core\.fontDirectory/);
        expect((first[0].cause as Error).message).toBe('404');

        const second: Error[] = [];
        createFacade(document, second);
        // the app subscribes after the constructor
        expect(second).toEqual([]);
        runFrame();
        expect(second.length).toBe(1);
        expect(first.length).toBe(1);
    });

    it('blocked-inline-styles-are-reported', () => {
        const errors: Error[] = [];
        createFacade(createDocument('pending', null), errors);
        expect(errors).toEqual([]);
        runFrame();
        expect(errors.length).toBe(1);
        expect(errors[0].message).toMatch(/style-src/);
    });

    it('missing-web-audio-is-reported-when-a-player-is-created', () => {
        const errors: Error[] = [];
        const facade = createFacade(createDocument('pending', {}), errors);
        runFrame();
        expect(errors).toEqual([]);

        expect(facade.createWorkerPlayer()).toBe(null);
        expect(errors).toEqual([]);
        runFrame();
        expect(errors.length).toBe(1);
        expect(errors[0].message).toMatch(/Web Audio API/);
    });
});
