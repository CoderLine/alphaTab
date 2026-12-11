/** @target web */
import { Logger } from '@coderline/alphatab/Logger';
import { type Font, FontParser } from '@coderline/alphatab/model/Font';
import { FontCalibration } from '@coderline/alphatab/platform/javascript/FontCalibration';

/**
 * One font file for the rendering worker. The worker registers it under the page's CSS family with the
 * descriptors of the page's own face, so it matches fonts exactly like the page does.
 * @target web
 * @internal
 */
export interface WorkerFontFace {
    family: string;
    source: ArrayBuffer;
    descriptors: Record<string, string>;
}

/**
 * The {@link FontCalibration.probeText} width the main thread measured for a {@link FontCalibration.key}.
 * @target web
 * @internal
 */
export interface WorkerFontCalibration {
    key: string;
    width: number;
}

/**
 * The font data sent to a rendering worker along with a score.
 * @target web
 * @internal
 */
export interface WorkerFontData {
    faces: WorkerFontFace[];
    calibrations: WorkerFontCalibration[];
}

/**
 * A face to send. Its sources are tried in order: font data or URLs to fetch. Registered faces may also hold a
 * relative URL or a CSS `src` value, resolved when collecting.
 * @target web
 * @internal
 */
interface PlannedFontFace {
    family: string;
    descriptors: Record<string, string>;
    sources: (string | ArrayBuffer)[];
}

/**
 * @target web
 * @internal
 */
interface FontFaceRule {
    family: string;
    key: string;
    urls: string[];
}

/**
 * Collects the font files of the page's text fonts so a rendering worker can measure text with them.
 *
 * The browser decides which faces are sent: the faces of the text fonts it has loaded. The CSS rules only provide
 * the URLs of each face. Faces created in JavaScript have no readable source and need {@link registerFontFace}.
 * Collecting never fails: a family without data is measured from tables in the worker.
 * @target web
 * @internal
 */
export class WebFontCollector {
    /**
     * How long rendering waits for the collection. Data arriving later is sent with the next score.
     */
    public static readonly budgetMillis: number = 3000;
    public static readonly fetchTimeoutMillis: number = 10000;
    public static readonly maxBytes: number = 8 * 1024 * 1024;

    private static readonly _descriptorNames: string[] = [
        'style',
        'weight',
        'stretch',
        'unicodeRange',
        'featureSettings',
        'variationSettings',
        'sizeAdjust',
        'ascentOverride',
        'descentOverride',
        'lineGapOverride'
    ];

    /**
     * The faces registered via {@link registerFontFace}, by normalized family. Page-wide like `document.fonts`.
     */
    private static readonly _registeredFaces: Map<string, PlannedFontFace[]> = new Map<string, PlannedFontFace[]>();

    /**
     * Registers a font file for a family. A family with registered faces is not detected from the page.
     */
    public static registerFontFace(
        family: string,
        source: string | ArrayBuffer | ArrayBufferView,
        descriptors?: FontFaceDescriptors
    ): void {
        const normalized = WebFontCollector.normalizeFamily(family);
        let faces = WebFontCollector._registeredFaces.get(normalized);
        if (!faces) {
            faces = [];
            WebFontCollector._registeredFaces.set(normalized, faces);
        }
        let data: string | ArrayBuffer;
        if (typeof source === 'string') {
            data = source;
        } else if (ArrayBuffer.isView(source)) {
            data = new Uint8Array(source.buffer, source.byteOffset, source.byteLength).slice().buffer;
        } else {
            data = source.slice(0);
        }
        faces.push({ family, descriptors: { ...descriptors } as Record<string, string>, sources: [data] });
    }

