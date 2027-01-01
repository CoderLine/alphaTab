import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { SynthProcessor } from '@coderline/alphasynth/webaudio/SynthProcessor';
import { SynthWorkerHost } from '@coderline/alphasynth/webaudio/SynthWorkerHost';
import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import { VersionInfo } from '@coderline/alphatab/generated/VersionInfo';
import { AlphaTexImporter } from '@coderline/alphatab/importer/AlphaTexImporter';
import { CapellaImporter } from '@coderline/alphatab/importer/CapellaImporter';
import { Gp3To5Importer } from '@coderline/alphatab/importer/Gp3To5Importer';
import { Gp7To8Importer } from '@coderline/alphatab/importer/Gp7To8Importer';
import { GpxImporter } from '@coderline/alphatab/importer/GpxImporter';
import { MusicXmlImporter } from '@coderline/alphatab/importer/MusicXmlImporter';
import type { ScoreImporter } from '@coderline/alphatab/importer/ScoreImporter';
import { TablEditImporter } from '@coderline/alphatab/importer/TablEditImporter';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import { Logger } from '@coderline/alphatab/Logger';
import type { Font } from '@coderline/alphatab/model/Font';
import { GolpeType } from '@coderline/alphatab/model/GolpeType';
import { HarmonicType } from '@coderline/alphatab/model/HarmonicType';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import type { ITextMeasurer } from '@coderline/alphatab/platform/ITextMeasurer';
import { WebSynthOutputFactory } from '@coderline/alphatab/platform/javascript/BrowserSynthSupport';
import { Html5Canvas } from '@coderline/alphatab/platform/javascript/Html5Canvas';
import { WebFontCollector } from '@coderline/alphatab/platform/javascript/WebFontCollector';
import { WebPlatform } from '@coderline/alphatab/platform/javascript/WebPlatform';
import { WebWorkerFactories } from '@coderline/alphatab/platform/javascript/WebWorkerFactories';
import { SkiaCanvas } from '@coderline/alphatab/platform/skia/SkiaCanvas';
import { CssFontSvgCanvas } from '@coderline/alphatab/platform/svg/CssFontSvgCanvas';
import { AlphaTabWebWorker } from '@coderline/alphatab/platform/worker/AlphaTabWebWorker';
import type { IAlphaTabWorkerGlobalScope } from '@coderline/alphatab/platform/worker/AlphaTabWorkerProtocol';
import { type BarRendererFactory, EffectBandMode } from '@coderline/alphatab/rendering/BarRendererFactory';
import { alternateEndingsEffectInfo } from '@coderline/alphatab/rendering/effects/AlternateEndingsEffectInfo';
import { articulationEffectInfo } from '@coderline/alphatab/rendering/effects/ArticulationEffectInfo';
import { barNumberEffectInfo } from '@coderline/alphatab/rendering/effects/BarNumberEffectInfo';
import { beatBarreEffectInfo } from '@coderline/alphatab/rendering/effects/BeatBarreEffectInfo';
import { beatTimerEffectInfo } from '@coderline/alphatab/rendering/effects/BeatTimerEffectInfo';
import { capoEffectInfo } from '@coderline/alphatab/rendering/effects/CapoEffectInfo';
import { chordsEffectInfo } from '@coderline/alphatab/rendering/effects/ChordsEffectInfo';
import { crescendoEffectInfo } from '@coderline/alphatab/rendering/effects/CrescendoEffectInfo';
import { directionsEffectInfo } from '@coderline/alphatab/rendering/effects/DirectionsEffectInfo';
import { dynamicsEffectInfo } from '@coderline/alphatab/rendering/effects/DynamicsEffectInfo';
import {
    hammerPullLabelEffectInfo,
    slideLabelEffectInfo
} from '@coderline/alphatab/rendering/effects/EffectSlurLabelEffectInfo';
import { fadeEffectInfo } from '@coderline/alphatab/rendering/effects/FadeEffectInfo';
import { fermataEffectInfo } from '@coderline/alphatab/rendering/effects/FermataEffectInfo';
import { fingeringEffectInfo } from '@coderline/alphatab/rendering/effects/FingeringEffectInfo';
import { freeTimeEffectInfo } from '@coderline/alphatab/rendering/effects/FreeTimeEffectInfo';
import { createGolpeEffectInfo } from '@coderline/alphatab/rendering/effects/GolpeEffectInfo';
import { createHarmonicsEffectInfo } from '@coderline/alphatab/rendering/effects/HarmonicsEffectInfo';
import { leftHandTapEffectInfo } from '@coderline/alphatab/rendering/effects/LeftHandTapEffectInfo';
import { letRingEffectInfo } from '@coderline/alphatab/rendering/effects/LetRingEffectInfo';
import {
    additionalLyricsAboveEffectInfo,
    additionalLyricsBelowEffectInfo,
    lyricsAboveEffectInfo,
    lyricsBelowEffectInfo
} from '@coderline/alphatab/rendering/effects/LyricsEffectInfo';
import { markerEffectInfo } from '@coderline/alphatab/rendering/effects/MarkerEffectInfo';
import { noteOrnamentEffectInfo } from '@coderline/alphatab/rendering/effects/NoteOrnamentEffectInfo';
import { numberedBarKeySignatureEffectInfo } from '@coderline/alphatab/rendering/effects/NumberedBarKeySignatureEffectInfo';
import { createOttaviaEffectInfo } from '@coderline/alphatab/rendering/effects/OttaviaEffectInfo';
import { palmMuteEffectInfo } from '@coderline/alphatab/rendering/effects/PalmMuteEffectInfo';
import { pickSlideEffectInfo } from '@coderline/alphatab/rendering/effects/PickSlideEffectInfo';
import { pickStrokeEffectInfo } from '@coderline/alphatab/rendering/effects/PickStrokeEffectInfo';
import { rasgueadoEffectInfo } from '@coderline/alphatab/rendering/effects/RasgueadoEffectInfo';
import { simpleDipWhammyBarEffectInfo } from '@coderline/alphatab/rendering/effects/SimpleDipWhammyBarEffectInfo';
import { slightBeatVibratoEffectInfo } from '@coderline/alphatab/rendering/effects/SlightBeatVibratoEffectInfo';
import { createSlightNoteVibratoEffectInfo } from '@coderline/alphatab/rendering/effects/SlightNoteVibratoEffectInfo';
import { sustainPedalEffectInfo } from '@coderline/alphatab/rendering/effects/SustainPedalEffectInfo';
import { tabWhammyEffectInfo } from '@coderline/alphatab/rendering/effects/TabWhammyEffectInfo';
import { tapEffectInfo } from '@coderline/alphatab/rendering/effects/TapEffectInfo';
import { tempoEffectInfo } from '@coderline/alphatab/rendering/effects/TempoEffectInfo';
import { textEffectInfo } from '@coderline/alphatab/rendering/effects/TextEffectInfo';
import { trillEffectInfo } from '@coderline/alphatab/rendering/effects/TrillEffectInfo';
import { tripletFeelEffectInfo } from '@coderline/alphatab/rendering/effects/TripletFeelEffectInfo';
import { wahPedalEffectInfo } from '@coderline/alphatab/rendering/effects/WahPedalEffectInfo';
import { whammyBarEffectInfo } from '@coderline/alphatab/rendering/effects/WhammyBarEffectInfo';
import { wideBeatVibratoEffectInfo } from '@coderline/alphatab/rendering/effects/WideBeatVibratoEffectInfo';
import { wideNoteVibratoEffectInfo } from '@coderline/alphatab/rendering/effects/WideNoteVibratoEffectInfo';
import { HorizontalScreenLayout } from '@coderline/alphatab/rendering/layout/HorizontalScreenLayout';
import { PageViewLayout } from '@coderline/alphatab/rendering/layout/PageViewLayout';
import { ParchmentLayout } from '@coderline/alphatab/rendering/layout/ParchmentLayout';
import type { ScoreLayout } from '@coderline/alphatab/rendering/layout/ScoreLayout';
import { NumberedBarRenderer } from '@coderline/alphatab/rendering/NumberedBarRenderer';
import { NumberedBarRendererFactory } from '@coderline/alphatab/rendering/NumberedBarRendererFactory';
import { ScoreBarRenderer } from '@coderline/alphatab/rendering/ScoreBarRenderer';
import { ScoreBarRendererFactory } from '@coderline/alphatab/rendering/ScoreBarRendererFactory';
import type { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { SlashBarRenderer } from '@coderline/alphatab/rendering/SlashBarRenderer';
import { SlashBarRendererFactory } from '@coderline/alphatab/rendering/SlashBarRendererFactory';
import { TabBarRenderer } from '@coderline/alphatab/rendering/TabBarRenderer';
import { TabBarRendererFactory } from '@coderline/alphatab/rendering/TabBarRendererFactory';
import type { Settings } from '@coderline/alphatab/Settings';
import { StaveProfile } from '@coderline/alphatab/StaveProfile';

/**
 * A factory for custom layout engines.
 * @internal
 */
export class LayoutEngineFactory {
    /**
     * Whether the layout is considered "vertical" (affects mainly scrolling behavior).
     */
    public readonly vertical: boolean;
    /**
     * Whether a width change lays the score out again; otherwise a resize keeps the layout as it is.
     */
    public readonly supportsResize: boolean;
    /**
     * Creates a new layout instance.
     */
    public readonly createLayout: (renderer: ScoreRenderer) => ScoreLayout;

    public constructor(
        vertical: boolean,
        supportsResize: boolean,
        createLayout: (renderer: ScoreRenderer) => ScoreLayout
    ) {
        this.vertical = vertical;
        this.supportsResize = supportsResize;
        this.createLayout = createLayout;
    }
}

/**
 * A factory for custom render engines.
 * Note for Web: To use a custom engine in workers you have to ensure the engine and registration to the environment are
 * also done in the background worker files (e.g. when bundling)
 * @public
 */
export class RenderEngineFactory {
    /**
     * Whether the layout supports background workers.
     */
    public readonly supportsWorkers: boolean;
    public readonly createCanvas: () => ICanvas;

    /**
     * Whether the images of the engine depend on the render scale, so a change of the device scale renders them
     * again.
     * @internal
     */
    public isRenderScaleSensitive: boolean = true;

    public constructor(supportsWorkers: boolean, canvas: () => ICanvas) {
        this.supportsWorkers = supportsWorkers;
        this.createCanvas = canvas;
    }
}

/**
 * This public class represents the global alphaTab environment where
 * alphaTab looks for information like available layout engines
 * staves etc.
 * This public class represents the global alphaTab environment where
 * alphaTab looks for information like available layout engines
 * staves etc.
 * @partial
 * @public
 */
export class Environment {
    /**
     * The scaling factor to use when rending raster graphics for sharper rendering on high-dpi displays.
     * @internal
     */
    public static highDpiFactor = 1;

    /**
     * @target web
     */
    private static _globalThis: any | undefined = undefined;

    /**
     * @target web
     * @internal
     */
    public static get globalThis(): any {
        if (Environment._globalThis === undefined) {
            try {
                Environment._globalThis = globalThis;
            } catch {
                // globalThis not available
            }

            if (typeof Environment._globalThis === 'undefined') {
                Environment._globalThis = self;
            }
            if (typeof Environment._globalThis === 'undefined') {
                Environment._globalThis = global;
            }
            if (typeof Environment._globalThis === 'undefined') {
                Environment._globalThis = window;
            }
            if (typeof Environment._globalThis === 'undefined') {
                Environment._globalThis = Function('return this')();
            }
        }

        return Environment._globalThis;
    }

    /**
     * @target web
     * @internal
     * @partial
     */
    public static getGlobalWorkerScope<T>(): IAlphaTabWorkerGlobalScope<T> {
        return Environment.globalThis;
    }

    /**
     * @target web
     */
    public static readonly webPlatform: WebPlatform = Environment._detectWebPlatform();

    /**
     * @target web
     */
    public static readonly isWebPackBundled: boolean = Environment._detectWebPack();

    /**
     * @target web
     */
    public static readonly isViteBundled: boolean = Environment._detectVite();

    /**
     * Whether alphaTab runs inside a bundle created by Turbopack (e.g. Next.js).
     * @target web
     * @since 1.9.0
     */
    public static readonly isTurbopackBundled: boolean = Environment._detectTurbopack();

    /**
     * @target web
     */
    public static readonly scriptFile: string | null = Environment._detectScriptFile();

    /**
     * @target web
     */
    public static readonly fontDirectory: string | null = Environment._detectFontDirectory();

    /**
     * @target web
     */
    public static get isRunningInWorker(): boolean {
        return 'WorkerGlobalScope' in Environment.globalThis;
    }

    /**
     * @target web
     */
    public static get isRunningInAudioWorklet(): boolean {
        return 'AudioWorkletGlobalScope' in Environment.globalThis;
    }

    /**
     * @target web
     */
    private static _detectScriptFile(): string | null {
        // custom global constant
        if (!Environment.isRunningInWorker && Environment.globalThis.ALPHATAB_ROOT) {
            let scriptFile = Environment.globalThis.ALPHATAB_ROOT;
            scriptFile = Environment.ensureFullUrl(scriptFile);
            scriptFile = Environment._appendScriptName(scriptFile);
            return scriptFile;
        }

        // browser include as ES6 import
        // <script type="module">
        // import * as alphaTab from 'dist/alphaTab.js';
        try {
            const importUrl = import.meta.url;
            // avoid using file:// urls in case of
            // bundlers like webpack
            if (importUrl && importUrl.indexOf('file://') === -1) {
                return importUrl;
            }
        } catch {
            // ignore potential errors
        }

        // normal browser include as <script>
        if (
            'document' in Environment.globalThis &&
            document.currentScript &&
            document.currentScript instanceof HTMLScriptElement
        ) {
            return document.currentScript.src;
        }

        return null;
    }

    /**
     * @target web
     * @internal
     */
    public static ensureFullUrl(relativeUrl: string | null): string {
        if (!relativeUrl) {
            return '';
        }

        if (!relativeUrl.startsWith('http') && !relativeUrl.startsWith('https') && !relativeUrl.startsWith('file')) {
            let root: string = '';
            const location: Location = Environment.globalThis.location;
            root += location.protocol?.toString();
            root += '//'?.toString();
            if (location.hostname) {
                root += location.hostname?.toString();
            }
            if (location.port) {
                root += ':'?.toString();
                root += location.port?.toString();
            }
            // as it is not clearly defined how slashes are treated in the location object
            // better be safe than sorry here
            if (!relativeUrl.startsWith('/')) {
                const directory: string = location.pathname.split('/').slice(0, -1).join('/');
                if (directory.length > 0) {
                    if (!directory.startsWith('/')) {
                        root += '/'?.toString();
                    }
                    root += directory?.toString();
                }
            }
            if (!relativeUrl.startsWith('/')) {
                root += '/'?.toString();
            }
            root += relativeUrl?.toString();
            return root;
        }
        return relativeUrl;
    }

    private static _appendScriptName(url: string): string {
        // append script name
        if (url && !url.endsWith('.js')) {
            if (!url.endsWith('/')) {
                url += '/';
            }
            url += 'alphaTab.js';
        }
        return url;
    }

    /**
     * @target web
     */
    private static _detectFontDirectory(): string | null {
        if (!Environment.isRunningInWorker && Environment.globalThis.ALPHATAB_FONT) {
            return Environment.ensureFullUrl(Environment.globalThis.ALPHATAB_FONT);
        }

        const scriptFile = Environment.scriptFile;
        if (scriptFile) {
            const lastSlash: number = scriptFile.lastIndexOf(String.fromCharCode(47));
            if (lastSlash >= 0) {
                return `${scriptFile.substr(0, lastSlash)}/font/`;
            }
        }

        return null;
    }

    public static readonly renderEngines: Map<string, RenderEngineFactory> = Environment._createDefaultRenderEngines();

    /**
     * A custom text measurer for the SVG render engine, which cannot measure text on its own.
     * When set, it is asked first for every text the SVG engine measures. If it returns `false`, alphaTab measures
     * the text with the first built-in text engine available (a canvas in browsers, else alphaSkia when enabled),
     * or else with font size tables.
     * Other render engines measure with the engine they draw with and ignore it.
     * A renderer measures each text and font once per layout and keeps short texts, such as fret and bar numbers,
     * across renders and scores; assigning another measurer drops all measurements.
     * @since 1.10.0
     */
    public static textMeasurer: ITextMeasurer | null = null;

    /**
     * @internal
     */
    public static readonly layoutEngines: Map<LayoutMode, LayoutEngineFactory> =
        Environment._createDefaultLayoutEngines();

    /**
     * @internal
     */
    public static readonly staveProfiles: Map<StaveProfile, Set<string>> = Environment._createDefaultStaveProfiles();

    public static getRenderEngineFactory(engine: string): RenderEngineFactory {
        if (!engine || !Environment.renderEngines.has(engine)) {
            return Environment.renderEngines.get('default')!;
        }
        return Environment.renderEngines.get(engine)!;
    }

    /**
     * @internal
     */
    public static getLayoutEngineFactory(layoutMode: LayoutMode): LayoutEngineFactory {
        if (!layoutMode || !Environment.layoutEngines.has(layoutMode)) {
            return Environment.layoutEngines.get(LayoutMode.Page)!;
        }
        return Environment.layoutEngines.get(layoutMode)!;
    }

    /**
     * Gets all default ScoreImporters
     * @returns
     */
    public static buildImporters(): ScoreImporter[] {
        return [
            new Gp3To5Importer(),
            new GpxImporter(),
            new Gp7To8Importer(),
            new MusicXmlImporter(),
            new CapellaImporter(),
            new TablEditImporter(),
            new AlphaTexImporter()
        ];
    }

    private static _createDefaultRenderEngines(): Map<string, RenderEngineFactory> {
        const renderEngines = new Map<string, RenderEngineFactory>();
        const svg = new RenderEngineFactory(true, () => {
            return new CssFontSvgCanvas();
        });
        svg.isRenderScaleSensitive = false;
        renderEngines.set('svg', svg);
        renderEngines.set('default', svg);

        renderEngines.set(
            'skia',
            new RenderEngineFactory(true, () => {
                return new SkiaCanvas();
            })
        );

        Environment._createPlatformSpecificRenderEngines(renderEngines);
        return renderEngines;
    }

    /**
     * Enables the usage of alphaSkia as rendering backend.
     * @param musicFontData The raw binary data of the music font.
     * @param alphaSkia The alphaSkia module.
     */
    public static enableAlphaSkia(musicFontData: ArrayBuffer, alphaSkia: unknown) {
        SkiaCanvas.enable(musicFontData, alphaSkia);
    }

    /**
     * Enables the usage of alphaSkia as rendering backend.
     * @param musicFontData The raw binary data of the music font.
     * @param alphaSkia The alphaSkia module.
     * @target kotlin
     * @targetName kotlin enableAlphaSkia
     * @internal web
     */
    public static enableAlphaSkiaBytes(musicFontData: UnsignedArray<uint8>, alphaSkia: unknown) {
        Environment.enableAlphaSkia(new Uint8Array(musicFontData).buffer, alphaSkia);
    }

    /**
     * Registers a new custom font for the usage in the alphaSkia rendering backend.
     * @param fontData The raw binary data of the font.
     * @returns The font info under which the font was registered.
     */
    public static registerAlphaSkiaCustomFont(fontData: Uint8Array): Font {
        return SkiaCanvas.registerFont(fontData);
    }

    /**
     * Registers a font file for measuring text in the background worker of the SVG render engine.
     * alphaTab sends the files of the page's `@font-face` fonts to the worker on its own. Fonts it cannot read,
     * like a `FontFace` created in JavaScript or a stylesheet it may not fetch, are measured less precisely unless
     * they are registered here. A family with registered faces is not looked up in the page's stylesheets.
     * The font is not added to the page. Register fonts before creating the `AlphaTabApi`.
     * @param family The CSS family name under which the page uses the font.
     * @param source Like for `new FontFace()`: the font file, or a URL or CSS `src` value.
     * @param descriptors Like for `new FontFace()`: the style, weight and further descriptors of the face.
     * @since 1.10.0
     * @target web
     */
    public static registerFontFace(
        family: string,
        source: string | ArrayBuffer | ArrayBufferView,
        descriptors?: FontFaceDescriptors
    ): void {
        WebFontCollector.registerFontFace(family, source, descriptors);
    }

    /**
     * @target web
     * @partial
     */
    private static _createPlatformSpecificRenderEngines(renderEngines: Map<string, RenderEngineFactory>) {
        renderEngines.set(
            'html5',
            new RenderEngineFactory(false, () => {
                return new Html5Canvas();
            })
        );
    }

    /**
     * @internal
     */
    public static readonly defaultRenderers: BarRendererFactory[] = [
        //
        // Slash
        new SlashBarRendererFactory([
            { effect: additionalLyricsAboveEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: additionalLyricsBelowEffectInfo, mode: EffectBandMode.OwnedBottom },
            { effect: lyricsAboveEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: lyricsBelowEffectInfo, mode: EffectBandMode.OwnedBottom },
            { effect: tempoEffectInfo, mode: EffectBandMode.SharedTop },
            { effect: tripletFeelEffectInfo, mode: EffectBandMode.SharedTop },
            { effect: markerEffectInfo, mode: EffectBandMode.SharedTop },
            { effect: directionsEffectInfo, mode: EffectBandMode.SharedTop },
            { effect: freeTimeEffectInfo, mode: EffectBandMode.SharedTop },
            { effect: textEffectInfo, mode: EffectBandMode.SharedTop },
            { effect: beatTimerEffectInfo, mode: EffectBandMode.SharedTop },
            { effect: chordsEffectInfo, mode: EffectBandMode.SharedTop },
            { effect: alternateEndingsEffectInfo, mode: EffectBandMode.SharedTop, order: 1000 },
            { effect: barNumberEffectInfo, mode: EffectBandMode.SharedTop, order: 2000 },
            // closest to the staff of all note-attached bands
            { effect: articulationEffectInfo, mode: EffectBandMode.OwnedTop, order: 3000 }
        ]),

        //
        // Score (standard notation)
        new ScoreBarRendererFactory([
            { effect: additionalLyricsAboveEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: additionalLyricsBelowEffectInfo, mode: EffectBandMode.OwnedBottom },
            { effect: lyricsAboveEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: lyricsBelowEffectInfo, mode: EffectBandMode.OwnedBottom },
            { effect: capoEffectInfo, mode: EffectBandMode.SharedTop },
            { effect: fermataEffectInfo, mode: EffectBandMode.SharedTop },
            { effect: beatBarreEffectInfo, mode: EffectBandMode.SharedTop },
            { effect: noteOrnamentEffectInfo, mode: EffectBandMode.SharedTop },
            { effect: rasgueadoEffectInfo, mode: EffectBandMode.SharedTop },
            { effect: wahPedalEffectInfo, mode: EffectBandMode.SharedTop },
            { effect: whammyBarEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: simpleDipWhammyBarEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: trillEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: createOttaviaEffectInfo(true), mode: EffectBandMode.OwnedTop },
            { effect: leftHandTapEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: tapEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: wideBeatVibratoEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: slightBeatVibratoEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: wideNoteVibratoEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: createSlightNoteVibratoEffectInfo(false), mode: EffectBandMode.OwnedTop },
            {
                effect: fadeEffectInfo,
                mode: EffectBandMode.OwnedTop,
                shouldCreate: staff => !staff.showTablature
            },
            {
                effect: letRingEffectInfo,
                mode: EffectBandMode.OwnedTop,
                shouldCreate: staff => !staff.showTablature
            },
            {
                effect: pickStrokeEffectInfo,
                mode: EffectBandMode.OwnedTop,
                shouldCreate: staff => !staff.showTablature
            },
            {
                effect: pickSlideEffectInfo,
                mode: EffectBandMode.OwnedTop,
                shouldCreate: staff => !staff.showTablature
            },

            { effect: createGolpeEffectInfo(GolpeType.Finger), mode: EffectBandMode.OwnedTop },
            // last = closest to the staff: H/P directly above the staff, sl. stacked above
            { effect: slideLabelEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: hammerPullLabelEffectInfo, mode: EffectBandMode.OwnedTop },

            { effect: createGolpeEffectInfo(GolpeType.Thumb), mode: EffectBandMode.OwnedBottom },
            { effect: crescendoEffectInfo, mode: EffectBandMode.SharedBottom },
            { effect: dynamicsEffectInfo, mode: EffectBandMode.SharedBottom },
            { effect: sustainPedalEffectInfo, mode: EffectBandMode.SharedBottom },
            { effect: createOttaviaEffectInfo(false), mode: EffectBandMode.OwnedBottom }
        ]),

        //
        // Numbered
        new NumberedBarRendererFactory([
            { effect: additionalLyricsAboveEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: additionalLyricsBelowEffectInfo, mode: EffectBandMode.OwnedBottom },
            { effect: lyricsAboveEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: lyricsBelowEffectInfo, mode: EffectBandMode.OwnedBottom },
            { effect: numberedBarKeySignatureEffectInfo, mode: EffectBandMode.OwnedTop, order: 1000 },
            { effect: slideLabelEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: hammerPullLabelEffectInfo, mode: EffectBandMode.OwnedTop },
            // closest to the staff of all note-attached bands
            { effect: articulationEffectInfo, mode: EffectBandMode.OwnedTop, order: 3000 }
        ]),

        //
        // Tabs
        new TabBarRendererFactory([
            { effect: additionalLyricsAboveEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: additionalLyricsBelowEffectInfo, mode: EffectBandMode.OwnedBottom },
            { effect: lyricsAboveEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: lyricsBelowEffectInfo, mode: EffectBandMode.OwnedBottom },
            { effect: tabWhammyEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: trillEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: wideBeatVibratoEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: slightBeatVibratoEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: wideNoteVibratoEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: createSlightNoteVibratoEffectInfo(true), mode: EffectBandMode.OwnedTop },
            { effect: tapEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: fadeEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: createHarmonicsEffectInfo(HarmonicType.Natural), mode: EffectBandMode.OwnedTop },
            { effect: createHarmonicsEffectInfo(HarmonicType.Artificial), mode: EffectBandMode.OwnedTop },
            { effect: createHarmonicsEffectInfo(HarmonicType.Pinch), mode: EffectBandMode.OwnedTop },
            { effect: createHarmonicsEffectInfo(HarmonicType.Tap), mode: EffectBandMode.OwnedTop },
            { effect: createHarmonicsEffectInfo(HarmonicType.Semi), mode: EffectBandMode.OwnedTop },
            { effect: createHarmonicsEffectInfo(HarmonicType.Feedback), mode: EffectBandMode.OwnedTop },
            { effect: letRingEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: fingeringEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: palmMuteEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: pickStrokeEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: pickSlideEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: leftHandTapEffectInfo, mode: EffectBandMode.OwnedTop },
            {
                effect: createGolpeEffectInfo(GolpeType.Finger),
                mode: EffectBandMode.OwnedTop,
                shouldCreate: staff => !staff.showStandardNotation
            },
            // last = closest to the staff: articulations directly above the staff, H/P and sl. stacked above
            { effect: slideLabelEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: hammerPullLabelEffectInfo, mode: EffectBandMode.OwnedTop },
            { effect: articulationEffectInfo, mode: EffectBandMode.OwnedTop },

            {
                effect: createGolpeEffectInfo(GolpeType.Thumb),
                mode: EffectBandMode.OwnedBottom,
                shouldCreate: staff => !staff.showStandardNotation
            }
        ])
    ];

    private static _createDefaultStaveProfiles(): Map<StaveProfile, Set<string>> {
        const staveProfiles = new Map<StaveProfile, Set<string>>();
        const all = new Set<string>([
            SlashBarRenderer.StaffId,
            ScoreBarRenderer.StaffId,
            NumberedBarRenderer.StaffId,
            TabBarRenderer.StaffId
        ]);

        staveProfiles.set(StaveProfile.Default, all);
        staveProfiles.set(StaveProfile.ScoreTab, all);
        staveProfiles.set(StaveProfile.Score, new Set<string>([ScoreBarRenderer.StaffId]));
        staveProfiles.set(StaveProfile.Tab, new Set<string>([TabBarRenderer.StaffId]));
        staveProfiles.set(StaveProfile.TabMixed, new Set<string>([TabBarRenderer.StaffId]));

        return staveProfiles;
    }

    private static _createDefaultLayoutEngines(): Map<LayoutMode, LayoutEngineFactory> {
        const engines = new Map<LayoutMode, LayoutEngineFactory>();
        // default layout engines
        engines.set(
            LayoutMode.Page,
            new LayoutEngineFactory(true, true, r => {
                return new PageViewLayout(r);
            })
        );
        engines.set(
            LayoutMode.Horizontal,
            new LayoutEngineFactory(false, false, r => {
                return new HorizontalScreenLayout(r);
            })
        );
        engines.set(
            LayoutMode.Parchment,
            new LayoutEngineFactory(true, true, r => {
                return new ParchmentLayout(r);
            })
        );
        return engines;
    }

    /**
     * The setups of web modules which {@link initializeMain} runs in the browser, such as the registration of the
     * jQuery plugin. Modules add themselves when they are loaded.
     * @target web
     * @internal
     */
    public static readonly mainThreadInitializers: (() => void)[] = [];

    /**
     * @target web
     */
    public static initializeMain(
        createWebWorker: (settings: Settings, nameHint: string) => Worker,
        createAudioWorklet: (context: AudioContext, settings: Settings) => Promise<void>
    ) {
        if (Environment.isRunningInWorker || Environment.isRunningInAudioWorklet) {
            return;
        }

        // browser polyfills
        if (Environment.webPlatform === WebPlatform.Browser || Environment.webPlatform === WebPlatform.BrowserModule) {
            for (const initializer of Environment.mainThreadInitializers) {
                initializer();
            }
            Environment.highDpiFactor = window.devicePixelRatio;
        }

        const createWatched = (name: string) => (settings: Settings, onStartFailed: (error: Error) => void) =>
            WebWorkerFactories.watchStart(createWebWorker(settings, name), name, onStartFailed);
        WebWorkerFactories.createAlphaTabWebWorker = createWatched('alphaTab Renderer');
        WebWorkerFactories.createAlphaSynthWebWorker = createWatched('alphaSynth Worker');
        WebWorkerFactories.createAlphaSynthAudioWorklet = createAudioWorklet;
    }

    /**
     * @target web
     * @internal
     */
    public static get alphaTabWorker(): any {
        return Environment.globalThis.Worker;
    }

    /**
     * @target web
     * @internal
     */
    public static get alphaTabUrl(): any {
        return Environment.globalThis.URL;
    }

    /**
     * @target web
     */
    public static initializeWorker() {
        if (!Environment.isRunningInWorker) {
            throw new AlphaTabError(
                AlphaTabErrorType.General,
                'Not running in worker, cannot run worker initialization'
            );
        }
        AlphaTabWebWorker.init();
        SynthWorkerHost.install(Environment.globalThis, new VorbisDecoder());
    }

    /**
     * @target web
     */
    public static initializeAudioWorklet() {
        if (!Environment.isRunningInAudioWorklet) {
            throw new AlphaTabError(
                AlphaTabErrorType.General,
                'Not running in audio worklet, cannot run worklet initialization'
            );
        }
        SynthProcessor.register(WebSynthOutputFactory.ProcessorName);
    }

    /**
     * @target web
     */
    private static _detectWebPack(): boolean {
        try {
            // @ts-expect-error
            if (typeof __webpack_require__ === 'function') {
                // check if webpack plugin was used
                // @ts-expect-error
                if (typeof __ALPHATAB_WEBPACK__ !== 'boolean') {
                    Logger.warning(
                        'WebPack',
                        `Detected bundling with WebPack but @coderline/alphatab-webpack was not used! To ensure alphaTab works as expected use our bundler plugins. Learn more at https://www.alphatab.net/docs/getting-started/installation-webpack`
                    );
                }

                return true;
            }
        } catch {
            // ignore any errors
        }
        return false;
    }

    /**
     * @target web
     */
    private static _detectVite(): boolean {
        try {
            // @ts-expect-error
            if (typeof __BASE__ === 'string') {
                // check if vite plugin was used
                // @ts-expect-error
                if (typeof __ALPHATAB_VITE__ !== 'boolean') {
                    Logger.warning(
                        'Vite',
                        `Detected bundling with Vite but @coderline/alphatab-vite was not used! To ensure alphaTab works as expected use our bundler plugins. Learn more at https://www.alphatab.net/docs/getting-started/installation-vite`
                    );
                }

                return true;
            }
        } catch {
            // ignore any errors
        }
        return false;
    }

    /**
     * @target web
     */
    private static _detectTurbopack(): boolean {
        try {
            // Turbopack compiles this free variable to its module context's require function.
            // @ts-expect-error
            return typeof __turbopack_require__ === 'function';
        } catch {
            // ignore any errors
        }
        return false;
    }

    /**
     * @target web
     */
    private static _detectWebPlatform(): WebPlatform {
        // There might be polyfills or platforms like Electron which have a global process object defined even in the browser.
        // We need to differenciate between those platforms and a real nodejs

        // the webPlatform is currently only relevant on the main process side and not within workers/worklets
        // so it is OK if we wrongly detect node.js inside them.
        const isBrowserLike =
            // browser UI thread
            typeof Environment.globalThis.Window !== 'undefined' &&
            Environment.globalThis instanceof Environment.globalThis.Window;

        if (!isBrowserLike) {
            try {
                // Credit of the node.js detection goes to
                // https://github.com/iliakan/detect-node
                // MIT License
                // Copyright (c) 2017 Ilya Kantor
                // tslint:disable-next-line: strict-type-predicates
                if (
                    Object.prototype.toString.call(typeof process !== 'undefined' ? process : 0) === '[object process]'
                ) {
                    return WebPlatform.NodeJs;
                }
            } catch {
                // no node.js
            }
        }

        try {
            const url: any = import.meta.url;
            if (url && typeof url === 'string' && !url.startsWith('file://')) {
                return WebPlatform.BrowserModule;
            }
        } catch {
            // no browser module
        }

        return WebPlatform.Browser;
    }

    /**
     * Prints the environment information for easier troubleshooting.
     * @param force Whether to force printing.
     */
    public static printEnvironmentInfo(force: boolean = true) {
        const printer: (message: string) => void = force
            ? message => {
                  Logger.log.debug('VersionInfo', message);
              }
            : message => {
                  Logger.debug('VersionInfo', message);
              };
        VersionInfo.print(printer);
        printer(`High DPI: ${Environment.highDpiFactor}`);
        Environment._printPlatformInfo(printer);
    }

    /**
     * @target web
     * @partial
     */
    private static _printPlatformInfo(print: (message: string) => void) {
        print(`Platform: ${WebPlatform[Environment.webPlatform]}`);
        print(`WebPack: ${Environment.isWebPackBundled}`);
        print(`Vite: ${Environment.isViteBundled}`);
        print(`Turbopack: ${Environment.isTurbopackBundled}`);
        if (Environment.webPlatform !== WebPlatform.NodeJs) {
            print(`Browser: ${navigator.userAgent}`);
            print(`Window Size: ${window.outerWidth}x${window.outerHeight}`);
            print(`Screen Size: ${window.screen.width}x${window.screen.height}`);
        }
    }

    /**
     * Prepares the given object to be sent to workers. Web Frameworks like Vue might
     * create proxy objects for all objects used. This code handles the necessary unwrapping.
     * @internal
     * @target web
     * @partial
     */
    public static prepareForPostMessage<T>(object: T): T {
        if (!object) {
            return object;
        }

        // Vue toRaw:
        // https://github.com/vuejs/core/blob/e7381761cc7971c0d40ae0a0a72687a500fd8db3/packages/reactivity/src/reactive.ts#L378-L381

        if (typeof object === 'object') {
            const unwrapped = (object as any).__v_raw;
            if (unwrapped) {
                return Environment.prepareForPostMessage(unwrapped);
            }
        }

        // Solidjs unwrap: the symbol required to access the raw object is unfortunately hidden and we cannot unwrap it without importing
        // import { unwrap } from "solid-js/store"
        // alternative for users is to replace this method during runtime.

        return object;
    }

    /**
     * @internal
     * @target web
     * @partial
     */
    public static quoteJsonString(text: string) {
        return JSON.stringify(text);
    }

    /**
     * @internal
     * @target web
     * @partial
     */
    public static sortDescending(array: number[]) {
        // java is a joke:
        // no primitive sorting of arrays with custom comparer in 2025
        // so we need to declare this specific helper function and implement it in Kotlin ourselves.
        array.sort((a, b) => b - a);
    }
}
