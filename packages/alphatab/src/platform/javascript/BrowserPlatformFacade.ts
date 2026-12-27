import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import { AlphaTabSource, AlphaTabSourceKind } from '@coderline/alphatab/AlphaTabSource';
import { CoreSettings, FontFileFormat } from '@coderline/alphatab/CoreSettings';
import { Environment } from '@coderline/alphatab/Environment';
import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import { FileDownload } from '@coderline/alphatab/FileDownload';
import type { SettingsJson } from '@coderline/alphatab/generated/SettingsJson';
import { SettingsSerializer } from '@coderline/alphatab/generated/SettingsSerializer';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { Logger } from '@coderline/alphatab/Logger';
import { type Font, FontStyle, FontWeight } from '@coderline/alphatab/model/Font';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import { Score } from '@coderline/alphatab/model/Score';
import { NotationMode } from '@coderline/alphatab/NotationSettings';
import { ProgressEventArgs } from '@coderline/alphatab/ProgressEventArgs';
import { InitialSource, type IPlatformFacade } from '@coderline/alphatab/platform/IPlatformFacade';
import { AudioElementBackingTrackSynthOutput } from '@coderline/alphatab/platform/javascript/AudioElementBackingTrackSynthOutput';
import { WebSynthOutputFactory } from '@coderline/alphatab/platform/javascript/BrowserSynthSupport';
import { WebHost } from '@coderline/alphatab/platform/javascript/host/WebHost';
import { WebFontCollector } from '@coderline/alphatab/platform/javascript/WebFontCollector';
import { WebPlatform } from '@coderline/alphatab/platform/javascript/WebPlatform';
import { WebWorkerFactories } from '@coderline/alphatab/platform/javascript/WebWorkerFactories';
import { FontSizes } from '@coderline/alphatab/platform/svg/FontSizes';
import { TextFontsVersion } from '@coderline/alphatab/platform/TextFontsVersion';
import type { IAlphaTabRenderingWorker } from '@coderline/alphatab/platform/worker/AlphaTabWorkerProtocol';
import { AlphaTabWorkerScoreRenderer } from '@coderline/alphatab/platform/worker/AlphaTabWorkerScoreRenderer';
import type { RenderingResources } from '@coderline/alphatab/RenderingResources';
import type { IScoreRenderer } from '@coderline/alphatab/rendering/IScoreRenderer';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { DeprecatedSoundFontUrls } from '@coderline/alphatab/synth/DeprecatedSoundFontUrls';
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
 * The platform services of the API object in the browser: fonts, workers, Web Audio, the score and SoundFont
 * downloads, DOM and jQuery events, and the `core.file`/`core.tex` content of the element. Its {@link host}
 * displays the API object in the element.
 * @target web
 * @internal
 */
export class BrowserPlatformFacade implements IPlatformFacade<SettingsJson | Settings> {
    private _fontCheckers: Map<string, FontLoadingChecker> = new Map();
    private _api!: AlphaTabApiBase<SettingsJson | Settings>;
    private _host: WebHost | null = null;
    private _contents: string = '';
    private _file: string | null = null;
    private _initialTrackIndexes: number[] = [];
    private _isDestroyed: boolean = false;
    private _webFont!: RegisteredWebFont;
    /** The document holding the style elements; the element can move to another one. */
    private _styleDocument!: Document;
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
    private readonly _deprecatedSoundFontUrls: DeprecatedSoundFontUrls = new DeprecatedSoundFontUrls();

    public readonly rootElement: HTMLElement;
    public readonly areWorkersSupported: boolean;
    public readonly canRenderChanged: IEventEmitter = new EventEmitter();
    public readonly isUiThread: boolean = true;

    /**
     * The progress of the SoundFont downloads (`api.soundFontLoad`).
     */
    public readonly soundFontLoad: IEventEmitterOfT<ProgressEventArgs> = new EventEmitterOfT<ProgressEventArgs>();

    public get resizeThrottle(): number {
        return 10;
    }

    public get canRender(): boolean {
        return this._fontsReady && this._areAllFontsLoaded();
    }

    /**
     * The host displaying the API object in {@link rootElement}; created by {@link initialize}.
     */
    public get host(): WebHost {
        return this._host!;
    }

    public constructor(rootElement: HTMLElement) {
        if (Environment.webPlatform !== WebPlatform.Browser && Environment.webPlatform !== WebPlatform.BrowserModule) {
            throw new AlphaTabError(
                AlphaTabErrorType.General,
                'Usage of AlphaTabApi is only possible in browser environments. For usage in node use the Low Level APIs'
            );
        }
        rootElement.classList.add('alphaTab');
        this.rootElement = rootElement;
        this.areWorkersSupported = 'Worker' in window;
    }