    /**
     * Normalizes a CSS family name for comparison: without quotes, in lower case.
     */
    public static normalizeFamily(name: string): string {
        return name
            .trim()
            .replace(/^(["'])(.*)\1$/, '$2')
            .toLowerCase();
    }

    /**
     * The `url()` values of a CSS `src` value in order, made absolute against `baseUrl`. A value without `url()`
     * is taken as one URL.
     */
    public static extractUrls(src: string, baseUrl: string): string[] {
        const urls: string[] = [];
        const matches = Array.from(src.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]*))\s*\)/gi));
        const values = matches.length > 0 ? matches.map(m => m[1] ?? m[2] ?? m[3]) : [src.trim()];
        for (const value of values) {
            try {
                const url = new URL(value, baseUrl).href;
                if (value.length > 0 && urls.indexOf(url) === -1) {
                    urls.push(url);
                }
            } catch {
                // an invalid URL is no source
            }
        }
        return urls;
    }

    private readonly _document: Document;
    private readonly _fetch: (url: string, init?: RequestInit) => Promise<Response>;
    /**
     * The document's `FontFace` constructor. Without it no font data can be validated nor used by the worker.
     */
    private readonly _fontFace: typeof FontFace | null;
    private _rules: Promise<FontFaceRule[]> | null = null;
    private readonly _faces: WorkerFontFace[] = [];
    private _bytes: number = 0;
    private readonly _calibrations: WorkerFontCalibration[] = [];
    private readonly _calibratedKeys: Set<string> = new Set<string>();

    public constructor(document: Document) {
        this._document = document;
        const view = document.defaultView as (Window & typeof globalThis) | null;
        this._fetch = (view?.fetch ?? globalThis.fetch).bind(view ?? globalThis);
        this._fontFace = view?.FontFace ?? (typeof FontFace !== 'undefined' ? FontFace : null);
    }

    /**
     * Collects the faces of the given families; generic families are skipped. Resolves when done, never rejects.
     * Of a family that is not registered, the faces the page has loaded are sent: the browser chose them for the
     * text fonts and the scripts the page displays. A family without loaded faces is a system font and skipped.
     * Must run once the text fonts are loaded.
     */
    public async collect(families: string[]): Promise<void> {
        if (!this._fontFace) {
            return;
        }
        const pageFaces: FontFace[] = [];
        this._document.fonts?.forEach(f => {
            if (f.status === 'loaded') {
                pageFaces.push(f);
            }
        });
        const seen = new Set<string>();
        const tasks: Promise<WorkerFontFace[]>[] = [];
        for (const family of families) {
            const normalized = WebFontCollector.normalizeFamily(family);
            if (normalized.length > 0 && !seen.has(normalized) && !FontParser.isGenericFamily(normalized)) {
                seen.add(normalized);
                tasks.push(
                    this._collectFamily(family, normalized, pageFaces).catch(e => {
                        Logger.warning('Font', `Could not collect the font files of '${family}'`, e);
                        return [];
                    })
                );
            }
        }
        for (const faces of await Promise.all(tasks)) {
            for (const face of faces) {
                if (this._bytes + face.source.byteLength > WebFontCollector.maxBytes) {
                    Logger.warning(
                        'Font',
                        `The font files exceed ${WebFontCollector.maxBytes / 1024 / 1024} MB, the remaining faces are not used for measuring text in the rendering worker`
                    );
                    return;
                }
                this._bytes += face.source.byteLength;
                this._faces.push(face);
            }
        }
    }

    /**
     * Measures the calibration widths of the given fonts. Must run once they are loaded.
     */
    public calibrate(fonts: Font[]): void {
        const context = FontCalibration.createContext();
        if (!context) {
            return;
        }
        for (const font of fonts) {
            const key = FontCalibration.keyOf(font);
            if (!this._calibratedKeys.has(key)) {
                this._calibratedKeys.add(key);
                const width = FontCalibration.measureProbe(context, font.families, font.style, font.weight);
                this._calibrations.push({ key, width });
            }
        }
    }

    /**
     * The collected data which is not in `sent` yet. Adds it to `sent`.
     * @returns The data, or `null` if everything was sent already.
     */
    public takeUnsent(sent: Set<object>): WorkerFontData | null {
        const faces = this._faces.filter(f => !sent.has(f));
        const calibrations = this._calibrations.filter(c => !sent.has(c));
        if (faces.length === 0 && calibrations.length === 0) {
            return null;
        }
        for (const item of [...faces, ...calibrations]) {
            sent.add(item);
        }
        return { faces, calibrations };
    }

    private async _collectFamily(family: string, normalized: string, pageFaces: FontFace[]): Promise<WorkerFontFace[]> {
        const registered = WebFontCollector._registeredFaces.get(normalized);
        let planned: PlannedFontFace[];
        if (registered) {
            planned = registered.map(r => {
                const sources: (string | ArrayBuffer)[] = [];
                for (const source of r.sources) {
                    if (typeof source === 'string') {
                        sources.push(...WebFontCollector.extractUrls(source, this._document.baseURI));
                    } else {
                        sources.push(source);
                    }
                }
                return { family: r.family, descriptors: r.descriptors, sources };
            });
        } else {
            const faces = pageFaces.filter(f => WebFontCollector.normalizeFamily(f.family) === normalized);
            const rules = faces.length > 0 ? await this._fontFaceRules() : [];
            planned = faces.map((face): PlannedFontFace => {
                const key = WebFontCollector._selectorKey(face);
                const rule = rules.find(r => r.family === normalized && r.key === key);
                if (!rule) {
                    Logger.debug('Font', `No @font-face rule found for a face of '${family}' (${key})`);
                }
                return { family, descriptors: WebFontCollector._descriptorsOf(face), sources: rule?.urls ?? [] };
            });
        }
        const loaded: WorkerFontFace[] = [];
        for (const face of await Promise.all(planned.map(p => this._loadFace(p)))) {
            if (face) {
                loaded.push(face);
            }
        }
        if (loaded.length < planned.length) {
            Logger.warning(
                'Font',
                `Could not read all font files of '${family}' for the rendering worker, text in this font might be measured less precisely. Use Environment.registerFontFace to provide them.`
            );
        }
        return loaded;
    }

    private static _selectorKey(face: FontFace): string {
        return `${face.style}|${face.weight}|${face.stretch}|${face.unicodeRange}`;
    }

    private static _descriptorsOf(face: FontFace): Record<string, string> {
        const descriptors: Record<string, string> = {};
        for (const name of WebFontCollector._descriptorNames) {
            const value = (face as unknown as Record<string, unknown>)[name];
            if (typeof value === 'string' && value.length > 0) {
                descriptors[name] = value;
            }
        }
        return descriptors;
    }

    private async _loadFace(face: PlannedFontFace): Promise<WorkerFontFace | null> {
        for (const source of face.sources) {
            const data = typeof source === 'string' ? await this._fetchData(source, r => r.arrayBuffer()) : source;
            try {
                if (data) {
                    // validates the data, the face is not added anywhere
                    await new this._fontFace!(face.family, data, face.descriptors as FontFaceDescriptors).load();
                    return { family: face.family, source: data, descriptors: face.descriptors };
                }
            } catch (e) {
                Logger.debug('Font', `A font file of '${face.family}' could not be loaded`, e);
            }
        }
        return null;
    }

    private async _fetchData<T>(url: string, read: (response: Response) => Promise<T>): Promise<T | null> {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), WebFontCollector.fetchTimeoutMillis);
        try {
            const response = await this._fetch(url, { signal: controller.signal });
            if (!response.ok) {
                Logger.debug('Font', `Could not fetch ${url}: ${response.status}`);
                return null;
            }
            return await read(response);
        } catch (e) {
            Logger.debug('Font', `Could not fetch ${url}`, e);
            return null;
        } finally {
            clearTimeout(timeout);
        }
    }

    /**
     * The `@font-face` rules of the document's stylesheets. A cross-origin sheet whose rules cannot be read is
     * fetched and parsed again.
     */
    private _fontFaceRules(): Promise<FontFaceRule[]> {
        if (this._rules) {
            return this._rules;
        }
        const doc = this._document as Document & { adoptedStyleSheets?: CSSStyleSheet[] };
        const view = doc.defaultView as (Window & typeof globalThis) | null;
        const rules: FontFaceRule[] = [];
        const fetches: Promise<void>[] = [];
        // the rule types of the document's own window, the global ones fail for sheets of another window
        const fontFaceRule = view?.CSSFontFaceRule ?? CSSFontFaceRule;
        const importRule = view?.CSSImportRule ?? CSSImportRule;
        const walkRules = (list: CSSRuleList, baseUrl: string) => {
            for (const rule of Array.from(list)) {
                if (rule instanceof fontFaceRule) {
                    const style = rule.style;
                    rules.push({
                        family: WebFontCollector.normalizeFamily(style.getPropertyValue('font-family')),
                        key: this._ruleKey(style),
                        urls: WebFontCollector.extractUrls(style.getPropertyValue('src'), baseUrl)
                    });
                } else if (rule instanceof importRule) {
                    walkSheet(rule.styleSheet);
                } else if ((rule as CSSGroupingRule).cssRules) {
                    walkRules((rule as CSSGroupingRule).cssRules, baseUrl);
                }
            }
        };
        const walkSheet = (sheet: CSSStyleSheet | null) => {
            let list: CSSRuleList | null = null;
            try {
                list = sheet?.cssRules ?? null;
            } catch {
                // a cross-origin sheet without CORS access
            }
            const href = sheet?.href;
            if (list) {
                walkRules(list, href ?? doc.baseURI);
            } else if (href) {
                fetches.push(
                    this._fetchData(href, response => response.text()).then(text => {
                        // replaceSync drops @import rules, so this walk starts no further fetches
                        const fetched = new (view?.CSSStyleSheet ?? CSSStyleSheet)();
                        fetched.replaceSync(text ?? '');
                        walkRules(fetched.cssRules, href);
                    })
                );
            }
        };
        for (const sheet of [...Array.from(doc.styleSheets ?? []), ...(doc.adoptedStyleSheets ?? [])]) {
            walkSheet(sheet);
        }
        this._rules = Promise.allSettled(fetches).then(() => rules);
        return this._rules;
    }

    /**
     * The {@link _selectorKey} of the `FontFace` a `@font-face` rule creates: a throwaway face serializes the
     * rule's descriptors exactly like the browser serializes the faces of `document.fonts`.
     */
    private _ruleKey(style: { getPropertyValue(name: string): string }): string {
        const value = (name: string) => style.getPropertyValue(name) || undefined;
        return WebFontCollector._selectorKey(
            new this._fontFace!('m', 'local(m)', {
                style: value('font-style'),
                weight: value('font-weight'),
                stretch: value('font-stretch'),
                unicodeRange: value('unicode-range')
            })
        );
    }
}
