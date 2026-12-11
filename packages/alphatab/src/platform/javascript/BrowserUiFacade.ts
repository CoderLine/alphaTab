import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import { CoreSettings, FontFileFormat } from '@coderline/alphatab/CoreSettings';
import { Environment } from '@coderline/alphatab/Environment';
import { EventEmitter, type IEventEmitter } from '@coderline/alphatab/EventEmitter';
import type { SettingsJson } from '@coderline/alphatab/generated/SettingsJson';
import { SettingsSerializer } from '@coderline/alphatab/generated/SettingsSerializer';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { Logger } from '@coderline/alphatab/Logger';
import { type Font, FontStyle, FontWeight } from '@coderline/alphatab/model/Font';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import { Score } from '@coderline/alphatab/model/Score';
import { NotationMode } from '@coderline/alphatab/NotationSettings';
import { ScrollMode } from '@coderline/alphatab/PlayerSettings';
import { Cursors } from '@coderline/alphatab/platform/Cursors';
import type { IContainer } from '@coderline/alphatab/platform/IContainer';
import type { IMouseEventArgs } from '@coderline/alphatab/platform/IMouseEventArgs';
import type { IUiFacade } from '@coderline/alphatab/platform/IUiFacade';
import type { AlphaTabApi } from '@coderline/alphatab/platform/javascript/AlphaTabApi';
import { AudioElementBackingTrackSynthOutput } from '@coderline/alphatab/platform/javascript/AudioElementBackingTrackSynthOutput';
import type { BrowserMouseEventArgs } from '@coderline/alphatab/platform/javascript/BrowserMouseEventArgs';
import { WebSynthOutputFactory } from '@coderline/alphatab/platform/javascript/BrowserSynthSupport';
import { DetachedPartialCache } from '@coderline/alphatab/platform/javascript/DetachedPartialCache';
import { HtmlElementContainer } from '@coderline/alphatab/platform/javascript/HtmlElementContainer';
import { ScalableHtmlElementContainer } from '@coderline/alphatab/platform/javascript/ScalableHtmlElementContainer';
import { WebFontCollector } from '@coderline/alphatab/platform/javascript/WebFontCollector';
import { WebPlatform } from '@coderline/alphatab/platform/javascript/WebPlatform';
import { FontSizes } from '@coderline/alphatab/platform/svg/FontSizes';
import { TextFontsVersion } from '@coderline/alphatab/platform/TextFontsVersion';
import type { IAlphaTabRenderingWorker } from '@coderline/alphatab/platform/worker/AlphaTabWorkerProtocol';
import { AlphaTabWorkerScoreRenderer } from '@coderline/alphatab/platform/worker/AlphaTabWorkerScoreRenderer';
import type { RenderingResources } from '@coderline/alphatab/RenderingResources';
import type { IScoreRenderer } from '@coderline/alphatab/rendering/IScoreRenderer';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';
import { Settings } from '@coderline/alphatab/Settings';
import { AlphaSynth } from '@coderline/alphatab/synth/AlphaSynth';
import { ExternalMediaSynthOutput } from '@coderline/alphatab/synth/ExternalMediaSynthOutput';
import type { IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IAudioExporterWorker } from '@coderline/alphatab/synth/IAudioExporter';
import { SynthPlayerAdapter } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import { SynthPlayerFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import { FontLoadingChecker } from '@coderline/alphatab/util/FontLoadingChecker';

/**
 * @target web
 * @internal
 */
enum ResultState {
    LayoutDone = 0,
    RenderRequested = 1,
    RenderDone = 2,
    Detached = 3
}

/**
 * @target web
 * @internal
 */
interface ResultPlaceholder extends HTMLElement {
    layoutResultId?: string;
    resultState: ResultState;
    renderedResult?: Element[];
    renderedResultId?: string;
    layoutArea: number;
    isOnScreen?: boolean;
}

/**
 * @target web
 * @internal
 */
interface RegisteredWebFont {
    hash: number;
    familyName: string;
    cssSource: string;
    elements: Map<
        HTMLDocument,
        {
            element: HTMLStyleElement;
            usages: number;
        }
    >;
    fontSuffix: string;
    checker: FontLoadingChecker;
}

/**
 * @target web
 * @internal
 */
export class BrowserUiFacade implements IUiFacade<unknown> {
    private _fontCheckers: Map<string, FontLoadingChecker> = new Map();
    private _api!: AlphaTabApiBase<unknown>;
    private _contents: string | null = null;
    private _file: string | null = null;
    private _totalResultCount: number = 0;
    private _initialTrackIndexes: number[] | null = null;
    private _intersectionObserver: IntersectionObserver;
    private _isDestroyed: boolean = false;
    private _barToElementLookup: Map<number, HTMLElement> = new Map<number, HTMLElement>();
    private _resultIdToElementLookup: Map<string, ResultPlaceholder> = new Map<string, ResultPlaceholder>();
    private _webFont!: RegisteredWebFont;
    private _unsubscribeMusicFont: (() => void) | null = null;

    /**
     * Collects the text fonts for a rendering worker; null while no worker renderer measures text.
     */
    private _fontCollector: WebFontCollector | null = null;
    private _isFontCollectionStarted: boolean = false;
    /**
     * Whether rendering may start as far as the font collection is concerned.
     */
    private _fontsReady: boolean = true;
    private _isCanRenderSignaled: boolean = false;

    /**
     * Detached partials are kept for fast scroll-back up to this many viewport areas; older ones are
     * released and rendered again when they become visible.
     */
    private static readonly _detachedViewportBudget = 2;
    private static readonly _detachedMinKept = 2;
    private _detachedPartials: DetachedPartialCache<ResultPlaceholder> = new DetachedPartialCache<ResultPlaceholder>(
        BrowserUiFacade._detachedViewportBudget * 1920 * 1080,
        BrowserUiFacade._detachedMinKept,
        BrowserUiFacade._releaseDetachedPartial
    );

    public rootContainerBecameVisible: IEventEmitter = new EventEmitter();
    public canRenderChanged: IEventEmitter = new EventEmitter();

    public get resizeThrottle(): number {
        return 10;
    }

    public rootContainer: IContainer;
    public areWorkersSupported: boolean;

    public get canRender(): boolean {
        return this._fontsReady && this._areAllFontsLoaded();
    }

    private _areAllFontsLoaded(): boolean {
        let isAnyNotLoaded = false;
        for (const checker of this._fontCheckers.values()) {
            if (!checker.isFontLoaded) {
                isAnyNotLoaded = true;
            }
        }

        if (isAnyNotLoaded) {
            return false;
        }

        Logger.debug('Font', `All fonts loaded: ${this._fontCheckers.size}`);
        return true;
    }

    private _onTextFontLoaded(family: string): void {
        if (this._isDestroyed) {
            return;
        }
        FontSizes.generateFontLookup(family);
        TextFontsVersion.increment();
        this._updateCanRender();
    }

    /**
     * Starts the font collection once all fonts are loaded and signals {@link canRenderChanged} once.
     * `AlphaTabApiBase.render` subscribes to the event without unsubscribing, a second signal would
     * repeat all renders requested before.
     */
    private _updateCanRender(): void {
        if (this._isDestroyed) {
            return;
        }
        const collector = this._fontCollector;
        if (collector && !this._isFontCollectionStarted && this._areAllFontsLoaded()) {
            this._isFontCollectionStarted = true;
            collector.calibrate(BrowserUiFacade._textFonts(this._api.settings.display.resources));
            this._runFontCollection(collector);
        }
        if (!this._isCanRenderSignaled && this.canRender) {
            this._isCanRenderSignaled = true;
            (this.canRenderChanged as EventEmitter).trigger();
        }
    }

    /**
     * Whether text is measured in a worker which can only measure precisely with the page's font files.
     */
    private _isWorkerTextMeasurement(settings: Settings): boolean {
        return (
            settings.core.useWorkers &&
            this.areWorkersSupported &&
            Environment.getRenderEngineFactory(settings.core.engine).supportsWorkers &&
            typeof OffscreenCanvas !== 'undefined'
        );
    }

    /**
     * Prepares the font collection, which starts once all fonts are loaded.
     * @param gatesRendering Whether rendering waits for the collection. A collection prepared after the first
     * render cannot gate anymore, renders before it finishes measure with the tables.
     */
    private _prepareFontCollection(gatesRendering: boolean): void {
        if (this._fontCollector || this._isDestroyed) {
            return;
        }
        const element = (this.rootContainer as HtmlElementContainer).element;
        this._fontCollector = new WebFontCollector(element.ownerDocument);
        if (gatesRendering) {
            this._fontsReady = false;
        }
        this._updateCanRender();
    }

    private _runFontCollection(collector: WebFontCollector): void {
        const families: string[] = [];
        for (const font of BrowserUiFacade._textFonts(this._api.settings.display.resources)) {
            families.push(...font.families);
        }
        const usedFaces: FontFace[] = [];
        for (const checker of this._fontCheckers.values()) {
            usedFaces.push(...checker.loadedFaces);
        }
        const start = performance.now();
        const collection = collector.collect(families, usedFaces).then(() => {
            Logger.debug('Font', `Collected the fonts for the rendering worker in ${performance.now() - start}ms`);
        });
        const budget = new Promise<void>(resolve => {
            window.setTimeout(resolve, WebFontCollector.budgetMillis);
        });
        Promise.race([collection, budget]).then(() => {
            if (this._isDestroyed || this._fontsReady) {
                return;
            }
            this._fontsReady = true;
            this._updateCanRender();
        });
    }

    /**
     * The fonts used for text, everything except the music font.
     */
    private static _textFonts(resources: RenderingResources): Font[] {
        const fonts: Font[] = Array.from(resources.elementFonts.values());
        fonts.push(
            resources.graceFont,
            resources.tablatureFont,
            resources.numberedNotationFont,
            resources.numberedNotationGraceFont,
            resources.fingeringFont,
            resources.inlineFingeringFont,
            resources.effectFont
        );
        return fonts;
    }

    public constructor(rootElement: HTMLElement) {
        if (Environment.webPlatform !== WebPlatform.Browser && Environment.webPlatform !== WebPlatform.BrowserModule) {
            throw new AlphaTabError(
                AlphaTabErrorType.General,
                'Usage of AlphaTabApi is only possible in browser environments. For usage in node use the Low Level APIs'
            );
        }
        rootElement.classList.add('alphaTab');
        this.rootContainer = new HtmlElementContainer(rootElement);
        this.areWorkersSupported = 'Worker' in window;

        this._intersectionObserver = new IntersectionObserver(this._onElementVisibilityChanged.bind(this), {
            threshold: [0, 0.01, 1]
        });
        this._intersectionObserver.observe(rootElement);
    }

    private _onElementVisibilityChanged(entries: IntersectionObserverEntry[]) {
        for (const e of entries) {
            const htmlElement = e.target as HTMLElement;
            if (htmlElement === (this.rootContainer as HtmlElementContainer).element) {
                if (e.isIntersecting) {
                    (this.rootContainerBecameVisible as EventEmitter).trigger();
                    this._intersectionObserver.unobserve((this.rootContainer as HtmlElementContainer).element);
                }
            } else if ('layoutResultId' in htmlElement && this._api.settings.core.enableLazyLoading) {
                const placeholder = htmlElement as ResultPlaceholder;
                placeholder.isOnScreen = e.isIntersecting;
                const rootBounds = e.rootBounds;
                if (rootBounds && rootBounds.width > 0 && rootBounds.height > 0) {
                    this._detachedPartials.budget =
                        BrowserUiFacade._detachedViewportBudget * rootBounds.width * rootBounds.height;
                }
                if (e.isIntersecting) {
                    // missing result or result not matching layout -> request render
                    if (placeholder.renderedResultId !== placeholder.layoutResultId) {
                        if (this._resultIdToElementLookup.has(placeholder.layoutResultId!)) {
                            if (placeholder.resultState !== ResultState.RenderRequested) {
                                placeholder.resultState = ResultState.RenderRequested;
                                this._api.renderer.renderResult(placeholder.layoutResultId!);
                            } else {
                                // Already requested render of this partial, wait for result
                            }
                        } else {
                            htmlElement.replaceChildren();
                        }
                    }
                    // detached and became visible
                    else if (placeholder.resultState === ResultState.Detached) {
                        this._detachedPartials.remove(placeholder);
                        htmlElement.replaceChildren(...placeholder.renderedResult!);
                        placeholder.resultState = ResultState.RenderDone;
                        this._reapplyHighlights(placeholder);
                    }
                } else if (placeholder.resultState === ResultState.RenderDone) {
                    this._detachPartial(placeholder);
                }
            }
        }
    }

    private _detachPartial(placeholder: ResultPlaceholder) {
        placeholder.resultState = ResultState.Detached;
        placeholder.replaceChildren();
        this._detachedPartials.add(placeholder, placeholder.layoutArea);
    }

    private static _releaseDetachedPartial(placeholder: ResultPlaceholder) {
        if (placeholder.resultState === ResultState.Detached) {
            placeholder.resultState = ResultState.LayoutDone;
            placeholder.renderedResult = undefined;
            placeholder.renderedResultId = undefined;
        }
    }

    public createWorkerRenderer(): IScoreRenderer {
        let worker: IAlphaTabRenderingWorker | undefined;
        try {
            worker = BrowserUiFacade.createAlphaTabWebWorker(this._api.settings);
            const renderer = new AlphaTabWorkerScoreRenderer<unknown>(this._api, worker);
            if (this._isWorkerTextMeasurement(this._api.settings)) {
                this._prepareFontCollection(false);
                renderer.fontCollector = this._fontCollector;
            }
            return renderer;
        } catch (e) {
            Logger.error(
                'Renderer',
                'Failed to create worker for background rendering, fallback to non-worker rendering',
                e
            );
            return new ScoreRenderer(this._api.settings);
        }
    }

    public initialize(api: AlphaTabApiBase<unknown>, raw: SettingsJson | Settings): void {
        this._api = api;
        let settings: Settings;
        if (raw instanceof Settings) {
            settings = raw;
        } else {
            settings = JsonConverter.jsObjectToSettings(raw);
        }

        const dataAttributes: Map<string, unknown> = this._getDataAttributes();
        SettingsSerializer.fromJson(settings, dataAttributes);
        if (settings.notation.notationMode === NotationMode.SongBook) {
            settings.setSongBookModeSettings();
        }
        api.settings = settings;
        this._setupFontCheckers(settings);

        this._initialTrackIndexes = this.parseTracks(settings.core.tracks);
        this._contents = '';
        const element: HtmlElementContainer = api.container as HtmlElementContainer;
        if (settings.core.tex) {
            this._contents = element.element.textContent;
            element.element.innerText = '';
        }
        this._createStyleElements(settings);
        settings.display.resources.smuflFontFamilyName = this._webFont.familyName;
        this._file = settings.core.file;
        if (this._isWorkerTextMeasurement(settings)) {
            this._prepareFontCollection(true);
        }
    }

    /**
     * Registers one checker per family list, which waits for every style and weight used with the list.
     */
    private _setupFontCheckers(settings: Settings): void {
        const variants = new Map<string, { families: string[]; variants: Set<string> }>();
        for (const font of BrowserUiFacade._textFonts(settings.display.resources)) {
            const key = font.families.join(', ');
            let entry = variants.get(key);
            if (!entry) {
                entry = { families: font.families, variants: new Set<string>() };
                variants.set(key, entry);
            }
            entry.variants.add(
                `${font.style === FontStyle.Italic ? 'italic' : 'normal'} ${font.weight === FontWeight.Bold ? 'bold' : 'normal'}`
            );
        }

        for (const [key, entry] of variants) {
            if (!this._fontCheckers.has(key)) {
                const checker: FontLoadingChecker = new FontLoadingChecker(entry.families, Array.from(entry.variants));
                this._fontCheckers.set(key, checker);
                checker.fontLoaded.on(this._onTextFontLoaded.bind(this));
                checker.checkForFontAvailability();
            }
        }
    }

    public destroy(): void {
        this._isDestroyed = true;
        this._unsubscribeMusicFont?.();
        this._unsubscribeMusicFont = null;
        this._intersectionObserver.disconnect();
        const element = (this.rootContainer as HtmlElementContainer).element;
        element.innerHTML = '';
        this._detachedPartials.clear();
        const webFont = this._webFont;

        const styleElement = webFont.elements.get(element.ownerDocument);
        if (styleElement) {
            styleElement.usages--;
            if (styleElement.usages <= 0) {
                styleElement.element.remove();
                webFont.elements.delete(element.ownerDocument);
            }
        }

        if (webFont.elements.size === 0) {
            BrowserUiFacade._registeredWebFonts.delete(webFont.hash);
        }
    }

    public createCanvasElement(): IContainer {
        const canvasElement: HTMLElement = document.createElement('div');
        canvasElement.classList.add('at-surface', `at${this._webFont.fontSuffix}`);
        canvasElement.style.fontSize = '0';
        canvasElement.style.overflow = 'hidden';
        canvasElement.style.lineHeight = '0';
        canvasElement.style.position = 'relative';
        return new HtmlElementContainer(canvasElement);
    }

    public setCanvasOverflow(canvasElement: IContainer, overflow: number, isVertical: boolean): void {
        const html = (canvasElement as HtmlElementContainer).element;
        if (overflow === 0) {
            html.style.boxSizing = '';
            html.style.paddingRight = '';
            html.style.paddingBottom = '';
        } else if (isVertical) {
            html.style.boxSizing = 'content-box';
            html.style.paddingBottom = `${overflow}px`;
        } else {
            html.style.boxSizing = 'content-box';
            html.style.paddingRight = `${overflow}px`;
        }
    }

    public triggerEvent(
        container: IContainer,
        name: string,
        details: unknown = null,
        originalEvent?: IMouseEventArgs
    ): void {
        const element: HTMLElement = (container as HtmlElementContainer).element;
        name = `alphaTab.${name}`;
        const e: any = document.createEvent('CustomEvent');
        const originalMouseEvent: MouseEvent | null = originalEvent
            ? (originalEvent as BrowserMouseEventArgs).mouseEvent
            : null;
        e.initCustomEvent(name, false, false, details);
        if (originalMouseEvent) {
            e.originalEvent = originalMouseEvent;
        }
        element.dispatchEvent(e);
        if (window && 'jQuery' in window) {
            const jquery: any = (window as any).jQuery;
            const args: unknown[] = [];
            args.push(details);
            if (originalMouseEvent) {
                args.push(originalMouseEvent);
            }
            jquery(element).trigger(name, args);
        }
    }

    public load(data: unknown, success: (score: Score) => void, error: (error: Error) => void): boolean {
        if (data instanceof Score) {
            success(data);
            return true;
        }
        if (data instanceof ArrayBuffer) {
            const byteArray: Uint8Array = new Uint8Array(data);
            success(ScoreLoader.loadScoreFromBytes(byteArray, this._api.settings));
            return true;
        }
        if (data instanceof Uint8Array) {
            success(ScoreLoader.loadScoreFromBytes(data, this._api.settings));
            return true;
        }
        if (typeof data === 'string') {
            ScoreLoader.loadScoreAsync(data, success, error, this._api.settings);
            return true;
        }
        return false;
    }

    public loadSoundFont(data: unknown, append: boolean): boolean {
        if (!this._api.player) {
            return false;
        }

        if (data instanceof ArrayBuffer) {
            this._api.player.loadSoundFont(new Uint8Array(data), append);
            return true;
        }
        if (data instanceof Uint8Array) {
            this._api.player.loadSoundFont(data, append);
            return true;
        }
        if (typeof data === 'string') {
            (this._api as AlphaTabApi).loadSoundFontFromUrl(data, append);
            return true;
        }
        return false;
    }

    public initialRender(): void {
        this._api.renderer.preRender.on((_: boolean) => {
            this._totalResultCount = 0;
            this._resultIdToElementLookup.clear();
            this._barToElementLookup.clear();
            this._detachedPartials.clear();
        });

        const initialRender = () => {
            if (this._isDestroyed) {
                return;
            }
            // rendering was possibly delayed due to invisible element
            // in this case we need the correct width for autosize
            this._api.renderer.width = this.rootContainer.width | 0;
            this._api.renderer.updateSettings(this._api.settings);
            if (this._contents) {
                this._api.tex(this._contents, this._initialTrackIndexes ?? undefined);
                this._initialTrackIndexes = null;
            } else if (this._file) {
                ScoreLoader.loadScoreAsync(
                    this._file,
                    s => {
                        if (this._isDestroyed) {
                            return;
                        }
                        this._api.renderScore(s, this._initialTrackIndexes ?? undefined);
                        this._initialTrackIndexes = null;
                    },
                    e => {
                        if (this._isDestroyed) {
                            return;
                        }
                        this._api.onError(e as Error);
                    },
                    this._api.settings
                );
            }
        };

        if (!this.rootContainer!.isVisible) {
            this.rootContainerBecameVisible.on(initialRender);
        } else {
            initialRender();
        }
    }

    private _createStyleElements(settings: Settings): void {
        const root = (this._api.container as HtmlElementContainer).element.ownerDocument!;
        BrowserUiFacade.createSharedStyleElement(root);

        // SmuFl Font Specific style

        const smuflFontSources =
            settings.core.smuflFontSources ?? CoreSettings.buildDefaultSmuflFontSources(settings.core.fontDirectory);

        // create a simple unique hash for the font source definition
        // as data urls might be used we don't want to just use the plain strings.
        const hash = BrowserUiFacade._cyrb53(smuflFontSources.values());

        // reuse existing style if available
        const registeredWebFonts = BrowserUiFacade._registeredWebFonts;
        if (registeredWebFonts.has(hash)) {
            const webFont = registeredWebFonts.get(hash)!;
            this._fontCheckers.set(webFont.familyName, webFont.checker);
            this._unsubscribeMusicFont = webFont.checker.fontLoaded.on(() => this._updateCanRender());
            this._createStyleElement(webFont, root);
            this._webFont = webFont;
            return;
        }

        const fontSuffix = registeredWebFonts.size === 0 ? '' : String(registeredWebFonts.size);
        const familyName = `alphaTab${fontSuffix}`;

        const src = Array.from(smuflFontSources.entries())
            .map(e => `url(${JSON.stringify(e[1])}) format('${BrowserUiFacade._cssFormat(e[0])}')`)
            .join(',');

        const css: string = `
            @font-face {
                font-display: block;
                font-family: '${familyName}';
                src: ${src};
                font-weight: normal;
                font-style: normal;
            }
            .at-surface.at${fontSuffix} .at {
                font-family: '${familyName}';
                speak: none;
                font-style: normal;
                font-weight: normal;
                font-variant: normal;
                text-transform: none;
                line-height: 1;
                line-height: 1;
                -webkit-font-smoothing: antialiased;
                -moz-osx-font-smoothing: grayscale;
                font-size: ${settings.display.resources.engravingSettings.musicFontSize}px;
                overflow: visible !important;
            }`;

        const checker = new FontLoadingChecker([familyName]);
        this._unsubscribeMusicFont = checker.fontLoaded.on(() => this._updateCanRender());
        this._fontCheckers.set(familyName, checker);
        checker.checkForFontAvailability();

        const webFont: RegisteredWebFont = {
            hash,
            familyName,
            elements: new Map(),
            fontSuffix,
            checker,
            cssSource: css
        };

        this._createStyleElement(webFont, root);

        registeredWebFonts.set(hash, webFont);
        this._webFont = webFont;
    }
    private _createStyleElement(webFont: RegisteredWebFont, root: Document) {
        if (webFont.elements.has(root)) {
            webFont.elements.get(root)!.usages++;
            return;
        }

        const styleElement = root.createElement('style');
        styleElement.id = `alphaTabStyle${webFont.fontSuffix}`;
        styleElement.innerHTML = webFont.cssSource;
        root.getElementsByTagName('head').item(0)!.appendChild(styleElement);
        webFont.elements.set(root, {
            element: styleElement,
            usages: 1
        });
    }

    private static _cssFormat(format: FontFileFormat) {
        switch (format) {
            case FontFileFormat.EmbeddedOpenType:
                return 'embedded-opentype';
            case FontFileFormat.Woff:
                return 'woff';
            case FontFileFormat.Woff2:
                return 'woff2';
            case FontFileFormat.OpenType:
                return 'opentype';
            case FontFileFormat.TrueType:
                return 'truetype';
            case FontFileFormat.Svg:
                return 'svg';
        }
    }

    private static _registeredWebFonts: Map<number, RegisteredWebFont> = new Map<number, RegisteredWebFont>();

    /**
     * cyrb53 (c) 2018 bryc (github.com/bryc)
     * License: Public domain (or MIT if needed). Attribution appreciated.
     * A fast and simple 53-bit string hash function with decent collision resistance.
     * Largely inspired by MurmurHash2/3, but with a focus on speed/simplicity
     * @param str
     * @param seed
     * @returns
     */
    private static _cyrb53(strings: Iterable<string>, seed: number = 0) {
        let h1 = 0xdeadbeef ^ seed;
        let h2 = 0x41c6ce57 ^ seed;
        for (const str of strings) {
            for (let i = 0; i < str.length; i++) {
                const ch = str.charCodeAt(i);
                h1 = Math.imul(h1 ^ ch, 2654435761);
                h2 = Math.imul(h2 ^ ch, 1597334677);
            }
        }
        h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
        h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
        h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
        h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
        return 4294967296 * (2097151 & h2) + (h1 >>> 0);
    }

    /**
     * Creates the default CSS styles used across all alphaTab instances.
     * @target web
     * @internal
     */
    public static createSharedStyleElement(root: Document) {
        let styleElement: HTMLStyleElement = root.getElementById('alphaTabStyleShared') as HTMLStyleElement;
        if (!styleElement) {
            styleElement = root.createElement('style');
            styleElement.id = 'alphaTabStyleShared';
            // The font shorthand of the SVG text does not reset these inherited properties. Page values would
            // make the displayed text differ from the measured text. The shorthand does reset font-kerning, to
            // auto, so only an important rule makes it kern like the measuring canvas.
            const css: string = `
                .at-surface * {
                    cursor: default;
                    vertical-align: top;
                    overflow: visible;
                }
                .at-surface-svg text {
                    dominant-baseline: alphabetic;
                    white-space:pre;
                }
                .at-surface svg text {
                    letter-spacing: normal;
                    word-spacing: normal;
                    font-kerning: normal !important;
                    text-transform: none;
                    text-rendering: auto;
                    font-feature-settings: normal;
                    font-variation-settings: normal;
                }`;

            styleElement.innerHTML = css;
            root.getElementsByTagName('head').item(0)!.appendChild(styleElement);
        }
    }

    public parseTracks(tracksData: unknown): number[] {
        if (!tracksData) {
            return [];
        }
        const tracks: number[] = [];
        // decode string
        if (typeof tracksData === 'string') {
            try {
                if (tracksData === 'all') {
                    return [-1];
                }
                tracksData = JSON.parse(tracksData);
            } catch {
                tracksData = [0];
            }
        }
        // decode array
        if (typeof tracksData === 'number') {
            tracks.push(tracksData);
        } else if ('length' in (tracksData as any)) {
            const length: number = (tracksData as any).length;
            const array: unknown[] = tracksData as unknown[];
            for (let i = 0; i < length; i++) {
                const item: unknown = array[i];
                let value: number = 0;
                if (typeof item === 'number') {
                    value = item;
                } else if ('index' in (item as any)) {
                    value = (item as any).index;
                } else {
                    value = Number.parseInt((item as any).toString(), 10);
                }
                if (value >= 0 || value === -1) {
                    tracks.push(value);
                }
            }
        } else if ('index' in (tracksData as any)) {
            tracks.push((tracksData as any).index);
        }
        return tracks;
    }

    private _getDataAttributes(): Map<string, unknown> {
        const dataAttributes: Map<string, unknown> = new Map<string, unknown>();
        const element: HTMLElement = (this._api.container as HtmlElementContainer).element;
        if (element.dataset) {
            for (const key of Object.keys(element.dataset)) {
                let value: unknown = (element.dataset as any)[key];
                try {
                    const stringValue: string = value as string;
                    value = JSON.parse(stringValue);
                } catch {
                    if (value === '') {
                        value = null;
                    }
                }
                dataAttributes.set(key, value);
            }
        } else {
            for (let i = 0; i < element.attributes.length; i++) {
                const attr: Attr = element.attributes.item(i)!;
                const nodeName: string = attr.nodeName;
                if (nodeName.startsWith('data-')) {
                    const keyParts: string[] = nodeName.substr(5).split('-');
                    let key: string = keyParts[0];
                    for (let j = 1; j < keyParts.length; j++) {
                        key += keyParts[j].substr(0, 1).toUpperCase() + keyParts[j].substr(1);
                    }
                    let value: unknown = attr.nodeValue;
                    try {
                        value = JSON.parse(value as string);
                    } catch {
                        if (value === '') {
                            value = null;
                        }
                    }
                    dataAttributes.set(key, value);
                }
            }
        }
        return dataAttributes;
    }

    public beginUpdateRenderResults(renderResult: RenderFinishedEventArgs): void {
        if (!this._resultIdToElementLookup.has(renderResult.id)) {
            return;
        }

        const placeholder = this._resultIdToElementLookup.get(renderResult.id)!;

        const body: any = renderResult.renderResult;
        if (typeof body === 'string') {
            placeholder.innerHTML = body;
        } else if ('nodeType' in body) {
            placeholder.replaceChildren(body as Node);
        }
        placeholder.resultState = ResultState.RenderDone;
        placeholder.renderedResultId = renderResult.id;
        placeholder.renderedResult = Array.from(placeholder.children);
        this._reapplyHighlights(placeholder);
        // scrolled out of view while the render was requested: no visibility change will detach it later
        if (placeholder.isOnScreen === false && this._api.settings.core.enableLazyLoading) {
            this._detachPartial(placeholder);
        }
    }

    public beginAppendRenderResults(renderResult: RenderFinishedEventArgs | null): void {
        const canvasElement: HTMLElement = (this._api.canvasElement as HtmlElementContainer).element;
        // null result indicates that the rendering finished
        if (!renderResult) {
            // so we remove elements that might be from a previous render session
            while (canvasElement.childElementCount > this._totalResultCount) {
                if (this._api.settings.core.enableLazyLoading) {
                    this._intersectionObserver.unobserve(canvasElement.lastChild as Element);
                }
                canvasElement.removeChild(canvasElement.lastElementChild!);
            }
        } else {
            let placeholder: ResultPlaceholder;
            if (this._totalResultCount < canvasElement.childElementCount) {
                placeholder = canvasElement.childNodes.item(this._totalResultCount) as ResultPlaceholder;
            } else {
                placeholder = document.createElement('div') as unknown as ResultPlaceholder;
                canvasElement.appendChild(placeholder);
            }
            placeholder.style.zIndex = '1';
            placeholder.style.position = 'absolute';
            placeholder.style.left = `${renderResult.x}px`;
            placeholder.style.top = `${renderResult.y}px`;
            placeholder.style.width = `${renderResult.width}px`;
            placeholder.style.height = `${renderResult.height}px`;
            placeholder.style.display = 'inline-block';
            placeholder.layoutResultId = renderResult.id;
            placeholder.resultState = ResultState.LayoutDone;
            placeholder.renderedResultId = undefined;
            placeholder.renderedResult = undefined;
            placeholder.layoutArea = renderResult.width * renderResult.height;

            if (!renderResult.reuseViewport) {
                placeholder.textContent = '';
            }
            this._resultIdToElementLookup.set(renderResult.id, placeholder);

            // remember which bar is contained in which node for faster lookup
            // on highlight/unhighlight
            for (let i = renderResult.firstMasterBarIndex; i <= renderResult.lastMasterBarIndex; i++) {
                if (i >= 0) {
                    this._barToElementLookup.set(i, placeholder);
                }
            }

            if (this._api.settings.core.enableLazyLoading) {
                // re-observe to fire event
                this._intersectionObserver.unobserve(placeholder);
                this._intersectionObserver.observe(placeholder);
            }

            this._totalResultCount++;
        }
    }

    /**
     * Creates the player: alphasynth synthesizing on a web worker and playing through
     * the Web Audio API (audio worklet or ScriptProcessor, see `PlayerSettings.outputMode`).
     */
    public createWorkerPlayer(): IAlphaSynth | null {
        if (!('AudioContext' in window)) {
            Logger.error('Player', 'Player requires webworkers and web audio api, browser unsupported');
            return null;
        }

        let player: IAlphaSynth;
        try {
            player = AlphaSynth.createWithPlatformOutput(this._api.settings);
        } catch (e) {
            Logger.error('Player', 'Failed to create the player', e);
            return null;
        }

        this._loadSoundFontOnReady(player);
        return player;
    }

    /** Loads `player.soundFont` into `player` once it is ready. */
    private _loadSoundFontOnReady(player: IAlphaSynth): void {
        player.ready.on(() => {
            if (this._api.settings.player.soundFont) {
                (this._api as AlphaTabApi).loadSoundFontFromUrl(this._api.settings.player.soundFont, false);
            }
        });
    }

    /**
     * A player with a media, given `player.soundFont` whenever its synthesizer is enabled without
     * a sound font. Such a player is ready at once, before the API uses it, so the load waits for
     * the next task.
     */
    private _withSynthesizerSoundFont(player: IAlphaSynth): IAlphaSynth {
        if (!(player instanceof SynthPlayerAdapter)) {
            return player;
        }
        const load = () => {
            Environment.globalThis.setTimeout(() => {
                const soundFont = this._api.settings.player.soundFont;
                if (soundFont && this._api.player && player.claimSoundFontRequest()) {
                    (this._api as AlphaTabApi).loadSoundFontFromUrl(soundFont, false);
                }
            }, 0);
        };
        player.ready.on(load);
        player.soundFontRequested.on(load);
        return player;
    }

    public createWorkerAudioExporter(synth: IAlphaSynth | null): IAudioExporterWorker {
        return SynthPlayerFactory.createAudioExporter(this._synthOutputs(), synth);
    }

    private _synthOutputs(): WebSynthOutputFactory {
        return new WebSynthOutputFactory(
            this._api.settings,
            BrowserUiFacade.createAlphaSynthWebWorker,
            BrowserUiFacade.createAlphaSynthAudioWorklet
        );
    }

    public beginInvoke(action: () => void): void {
        window.requestAnimationFrame(() => {
            action();
        });
    }

    private _highlightedElements: HTMLElement[] = [];
    /**
     * The active highlights as parallel group id / master bar index lists, re-applied to partials
     * whose rendered result is inserted while they are active.
     */
    private _highlightedGroupIds: string[] = [];
    private _highlightedMasterBarIndexes: number[] = [];

    public highlightElements(groupId: string, masterBarIndex: number): void {
        this._highlightedGroupIds.push(groupId);
        this._highlightedMasterBarIndexes.push(masterBarIndex);
        const element = this._barToElementLookup.get(masterBarIndex);
        if (element) {
            this._highlightGroup(element, groupId);
        }
    }

    private _highlightGroup(element: HTMLElement, groupId: string) {
        const elementsToHighlight: HTMLCollection = element.getElementsByClassName(groupId);
        for (let i = 0; i < elementsToHighlight.length; i++) {
            elementsToHighlight.item(i)!.classList.add('at-highlight');
            this._highlightedElements.push(elementsToHighlight.item(i) as HTMLElement);
        }
    }

    private _reapplyHighlights(placeholder: ResultPlaceholder) {
        const masterBarIndexes = this._highlightedMasterBarIndexes;
        for (let i = 0; i < masterBarIndexes.length; i++) {
            if (this._barToElementLookup.get(masterBarIndexes[i]) === placeholder) {
                this._highlightGroup(placeholder, this._highlightedGroupIds[i]);
            }
        }
    }

    public removeHighlights(): void {
        if (this._highlightedGroupIds.length > 0) {
            this._highlightedGroupIds = [];
            this._highlightedMasterBarIndexes = [];
        }
        const highlightedElements = this._highlightedElements;
        if (highlightedElements.length === 0) {
            return;
        }
        for (const element of highlightedElements) {
            element.classList.remove('at-highlight');
        }
        this._highlightedElements = [];
    }

    public destroyCursors(): void {
        const element: HTMLElement = (this._api.container as HtmlElementContainer).element;
        const cursorWrapper: HTMLElement = element.querySelector('.at-cursors') as HTMLElement;
        element.removeChild(cursorWrapper);
    }

    public createCursors(): Cursors | null {
        const element: HTMLElement = (this._api.container as HtmlElementContainer).element;
        const cursorWrapper: HTMLElement = document.createElement('div');
        cursorWrapper.classList.add('at-cursors');
        const selectionWrapper: HTMLElement = document.createElement('div');
        selectionWrapper.classList.add('at-selection');

        const barCursorContainer = this.createScalingElement();
        const beatCursorContainer = this.createScalingElement();

        const barCursor: HTMLElement = barCursorContainer.element;
        barCursor.classList.add('at-cursor-bar');
        const beatCursor: HTMLElement = beatCursorContainer.element;
        beatCursor.classList.add('at-cursor-beat');
        // required css styles
        element.style.position = 'relative';
        element.style.textAlign = 'left';

        cursorWrapper.style.position = 'absolute';
        cursorWrapper.style.zIndex = '1000';
        cursorWrapper.style.display = 'inline';
        cursorWrapper.style.pointerEvents = 'none';

        selectionWrapper.style.position = 'absolute';

        barCursor.style.position = 'absolute';
        barCursor.style.left = '0';
        barCursor.style.top = '0';
        barCursor.style.willChange = 'transform';
        barCursorContainer.width = 1;
        barCursorContainer.height = 1;
        barCursorContainer.setBounds(0, 0, 1, 1);

        beatCursor.style.position = 'absolute';
        beatCursor.style.transition = 'all 0s linear';
        beatCursor.style.left = '0';
        beatCursor.style.top = '0';
        beatCursor.style.willChange = 'transform';
        beatCursorContainer.width = 3;
        beatCursorContainer.height = 1;
        beatCursorContainer.centerAtPosition = true;
        beatCursorContainer.setBounds(0, 0, 1, 1);

        // add cursors to UI
        element.insertBefore(cursorWrapper, element.firstChild);
        cursorWrapper.appendChild(selectionWrapper);
        cursorWrapper.appendChild(barCursor);
        cursorWrapper.appendChild(beatCursor);
        return new Cursors(
            new HtmlElementContainer(cursorWrapper),
            barCursorContainer,
            beatCursorContainer,
            new HtmlElementContainer(selectionWrapper)
        );
    }

    public getOffset(scrollContainer: IContainer | null, container: IContainer): Bounds {
        const element: HTMLElement = (container as HtmlElementContainer).element;
        const bounds: DOMRect = element.getBoundingClientRect();
        let top: number = bounds.top + element.ownerDocument!.defaultView!.pageYOffset;
        let left: number = bounds.left + element.ownerDocument!.defaultView!.pageXOffset;
        if (scrollContainer) {
            const scrollElement: HTMLElement = (scrollContainer as HtmlElementContainer).element;
            const nodeName: string = scrollElement.nodeName.toLowerCase();
            if (nodeName !== 'html' && nodeName !== 'body') {
                const scrollElementOffset: Bounds = this.getOffset(null, scrollContainer);
                top = top + scrollElement.scrollTop - scrollElementOffset.y;
                left = left + scrollElement.scrollLeft - scrollElementOffset.x;
            }
        }

        const b = new Bounds();
        b.x = left;
        b.y = top;
        b.w = bounds.width;
        b.h = bounds.height;
        return b;
    }

    private _scrollContainer: IContainer | null = null;
    public getScrollContainer(): IContainer {
        if (this._scrollContainer) {
            return this._scrollContainer;
        }

        let scrollElement: HTMLElement =
            // tslint:disable-next-line: strict-type-predicates
            typeof this._api.settings.player.scrollElement === 'string'
                ? (document.querySelector(this._api.settings.player.scrollElement) as HTMLElement)
                : (this._api.settings.player.scrollElement as HTMLElement);
        const nodeName: string = scrollElement.nodeName.toLowerCase();
        if (nodeName === 'html' || nodeName === 'body') {
            // https://github.com/CoderLine/alphaTab/issues/205
            // https://github.com/CoderLine/alphaTab/issues/354
            // https://dev.opera.com/articles/fixing-the-scrolltop-bug/
            if ('scrollingElement' in document) {
                scrollElement = document.scrollingElement as HTMLElement;
            } else {
                const userAgent = navigator.userAgent;
                if (userAgent.indexOf('WebKit') !== -1) {
                    scrollElement = (document as HTMLDocument).body;
                } else {
                    scrollElement = (document as HTMLDocument).documentElement;
                }
            }
        }

        this._scrollContainer = new HtmlElementContainer(scrollElement);
        return this._scrollContainer;
    }

    public createSelectionElement(): IContainer | null {
        return this.createScalingElement();
    }

    public createScalingElement(): ScalableHtmlElementContainer {
        const element = document.createElement('div');
        element.style.position = 'absolute';

        // to typical browser zoom levels are:
        // Chromium: 25,33,50,67,75,80,90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500
        // Firefox: 30, 50, 67, 80, 90, 100, 110, 120, 133, 150, 170, 200, 240, 300, 400, 500

        // with having a 100x100 scaling container we should be able to provide appropriate scaling

        const container = new ScalableHtmlElementContainer(element, 100, 100);
        container.width = 1;
        container.height = 1;
        container.setBounds(0, 0, 1, 1);
        return container;
    }

    public scrollToY(element: IContainer, scrollTargetY: number, speed: number): void {
        this._internalScrollToY((element as HtmlElementContainer).element, scrollTargetY, speed);
    }

    public scrollToX(element: IContainer, scrollTargetY: number, speed: number): void {
        this._internalScrollToX((element as HtmlElementContainer).element, scrollTargetY, speed);
    }

    public stopScrolling(scrollElement: IContainer): void {
        // stop any current animation
        const currentAnimation = this._scrollAnimationLookup.get((scrollElement as HtmlElementContainer).element);
        if (currentAnimation !== undefined) {
            this._activeScrollAnimations.delete(currentAnimation);
        }
    }

    private get _nativeBrowserSmoothScroll() {
        const settings = this._api.settings.player;
        return settings.nativeBrowserSmoothScroll && settings.scrollMode !== ScrollMode.Smooth;
    }

    private _scrollAnimationId = 0;
    private readonly _activeScrollAnimations = new Set<number>();
    private readonly _scrollAnimationLookup = new Map<HTMLElement, number>();

    private _internalScrollToY(element: HTMLElement, scrollTargetY: number, speed: number): void {
        if (this._nativeBrowserSmoothScroll) {
            element.scrollTo({
                top: scrollTargetY,
                behavior: 'smooth'
            });
        } else {
            this._internalScrollTo(element, element.scrollTop, scrollTargetY, speed, scroll => {
                element.scrollTop = scroll;
            });
        }
    }

    private _internalScrollTo(
        element: HTMLElement,
        startScroll: number,
        endScroll: number,
        scrollDuration: number,
        setValue: (scroll: number) => void
    ) {
        // stop any current animation
        const currentAnimation = this._scrollAnimationLookup.get(element);
        if (currentAnimation !== undefined) {
            this._activeScrollAnimations.delete(currentAnimation);
        }

        if (scrollDuration === 0) {
            setValue(endScroll);
            return;
        }

        // start new animation
        const animationId = this._scrollAnimationId++;
        this._scrollAnimationLookup.set(element, animationId);
        this._activeScrollAnimations.add(animationId);

        const diff: number = endScroll - startScroll;

        let start: number = 0;
        const step = (x: number) => {
            if (!this._activeScrollAnimations.has(animationId)) {
                return;
            }

            if (start === 0) {
                start = x;
            }
            const time = x - start;
            const percent = Math.min(time / scrollDuration, 1);
            setValue((startScroll + diff * percent) | 0);
            if (time < scrollDuration) {
                window.requestAnimationFrame(step);
            } else {
                this._activeScrollAnimations.delete(animationId);
            }
        };
        window.requestAnimationFrame(step);
    }

    private _internalScrollToX(element: HTMLElement, scrollTargetX: number, speed: number): void {
        if (this._nativeBrowserSmoothScroll) {
            element.scrollTo({
                left: scrollTargetX,
                behavior: 'smooth'
            });
        } else {
            this._internalScrollTo(element, element.scrollLeft, scrollTargetX, speed, scroll => {
                element.scrollLeft = scroll;
            });
        }
    }

    public createBackingTrackPlayer(): IAlphaSynth | null {
        try {
            return this._withSynthesizerSoundFont(
                AudioElementBackingTrackSynthOutput.createPlayer(this._synthOutputs(), this._api.settings)
            );
        } catch (e) {
            Logger.error('Player', 'Failed to create the backing track player', e);
            return null;
        }
    }

    public createExternalMediaPlayer(): IAlphaSynth | null {
        try {
            return this._withSynthesizerSoundFont(
                SynthPlayerFactory.createExternalPlayer(
                    this._synthOutputs(),
                    new ExternalMediaSynthOutput(),
                    this._api.settings
                )
            );
        } catch (e) {
            Logger.error('Player', 'Failed to create the external media player', e);
            return null;
        }
    }

    public throttle(action: () => void, delay: number): () => void {
        let timeoutId: number = 0;
        return () => {
            Environment.globalThis.clearTimeout(timeoutId);
            timeoutId = Environment.globalThis.setTimeout(action, delay);
        };
    }

    /**
     * @internal
     */
    public static createAlphaTabWebWorker: (settings: Settings) => IAlphaTabRenderingWorker;

    /**
     * @internal
     */
    public static createAlphaSynthWebWorker: (settings: Settings) => Worker;

    /**
     * @target web
     * @internal
     */
    public static createAlphaSynthAudioWorklet: (context: AudioContext, settings: Settings) => Promise<void>;
}