    /**
     * The settings of the API object: `raw` with the `data-*` attributes of the element applied. Has no side effects.
     */
    public convertSettings(raw: SettingsJson | Settings): Settings {
        const settings: Settings = raw instanceof Settings ? raw : JsonConverter.jsObjectToSettings(raw);
        SettingsSerializer.fromJson(settings, this._getDataAttributes());
        if (settings.notation.notationMode === NotationMode.SongBook) {
            settings.setSongBookModeSettings();
        }
        return settings;
    }

    public initialize(api: AlphaTabApiBase<SettingsJson | Settings>): void {
        this._api = api;
        const settings = api.settings;
        this._setupFontCheckers(settings);

        this._initialTrackIndexes = BrowserPlatformFacade.parseTracks(settings.core.tracks);
        const element = this.rootElement;
        if (settings.core.tex) {
            this._contents = element.textContent ?? '';
            element.textContent = '';
        }
        this._createStyleElements(settings);
        // the rules of the document do not reach into a shadow root, a @font-face inside of one is ignored
        if (element.getRootNode().nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
            const ids = `#alphaTabStyleShared,#alphaTabStyle${this._webFont.fontSuffix}`;
            for (const style of element.ownerDocument.querySelectorAll(ids)) {
                element.appendChild(style.cloneNode(true));
            }
        }
        settings.display.resources.smuflFontFamilyName = this._webFont.familyName;
        if (this._webFont.elements.get(this._styleDocument)!.element.sheet === null) {
            this._reportError(
                "The Content Security Policy of the page blocks the inline styles of alphaTab, so the score has no note heads and other symbols (allow 'unsafe-inline' in style-src)."
            );
        }
        this._file = settings.core.file;
        if (this._isWorkerTextMeasurement(settings)) {
            this._prepareFontCollection(true);
        }

        const host = new WebHost(
            element,
            `at${this._webFont.fontSuffix}`,
            () => api.settings.player,
            () => Environment.getLayoutEngineFactory(api.settings.display.layoutMode).supportsResize
        );
        this._host = host;
        host.attach(api.surface);
    }

    public destroy(): void {
        this._isDestroyed = true;
        this._unsubscribeMusicFont?.();
        this._unsubscribeMusicFont = null;
        const element = this.rootElement;
        element.innerHTML = '';
        const webFont = this._webFont;

        const document = this._styleDocument;
        const styleElement = webFont.elements.get(document);
        if (styleElement) {
            styleElement.usages--;
            if (styleElement.usages <= 0) {
                styleElement.element.remove();
                webFont.elements.delete(document);
            }
        }

        if (webFont.elements.size === 0) {
            BrowserPlatformFacade._registeredWebFonts.delete(webFont.hash);
        }
    }

    public initialSource(): InitialSource | null {
        const trackIndexes = this._initialTrackIndexes;
        if (this._contents) {
            return new InitialSource(AlphaTabSource.tex(this._contents), trackIndexes);
        }
        if (this._file) {
            return new InitialSource(AlphaTabSource.url(this._file), trackIndexes);
        }
        return null;
    }

    public triggerEvent(name: string, details: unknown, nativeEvent?: unknown): void {
        const element: HTMLElement = this.rootElement;
        name = `alphaTab.${name}`;
        const e: any = document.createEvent('CustomEvent');
        const originalMouseEvent: MouseEvent | null = nativeEvent ? (nativeEvent as MouseEvent) : null;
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

    /**
     * Whether the value is an `ArrayBuffer`, also one created in another window or frame.
     */
    private static _isArrayBuffer(v: unknown): v is ArrayBuffer {
        // every window has its own ArrayBuffer constructor, instanceof only knows the one of this window
        return Object.prototype.toString.call(v) === '[object ArrayBuffer]';
    }

    public load(data: unknown, success: (score: Score) => void, error: (error: Error) => void): boolean {
        if (data instanceof Score) {
            success(data);
            return true;
        }
        if (BrowserPlatformFacade._isArrayBuffer(data)) {
            const byteArray: Uint8Array = new Uint8Array(data);
            success(ScoreLoader.loadScoreFromBytes(byteArray, this._api.settings));
            return true;
        }
        if (ArrayBuffer.isView(data)) {
            const byteArray: Uint8Array = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
            success(ScoreLoader.loadScoreFromBytes(byteArray, this._api.settings));
            return true;
        }
        if (typeof data === 'string') {
            ScoreLoader.loadScoreAsync(data, success, error, this._api.settings);
            return true;
        }
        if (data instanceof AlphaTabSource && data.kind === AlphaTabSourceKind.Asset) {
            ScoreLoader.loadScoreAsync(data.value as string, success, error, this._api.settings);
            return true;
        }
        return false;
    }

    public loadSoundFont(data: unknown, append: boolean): boolean {
        const player = this._api.player;
        if (!player) {
            return false;
        }

        if (BrowserPlatformFacade._isArrayBuffer(data)) {
            player.loadSoundFont(new Uint8Array(data), append);
            return true;
        }
        if (ArrayBuffer.isView(data)) {
            player.loadSoundFont(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), append);
            return true;
        }
        if (typeof data === 'string') {
            this.loadSoundFontFromUrl(data, append);
            return true;
        }
        return false;
    }

