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
import { type FakeDocument, type FakeElement, FakeShadowRoot, FakeWindow } from 'test/platform/javascript/host/FakeDom';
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

    function createFacade(element: FakeElement, settings: Settings = new Settings()): BrowserPlatformFacade {
        // the constructor requires a browser
        const facade = Object.create(BrowserPlatformFacade.prototype) as BrowserPlatformFacade;
        const state = facade as unknown as Record<string, unknown>;
        state.rootElement = element;
        state._fontCheckers = new Map<string, FontLoadingChecker>();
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

    it('an-empty-font-list-uses-the-default-music-font', () => {
        const document = new FakeWindow().document;
        const element = document.createElement('div');
        const other = document.createElement('div');
        document.body.appendChild(element);
        document.body.appendChild(other);
        const settings = new Settings();
        settings.fillFromJson({ core: { smuflFontSources: null as never } });
        const facade = createFacade(element);
        const otherFacade = createFacade(other, settings);
        expect(styleIds(document.head)).toEqual(['alphaTabStyleShared', 'alphaTabStyle']);
        facade.destroy();
        otherFacade.destroy();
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

    it('a-container-moved-to-another-window-releases-the-styles-of-its-first-window', () => {
        const first = new FakeWindow().document;
        const moved = first.createElement('div');
        first.body.appendChild(moved);
        const second = new FakeWindow().document;
        const other = second.createElement('div');
        second.body.appendChild(other);
        const movedFacade = createFacade(moved);
        const otherFacade = createFacade(other);

        second.body.appendChild(moved);
        (moved as { ownerDocument: FakeDocument }).ownerDocument = second;
        movedFacade.destroy();
        expect(styleIds(first.head)).toEqual(['alphaTabStyleShared']);
        expect(styleIds(second.head)).toEqual(['alphaTabStyleShared', 'alphaTabStyle']);
        otherFacade.destroy();
        expect(styleIds(second.head)).toEqual(['alphaTabStyleShared']);
    });

    it('a-container-of-a-reloaded-window-keeps-the-styles-of-the-new-document', () => {
        const window = new FakeWindow();
        const before = window.document;
        const element = before.createElement('div');
        before.body.appendChild(element);
        const facade = createFacade(element);

        const after = new FakeWindow().document;
        (window as { document: FakeDocument }).document = after;
        (after as { defaultView: FakeWindow }).defaultView = window;
        const newElement = after.createElement('div');
        after.body.appendChild(newElement);
        const newFacade = createFacade(newElement);

        facade.destroy();
        expect(styleIds(before.head)).toEqual(['alphaTabStyleShared']);
        expect(styleIds(after.head)).toEqual(['alphaTabStyleShared', 'alphaTabStyle']);
        newFacade.destroy();
        expect(styleIds(after.head)).toEqual(['alphaTabStyleShared']);
    });
});
