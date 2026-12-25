/**
 * Pins where the browser platform puts its style elements.
 *
 * @target web
 */
import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import type { SettingsJson } from '@coderline/alphatab/generated/SettingsJson';
import { AlphaTabSurface } from '@coderline/alphatab/platform/hosted/AlphaTabSurface';
import { BrowserPlatformFacade } from '@coderline/alphatab/platform/javascript/BrowserPlatformFacade';
import { Settings } from '@coderline/alphatab/Settings';
import { FontLoadingChecker } from '@coderline/alphatab/util/FontLoadingChecker';
import { type FakeElement, FakeShadowRoot, FakeWindow } from 'test/platform/javascript/host/FakeDom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('BrowserStylesTests', () => {
    beforeEach(() => {
        // biome-ignore lint/style/useNamingConvention: the constant of the DOM global
        vi.stubGlobal('Node', { DOCUMENT_FRAGMENT_NODE: 11 });
        vi.spyOn(FontLoadingChecker.prototype, 'checkForFontAvailability').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    function createFacade(element: FakeElement): BrowserPlatformFacade {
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
        facade.initialize({ settings, surface } as unknown as AlphaTabApiBase<SettingsJson | Settings>);
        return facade;
    }

    function styleIds(parent: FakeElement): string[] {
        return parent.children.filter(c => c.nodeName === 'STYLE').map(c => c.id);
    }

    it('a-container-in-the-page-gets-no-copies', () => {
        const document = new FakeWindow().document;
        const element = document.createElement('div');
        document.body.appendChild(element);
        const facade = createFacade(element);
        expect(styleIds(document.head)).toEqual(['alphaTabStyleShared', 'alphaTabStyle']);
        expect(styleIds(element)).toEqual([]);
        facade.destroy();
        expect(styleIds(document.head)).toEqual(['alphaTabStyleShared']);
    });

    it('a-container-in-a-shadow-root-holds-copies-until-destroy', () => {
        const document = new FakeWindow().document;
        const element = document.createElement('div');
        new FakeShadowRoot(document).appendChild(element);
        const facade = createFacade(element);
        expect(styleIds(document.head)).toEqual(['alphaTabStyleShared', 'alphaTabStyle']);
        expect(styleIds(element)).toEqual(['alphaTabStyleShared', 'alphaTabStyle']);
        facade.destroy();
        expect(styleIds(element)).toEqual([]);
    });
});