    /**
     * Downloads the SoundFont at `url` into the player, reporting the progress through {@link soundFontLoad} and the
     * `alphaTab.soundFontLoad` DOM event. A failed download fires `soundFontLoadFailed` and leaves the loaded
     * SoundFonts in place.
     */
    public loadSoundFontFromUrl(url: string, append: boolean): void {
        const player = this._api.player;
        if (!player) {
            Logger.warning('AlphaSynth', `The SoundFont ${url} is not loaded: no player exists.`);
            return;
        }

        this._deprecatedSoundFontUrls.check(url);

        Logger.debug('AlphaSynth', `Start loading Soundfont from url ${url}`);
        FileDownload.start(
            url,
            data => this._api.loadSoundFont(data, append),
            error => {
                if (!this._isDestroyed) {
                    (player.soundFontLoadFailed as EventEmitterOfT<Error>).trigger(error);
                }
            },
            e => {
                if (this._isDestroyed) {
                    return;
                }
                Logger.trace('AlphaSynth', `Soundfont downloading: ${e.loaded}/${e.total} bytes`);
                const args = new ProgressEventArgs(e.loaded, e.total);
                (this.soundFontLoad as EventEmitterOfT<ProgressEventArgs>).trigger(args);
                this.triggerEvent('soundFontLoad', args);
            }
        );
    }

    public createWorkerRenderer(): IScoreRenderer {
        let worker: IAlphaTabRenderingWorker | undefined;
        try {
            worker = WebWorkerFactories.createAlphaTabWebWorker(this._api.settings, e => this._api.onError(e));
            const renderer = new AlphaTabWorkerScoreRenderer(this._api.settings, worker, this._api.surface.renderScale);
            if (this._isWorkerTextMeasurement(this._api.settings)) {
                this._prepareFontCollection(false);
                renderer.fontCollector = this._fontCollector;
            }
            return renderer;
        } catch (e) {
            Logger.warning(
                'Renderer',
                'Failed to create worker for background rendering, fallback to non-worker rendering',
                e
            );
            return new ScoreRenderer(this._api.settings);
        }
    }

    /**
     * Creates the player: alphasynth synthesizing on a web worker and playing through
     * the Web Audio API (audio worklet or ScriptProcessor, see `PlayerSettings.outputMode`).
     */
    public createWorkerPlayer(): IAlphaSynth | null {
        if (!('AudioContext' in window) || !WebWorkerFactories.createAlphaSynthWebWorker) {
            this._reportError('The browser does not support the Web Audio API or web workers, so there is no player.');
            return null;
        }

        let player: IAlphaSynth;
        try {
            player = SynthPlayerFactory.createPlayer(this._synthOutputs(), this._api.settings);
        } catch (e) {
            Logger.error('Player', 'Failed to create the player', e);
            return null;
        }

        this._loadSoundFontOnReady(player);
        return player;
    }

    public createBackingTrackPlayer(): IAlphaSynth | null {
        try {
            return this._withSynthesizerSoundFont(
                AudioElementBackingTrackSynthOutput.createPlayer(this._synthOutputs(), this._api.settings, e =>
                    this._api.onError(e)
                )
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

    public createWorkerAudioExporter(synth: IAlphaSynth | null): IAudioExporterWorker {
        return SynthPlayerFactory.createAudioExporter(this._synthOutputs(), synth);
    }

    public postToUi(action: () => void): void {
        action();
    }

    public beginInvoke(action: () => void): void {
        window.requestAnimationFrame(action);
    }

    public throttle(action: () => void, delay: number): () => void {
        let timeoutId: number = 0;
        return () => {
            Environment.globalThis.clearTimeout(timeoutId);
            timeoutId = Environment.globalThis.setTimeout(action, delay);
        };
    }

    public now(): number {
        return performance.now();
    }

    public discardRenderResult(_result: RenderFinishedEventArgs): void {
        // DOM nodes and markup need no disposal
    }

    /**
     * The track indexes of a `core.tracks` value or a `tracks` argument of the web API object: a number, an array
     * of numbers or tracks, a JSON string of those, or `'all'` (`[-1]`).
     */
    public static parseTracks(tracksData: unknown): number[] {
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

    /**
     * Creates the default CSS styles used across all alphaTab instances.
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
                .at-surface::before {
                    content: '';
                    display: grid;
                    grid-template-columns: inherit;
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

    /** Loads `player.soundFont` into `player` once it is ready. */
    private _loadSoundFontOnReady(player: IAlphaSynth): void {
        player.ready.on(() => {
            if (this._api.settings.player.soundFont) {
                this.loadSoundFontFromUrl(this._api.settings.player.soundFont, false);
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
                    this.loadSoundFontFromUrl(soundFont, false);
                }
            }, 0);
        };
        player.ready.on(load);
        player.soundFontRequested.on(load);
        return player;
    }

    private _synthOutputs(): WebSynthOutputFactory {
        return new WebSynthOutputFactory(
            this._api.settings,
            settings => WebWorkerFactories.createAlphaSynthWebWorker(settings, e => this._api.onError(e)),
            WebWorkerFactories.createAlphaSynthAudioWorklet
        );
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
        this._fontCollector = new WebFontCollector(this.rootElement.ownerDocument);
        if (gatesRendering) {
            this._fontsReady = false;
        }
        this._updateCanRender();
    }

    private _runFontCollection(collector: WebFontCollector): void {
        const families: string[] = [];
        for (const font of BrowserPlatformFacade._textFonts(this._api.settings.display.resources)) {
            families.push(...font.families);
        }
        const start = performance.now();
        const collection = collector.collect(families).then(() => {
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

    /**
     * Registers one checker per family list, which waits for the styles and weights used with the list.
     */
    private _setupFontCheckers(settings: Settings): void {
        const root = this.rootElement.ownerDocument;
        const variants = new Map<string, { families: string[]; variants: Set<string> }>();
        for (const font of BrowserPlatformFacade._textFonts(settings.display.resources)) {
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
                const checker: FontLoadingChecker = new FontLoadingChecker(
                    root,
                    entry.families,
                    Array.from(entry.variants)
                );
                this._fontCheckers.set(key, checker);
                checker.fontLoaded.on(this._onTextFontLoaded.bind(this));
                checker.checkForFontAvailability();
            }
        }
    }

    private _createStyleElements(settings: Settings): void {
        const root = this.rootElement.ownerDocument!;
        this._styleDocument = root;
        BrowserPlatformFacade.createSharedStyleElement(root);

        // SmuFl Font Specific style

        const smuflFontSources = settings.core.smuflFontSources?.size
            ? settings.core.smuflFontSources
            : CoreSettings.buildDefaultSmuflFontSources(settings.core.fontDirectory);

        // create a simple unique hash for the font source definition
        // as data urls might be used we don't want to just use the plain strings.
        const hash = BrowserPlatformFacade._cyrb53(smuflFontSources.values());

        // reuse existing style if available
        const registeredWebFonts = BrowserPlatformFacade._registeredWebFonts;
        if (registeredWebFonts.has(hash)) {
            const webFont = registeredWebFonts.get(hash)!;
            this._fontCheckers.set(webFont.familyName, webFont.checker);
            this._subscribeMusicFont(webFont.checker);
            this._createStyleElement(webFont, root);
            this._webFont = webFont;
            return;
        }

        const fontSuffix = registeredWebFonts.size === 0 ? '' : String(registeredWebFonts.size);
        const familyName = `alphaTab${fontSuffix}`;

        const src = Array.from(smuflFontSources.entries())
            .map(e => `url(${JSON.stringify(e[1])}) format('${BrowserPlatformFacade._cssFormat(e[0])}')`)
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

        const checker = new FontLoadingChecker(root, [familyName]);
        this._subscribeMusicFont(checker);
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

    private _subscribeMusicFont(checker: FontLoadingChecker): void {
        const unsubscribeLoaded = checker.fontLoaded.on(() => this._updateCanRender());
        const unsubscribeFailed = checker.fontLoadFailed.on(e =>
            this._reportError(
                'The music font did not load, so the score stays empty. Its files could not be downloaded (check core.fontDirectory or core.smuflFontSources) or the Content Security Policy of the page blocks them (check font-src).',
                e
            )
        );
        this._unsubscribeMusicFont = () => {
            unsubscribeLoaded();
            unsubscribeFailed();
        };
    }

    /**
     * Raises the `error` event once the app had the chance to subscribe, for errors found while the API object is
     * created.
     */
    private _reportError(message: string, cause?: Error): void {
        this.beginInvoke(() => this._api.onError(new AlphaTabError(AlphaTabErrorType.General, message, cause)));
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

    private _getDataAttributes(): Map<string, unknown> {
        const dataAttributes: Map<string, unknown> = new Map<string, unknown>();
        const element: HTMLElement = this.rootElement;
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
}
