/** @target web */
import { Logger } from '@coderline/alphatab/Logger';
import type { Font } from '@coderline/alphatab/model/Font';
import { FontCalibration } from '@coderline/alphatab/platform/javascript/FontCalibration';

/**
 * One font file for the rendering worker. The worker registers it under the page's CSS family with the
 * descriptors of the page's own face, so it matches fonts exactly like the page does.
 * @target web
 * @internal
 */
export interface WorkerFontFace {
    family: string;
    /**
     * The font file, or a CSS `src` value with `local()` sources only.
     */
    source: string | ArrayBuffer;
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
 * One comma separated entry of a `@font-face` `src` descriptor.
 * @target web
 * @internal
 */
export interface FontSrcEntry {
    /**
     * The unresolved URL of a `url()` entry.
     */
    url: string | null;
    /**
     * The font name of a `local()` entry.
     */
    local: string | null;
    /**
     * The lower case `format()` values, empty if none was given.
     */
    formats: string[];
    /**
     * The lower case `tech()` values.
     */
    techs: string[];
}

/**
 * The descriptors of a `FontFace` which select it for a text font.
 * @target web
 * @internal
 */
export interface FontFaceVariant {
    family: string;
    style: string;
    weight: string;
    stretch: string;
}

/**
 * The sources of a face in order of preference.
 * @target web
 * @internal
 */
export interface FontSourceChoice {
    /**
     * The absolute URLs of the usable `url()` entries.
     */
    urls: string[];
    /**
     * A `src` value with all `local()` entries, `null` if there are none.
     */
    local: string | null;
}

/**
 * @target web
 * @internal
 */
interface RegisteredFontFace {
    family: string;
    source: string | ArrayBuffer;
    descriptors: Record<string, string>;
}

/**
 * @target web
 * @internal
 */
interface PlannedFontFace {
    family: string;
    descriptors: Record<string, string>;
    data: ArrayBuffer | null;
    sources: FontSourceChoice;
}

/**
 * A `@font-face` rule, with its descriptors normalized for matching.
 * @target web
 * @internal
 */
interface FontFaceRuleInfo {
    key: string;
    src: string;
    baseUrl: string;
}

/**
 * Collects the font files of the page's text fonts so a rendering worker can measure text with them.
 *
 * The page's `FontFace` objects tell which faces exist and with which descriptors; the CSS rules only provide the
 * URL of each face. Faces created in JavaScript have no readable source and need {@link registerFontFace}.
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
    public static readonly maxBytesPerFamily: number = 4 * 1024 * 1024;
    public static readonly maxImportDepth: number = 4;

    /**
     * The code points every collected face must be able to cover: Basic Latin to Latin Extended-B.
     */
    private static readonly _collectedRangeStart: number = 0x20;
    private static readonly _collectedRangeEnd: number = 0x24f;

    private static readonly _genericFamilies: Set<string> = new Set<string>([
        'serif',
        'sans-serif',
        'monospace',
        'cursive',
        'fantasy',
        'system-ui',
        'ui-serif',
        'ui-sans-serif',
        'ui-monospace',
        'ui-rounded',
        'math',
        'emoji',
        'fangsong'
    ]);

    private static readonly _supportedFormats: Set<string> = new Set<string>([
        'woff2',
        'woff',
        'truetype',
        'opentype',
        'collection',
        'woff2-variations',
        'woff-variations',
        'truetype-variations',
        'opentype-variations'
    ]);

    private static readonly _fallbackSupportedTechs: Set<string> = new Set<string>([
        'variations',
        'features-opentype',
        'color-colrv0',
        'color-colrv1',
        'palettes'
    ]);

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

    private static readonly _stretchKeywords: Map<string, string> = new Map<string, string>([
        ['ultra-condensed', '50%'],
        ['extra-condensed', '62.5%'],
        ['condensed', '75%'],
        ['semi-condensed', '87.5%'],
        ['normal', '100%'],
        ['semi-expanded', '112.5%'],
        ['expanded', '125%'],
        ['extra-expanded', '150%'],
        ['ultra-expanded', '200%']
    ]);

    /**
     * The faces registered via {@link registerFontFace}, by normalized family. Page-wide like `document.fonts`.
     */
    private static readonly _registeredFaces: Map<string, RegisteredFontFace[]> = new Map<
        string,
        RegisteredFontFace[]
    >();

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
        } else if (source instanceof ArrayBuffer) {
            data = source.slice(0);
        } else {
            data = new Uint8Array(source.buffer, source.byteOffset, source.byteLength).slice().buffer;
        }
        const copied: Record<string, string> = {};
        if (descriptors) {
            for (const [k, v] of Object.entries(descriptors)) {
                if (typeof v === 'string') {
                    copied[k] = v;
                }
            }
        }
        faces.push({ family, source: data, descriptors: copied });
    }

    public static hasRegisteredFaces(family: string): boolean {
        return WebFontCollector._registeredFaces.has(WebFontCollector.normalizeFamily(family));
    }

    /**
     * Normalizes a CSS family name for comparison: without quotes and CSS escapes, in lower case.
     */
    public static normalizeFamily(name: string): string {
        let value = name.trim();
        if (value.length >= 2) {
            const first = value.charAt(0);
            if ((first === '"' || first === "'") && value.charAt(value.length - 1) === first) {
                value = value.substring(1, value.length - 1);
            }
        }
        return WebFontCollector.unescapeCss(value).replace(/\s+/g, ' ').trim().toLowerCase();
    }

    /**
     * Resolves CSS escapes: a backslash with up to 6 hex digits and one optional whitespace, or with any other
     * character.
     */
    public static unescapeCss(value: string): string {
        if (value.indexOf('\\') === -1) {
            return value;
        }
        return value.replace(/\\([0-9a-fA-F]{1,6})[ \t\n\r\f]?|\\([\s\S])/g, (_m, hex: string, char: string) => {
            if (hex) {
                const codePoint = Number.parseInt(hex, 16);
                return codePoint === 0 || codePoint > 0x10ffff ? '�' : String.fromCodePoint(codePoint);
            }
            return char;
        });
    }

    public static isGenericFamily(family: string): boolean {
        return WebFontCollector._genericFamilies.has(WebFontCollector.normalizeFamily(family));
    }

    /**
     * The family as it can be written in a CSS `font` value: generic families as keyword, all others quoted.
     */
    public static quoteFamily(family: string): string {
        if (WebFontCollector.isGenericFamily(family)) {
            return family;
        }
        return WebFontCollector._quoteString(family);
    }

    private static _quoteString(value: string): string {
        return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
    }

    /**
     * Parses a `@font-face` `src` descriptor. Entries without `url()` or `local()` are left out.
     */
    public static parseSrc(src: string): FontSrcEntry[] {
        const entries: FontSrcEntry[] = [];
        for (const part of WebFontCollector._splitTopLevel(src)) {
            const entry: FontSrcEntry = { url: null, local: null, formats: [], techs: [] };
            for (const fn of WebFontCollector._parseFunctions(part)) {
                switch (fn.name) {
                    case 'url':
                        entry.url = WebFontCollector._unquote(fn.args);
                        break;
                    case 'local':
                        entry.local = WebFontCollector._unquote(fn.args);
                        break;
                    case 'format':
                        for (const f of WebFontCollector._splitTopLevel(fn.args)) {
                            entry.formats.push(WebFontCollector._unquote(f).toLowerCase());
                        }
                        break;
                    case 'tech':
                        for (const t of WebFontCollector._splitTopLevel(fn.args)) {
                            entry.techs.push(WebFontCollector._unquote(t).toLowerCase());
                        }
                        break;
                }
            }
            if (entry.url !== null || entry.local !== null) {
                entries.push(entry);
            }
        }
        return entries;
    }

    /**
     * Splits at commas outside of quotes and parentheses.
     */
    private static _splitTopLevel(value: string): string[] {
        const parts: string[] = [];
        let depth = 0;
        let quote = '';
        let start = 0;
        for (let i = 0; i < value.length; i++) {
            const c = value.charAt(i);
            if (quote) {
                if (c === '\\') {
                    i++;
                } else if (c === quote) {
                    quote = '';
                }
            } else if (c === '"' || c === "'") {
                quote = c;
            } else if (c === '\\') {
                i++;
            } else if (c === '(') {
                depth++;
            } else if (c === ')') {
                depth = Math.max(0, depth - 1);
            } else if (c === ',' && depth === 0) {
                parts.push(value.substring(start, i).trim());
                start = i + 1;
            }
        }
        const last = value.substring(start).trim();
        if (last.length > 0) {
            parts.push(last);
        }
        return parts.filter(p => p.length > 0);
    }

    private static _parseFunctions(value: string): { name: string; args: string }[] {
        const functions: { name: string; args: string }[] = [];
        let i = 0;
        while (i < value.length) {
            const open = value.indexOf('(', i);
            if (open === -1) {
                break;
            }
            const name = value.substring(i, open).trim().toLowerCase();
            let depth = 1;
            let quote = '';
            let j = open + 1;
            for (; j < value.length && depth > 0; j++) {
                const c = value.charAt(j);
                if (quote) {
                    if (c === '\\') {
                        j++;
                    } else if (c === quote) {
                        quote = '';
                    }
                } else if (c === '"' || c === "'") {
                    quote = c;
                } else if (c === '\\') {
                    j++;
                } else if (c === '(') {
                    depth++;
                } else if (c === ')') {
                    depth--;
                }
            }
            const close = depth === 0 ? j - 1 : value.length;
            functions.push({ name, args: value.substring(open + 1, close) });
            i = close + 1;
        }
        return functions;
    }

    private static _unquote(value: string): string {
        let v = value.trim();
        if (v.length >= 2) {
            const first = v.charAt(0);
            if ((first === '"' || first === "'") && v.charAt(v.length - 1) === first) {
                v = v.substring(1, v.length - 1);
            }
        }
        return WebFontCollector.unescapeCss(v);
    }

    /**
     * Whether the browser can use a source with the given `format()` and `tech()` values. Embedded OpenType and
     * SVG fonts are never used, also when the format is only known from the URL.
     */
    public static isSourceSupported(
        entry: FontSrcEntry,
        isTechSupported: (tech: string) => boolean = WebFontCollector._isTechSupported
    ): boolean {
        if (entry.url === null) {
            return false;
        }
        const formats = entry.formats.length > 0 ? entry.formats : WebFontCollector._formatsFromUrl(entry.url);
        if (formats.length > 0 && !formats.some(f => WebFontCollector._supportedFormats.has(f))) {
            return false;
        }
        for (const tech of entry.techs) {
            if (!isTechSupported(tech)) {
                return false;
            }
        }
        return true;
    }

    private static _formatsFromUrl(url: string): string[] {
        if (url.startsWith('data:')) {
            const mime = url.substring(5, url.indexOf(',') === -1 ? url.length : url.indexOf(',')).toLowerCase();
            if (mime.startsWith('image/svg+xml')) {
                return ['svg'];
            }
            if (mime.startsWith('application/vnd.ms-fontobject')) {
                return ['embedded-opentype'];
            }
            return [];
        }
        let path = url;
        const end = path.search(/[?#]/);
        if (end !== -1) {
            path = path.substring(0, end);
        }
        path = path.toLowerCase();
        if (path.endsWith('.eot')) {
            return ['embedded-opentype'];
        }
        if (path.endsWith('.svg') || path.endsWith('.svgz')) {
            return ['svg'];
        }
        return [];
    }

    private static _isTechSupported(tech: string): boolean {
        if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
            try {
                // browsers which do not know tech() drop the whole src entry, like this check reports
                return CSS.supports(`font-tech(${tech})`);
            } catch {
                // fall through to the known list
            }
        }
        return WebFontCollector._fallbackSupportedTechs.has(tech);
    }

    /**
     * Picks the sources of a face from its parsed `src` entries.
     * @param baseUrl The URL relative `url()` entries resolve against: the stylesheet's URL.
     */
    public static chooseSources(
        entries: FontSrcEntry[],
        baseUrl: string,
        isTechSupported: (tech: string) => boolean = WebFontCollector._isTechSupported
    ): FontSourceChoice {
        const urls: string[] = [];
        const locals: string[] = [];
        for (const entry of entries) {
            if (entry.local !== null) {
                locals.push(`local(${WebFontCollector._quoteString(entry.local)})`);
            } else if (WebFontCollector.isSourceSupported(entry, isTechSupported)) {
                const resolved = WebFontCollector.resolveUrl(entry.url!, baseUrl);
                if (resolved !== null && urls.indexOf(resolved) === -1) {
                    urls.push(resolved);
                }
            }
        }
        return { urls, local: locals.length > 0 ? locals.join(', ') : null };
    }

    /**
     * @returns The absolute URL, or `null` if the URL is invalid.
     */
    public static resolveUrl(url: string, baseUrl: string): string | null {
        if (url.startsWith('data:') || url.startsWith('blob:')) {
            return url;
        }
        try {
            return new URL(url, baseUrl).href;
        } catch {
            return null;
        }
    }

    /**
     * Prepares a fetched stylesheet for `CSSStyleSheet.replaceSync`, which ignores `@import` rules.
     * @param cssText The stylesheet text.
     * @param baseUrl The URL the text was fetched from.
     * @returns The absolute URLs of the imported sheets, and the text without `@import` rules where every `url()`
     * is absolute.
     */
    public static prepareFetchedSheet(cssText: string, baseUrl: string): { imports: string[]; css: string } {
        const text = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
        const imports: string[] = [];
        const importPattern =
            /@import\s+(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s"']*))\s*\)|"([^"]*)"|'([^']*)')[^;]*;?/gi;
        const withoutImports = text.replace(
            importPattern,
            (_m, u1: string, u2: string, u3: string, s1: string, s2: string) => {
                const url = WebFontCollector.unescapeCss(u1 ?? u2 ?? u3 ?? s1 ?? s2 ?? '');
                const resolved = url.length > 0 ? WebFontCollector.resolveUrl(url, baseUrl) : null;
                if (resolved !== null && imports.indexOf(resolved) === -1) {
                    imports.push(resolved);
                }
                return '';
            }
        );
        const css = withoutImports.replace(
            /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s"']*))\s*\)/gi,
            (m, q1: string, q2: string, raw: string) => {
                const url = WebFontCollector.unescapeCss(q1 ?? q2 ?? raw ?? '');
                if (url.length === 0 || url.startsWith('data:')) {
                    return m;
                }
                const resolved = WebFontCollector.resolveUrl(url, baseUrl);
                return resolved === null ? m : `url(${WebFontCollector._quoteString(resolved)})`;
            }
        );
        return { imports, css };
    }

    /**
     * @returns The bytes of a `data:` URL, or `null` if it is none or malformed.
     */
    public static decodeDataUrl(url: string): Uint8Array | null {
        if (!url.startsWith('data:')) {
            return null;
        }
        const comma = url.indexOf(',');
        if (comma === -1) {
            return null;
        }
        const meta = url.substring(5, comma).toLowerCase();
        const payload = url.substring(comma + 1);
        try {
            if (meta.endsWith(';base64')) {
                const binary = atob(WebFontCollector._percentDecodeLatin1(payload).replace(/\s+/g, ''));
                const bytes = new Uint8Array(binary.length);
                for (let i = 0; i < binary.length; i++) {
                    bytes[i] = binary.charCodeAt(i);
                }
                return bytes;
            }
            const bytes: number[] = [];
            const encoder = new TextEncoder();
            for (let i = 0; i < payload.length; i++) {
                const c = payload.charCodeAt(i);
                const hex = payload.substring(i + 1, i + 3);
                if (c === 0x25 && /^[0-9a-fA-F]{2}$/.test(hex)) {
                    bytes.push(Number.parseInt(hex, 16));
                    i += 2;
                } else if (c < 0x80) {
                    bytes.push(c);
                } else {
                    for (const b of encoder.encode(payload.charAt(i))) {
                        bytes.push(b);
                    }
                }
            }
            return new Uint8Array(bytes);
        } catch {
            return null;
        }
    }

    private static _percentDecodeLatin1(value: string): string {
        if (value.indexOf('%') === -1) {
            return value;
        }
        return value.replace(/%([0-9a-fA-F]{2})/g, (_m, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
    }

    /**
     * Parses a `unicode-range` value into sorted `[start, end]` code point ranges. An empty value is the whole range.
     */
    public static parseUnicodeRange(value: string): number[][] {
        const ranges: number[][] = [];
        const trimmed = value.trim();
        if (trimmed.length === 0) {
            ranges.push([0, 0x10ffff]);
            return ranges;
        }
        for (const part of trimmed.split(',')) {
            const token = part.trim().toLowerCase();
            if (!token.startsWith('u+')) {
                continue;
            }
            const body = token.substring(2);
            const dash = body.indexOf('-');
            let start: number;
            let end: number;
            if (dash !== -1) {
                start = Number.parseInt(body.substring(0, dash), 16);
                end = Number.parseInt(body.substring(dash + 1), 16);
            } else if (body.indexOf('?') !== -1) {
                start = Number.parseInt(body.replace(/\?/g, '0'), 16);
                end = Number.parseInt(body.replace(/\?/g, 'f'), 16);
            } else {
                start = Number.parseInt(body, 16);
                end = start;
            }
            if (Number.isNaN(start) || Number.isNaN(end) || end < start) {
                continue;
            }
            ranges.push([start, Math.min(end, 0x10ffff)]);
        }
        ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        return ranges;
    }

    /**
     * Whether a face is sent to the worker: faces covering Latin text and faces the page already loaded.
     * Other subsets of a font split by `unicode-range` are left out to bound the download.
     */
    public static shouldCollect(unicodeRange: string, status: string): boolean {
        if (status === 'loaded') {
            return true;
        }
        for (const [start, end] of WebFontCollector.parseUnicodeRange(unicodeRange)) {
            if (start <= WebFontCollector._collectedRangeEnd && end >= WebFontCollector._collectedRangeStart) {
                return true;
            }
        }
        return false;
    }

    /**
     * A key identifying a face within its family, equal for a `@font-face` rule and the `FontFace` it creates.
     */
    public static faceKey(style: string, weight: string, stretch: string, unicodeRange: string): string {
        const ranges = WebFontCollector.parseUnicodeRange(unicodeRange)
            .map(r => `${r[0].toString(16)}-${r[1].toString(16)}`)
            .join(',');
        return `${WebFontCollector.variantKey(style, weight, stretch)}|${ranges}`;
    }

    /**
     * A key identifying the style, weight and stretch of a face within its family, shared by all its subsets.
     */
    public static variantKey(style: string, weight: string, stretch: string): string {
        return [
            WebFontCollector._normalizeStyle(style),
            WebFontCollector._normalizeRange(weight, WebFontCollector._normalizeWeight),
            WebFontCollector._normalizeRange(stretch, WebFontCollector._normalizeStretch)
        ].join('|');
    }

    /**
     * The {@link variantKey}s of the given faces by normalized family.
     */
    public static usedVariants(faces: Iterable<FontFaceVariant>): Map<string, Set<string>> {
        const used = new Map<string, Set<string>>();
        for (const face of faces) {
            const family = WebFontCollector.normalizeFamily(face.family);
            let variants = used.get(family);
            if (!variants) {
                variants = new Set<string>();
                used.set(family, variants);
            }
            variants.add(WebFontCollector.variantKey(face.style, face.weight, face.stretch));
        }
        return used;
    }

    /**
     * Whether a face has a style, weight and stretch the page uses. Without known variants of its family, all are.
     */
    public static isUsedVariant(face: FontFaceVariant, used: Set<string> | undefined): boolean {
        return used === undefined || used.has(WebFontCollector.variantKey(face.style, face.weight, face.stretch));
    }

    private static _normalizeStyle(style: string): string {
        const value = style.trim().toLowerCase().replace(/\s+/g, ' ');
        if (value.length === 0 || value === 'auto') {
            return 'normal';
        }
        if (value.startsWith('oblique')) {
            return value === 'oblique 0deg' ? 'normal' : 'oblique';
        }
        return value;
    }

    private static _normalizeRange(value: string, normalize: (v: string) => string): string {
        const parts = value
            .trim()
            .toLowerCase()
            .split(/\s+/)
            .filter(p => p.length > 0)
            .map(normalize);
        if (parts.length === 0) {
            return normalize('normal');
        }
        if (parts.length === 2 && parts[0] === parts[1]) {
            return parts[0];
        }
        return parts.join(' ');
    }

    private static _normalizeWeight(value: string): string {
        switch (value) {
            case 'normal':
            case 'auto':
                return '400';
            case 'bold':
                return '700';
        }
        const n = Number.parseFloat(value);
        return Number.isNaN(n) ? value : String(n);
    }

    private static _normalizeStretch(value: string): string {
        if (value === 'auto') {
            return '100%';
        }
        const keyword = WebFontCollector._stretchKeywords.get(value);
        if (keyword) {
            return keyword;
        }
        const n = Number.parseFloat(value);
        return Number.isNaN(n) ? value : `${n}%`;
    }

    private readonly _document: Document;
    private readonly _fetch: (url: string, init?: RequestInit) => Promise<Response>;
    private readonly _fontFetches: Map<string, Promise<ArrayBuffer | null>> = new Map<
        string,
        Promise<ArrayBuffer | null>
    >();
    private _rules: Promise<Map<string, FontFaceRuleInfo[]>> | null = null;
    private _usedVariants: Map<string, Set<string>> = new Map<string, Set<string>>();
    private readonly _faces: WorkerFontFace[] = [];
    private readonly _calibrations: WorkerFontCalibration[] = [];
    private readonly _calibratedKeys: Set<string> = new Set<string>();

    public constructor(document: Document) {
        this._document = document;
        const view = document.defaultView as (Window & typeof globalThis) | null;
        const fetchFunction = view?.fetch ?? globalThis.fetch;
        this._fetch = (url, init) => fetchFunction.call(view ?? globalThis, url, init);
    }

    /**
     * Collects the faces of the given families; generic families are skipped. Resolves when done, never rejects.
     * @param usedFaces The faces the page loaded for alphaTab's text fonts. Of a family among them, only faces with
     * the same style, weight and stretch are collected.
     */
    public async collect(families: string[], usedFaces: Iterable<FontFaceVariant> = []): Promise<void> {
        this._usedVariants = WebFontCollector.usedVariants(usedFaces);
        const seen = new Set<string>();
        const tasks: Promise<void>[] = [];
        for (const family of families) {
            const normalized = WebFontCollector.normalizeFamily(family);
            if (normalized.length === 0 || seen.has(normalized) || WebFontCollector.isGenericFamily(normalized)) {
                continue;
            }
            seen.add(normalized);
            tasks.push(
                this._collectFamily(family, normalized).catch(e => {
                    Logger.warning('Font', `Could not collect the font files of '${family}'`, e);
                })
            );
        }
        await Promise.all(tasks);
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
            if (this._calibratedKeys.has(key)) {
                continue;
            }
            this._calibratedKeys.add(key);
            this._calibrations.push({
                key,
                width: FontCalibration.measureProbe(context, font.families, font.style, font.weight)
            });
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
        for (const f of faces) {
            sent.add(f);
        }
        for (const c of calibrations) {
            sent.add(c);
        }
        return { faces, calibrations };
    }

    private async _collectFamily(family: string, normalized: string): Promise<void> {
        const registered = WebFontCollector._registeredFaces.get(normalized);
        let planned: PlannedFontFace[];
        let isComplete: boolean;
        if (registered) {
            planned = this._planRegistered(registered);
            isComplete = planned.length === registered.length;
        } else {
            const faces = this._detectFaces(normalized);
            if (faces.length === 0) {
                // a system font or one the page does not use
                return;
            }
            planned = await this._planDetected(family, normalized, faces);
            isComplete = planned.length === faces.length;
        }

        const loaded = await Promise.all(planned.map(p => this._loadFace(p)));
        let bytes = 0;
        for (const face of loaded) {
            if (!face) {
                isComplete = false;
                continue;
            }
            const size = typeof face.source === 'string' ? 0 : face.source.byteLength;
            if (bytes + size > WebFontCollector.maxBytesPerFamily) {
                Logger.warning(
                    'Font',
                    `The font files of '${family}' exceed ${WebFontCollector.maxBytesPerFamily / 1024 / 1024} MB, the remaining faces are not used for measuring text in the rendering worker`
                );
                break;
            }
            bytes += size;
            this._faces.push(face);
        }

        if (!isComplete) {
            Logger.warning(
                'Font',
                `Could not read all font files of '${family}' for the rendering worker, text in this font might be measured less precisely. Use Environment.registerFontFace to provide them.`
            );
        }
    }

    private _planRegistered(registered: RegisteredFontFace[]): PlannedFontFace[] {
        const baseUrl = this._document.baseURI;
        const planned: PlannedFontFace[] = [];
        for (const r of registered) {
            const face: PlannedFontFace = {
                family: r.family,
                descriptors: { ...r.descriptors },
                data: null,
                sources: { urls: [], local: null }
            };
            if (typeof r.source === 'string') {
                const entries = WebFontCollector.parseSrc(r.source);
                if (entries.length > 0) {
                    face.sources = WebFontCollector.chooseSources(entries, baseUrl);
                } else {
                    const url = WebFontCollector.resolveUrl(r.source.trim(), baseUrl);
                    if (url !== null) {
                        face.sources.urls.push(url);
                    }
                }
                if (face.sources.urls.length === 0 && face.sources.local === null) {
                    continue;
                }
            } else {
                face.data = r.source;
            }
            planned.push(face);
        }
        return planned;
    }

    private _detectFaces(normalized: string): FontFace[] {
        const faces: FontFace[] = [];
        const fontSet = this._document.fonts;
        if (!fontSet) {
            return faces;
        }
        const used = this._usedVariants.get(normalized);
        fontSet.forEach(face => {
            if (
                WebFontCollector.normalizeFamily(face.family) === normalized &&
                WebFontCollector.isUsedVariant(face, used) &&
                WebFontCollector.shouldCollect(face.unicodeRange, face.status)
            ) {
                faces.push(face);
            }
        });
        return faces;
    }

    private async _planDetected(family: string, normalized: string, faces: FontFace[]): Promise<PlannedFontFace[]> {
        const rules = (await this._fontFaceRules()).get(normalized) ?? [];
        const planned: PlannedFontFace[] = [];
        for (const face of faces) {
            const key = WebFontCollector.faceKey(face.style, face.weight, face.stretch, face.unicodeRange);
            const rule = rules.find(r => r.key === key);
            if (!rule) {
                Logger.debug('Font', `No @font-face rule found for a face of '${family}' (${key})`);
                continue;
            }
            const sources = WebFontCollector.chooseSources(WebFontCollector.parseSrc(rule.src), rule.baseUrl);
            if (sources.urls.length === 0 && sources.local === null) {
                continue;
            }
            planned.push({
                family,
                descriptors: WebFontCollector._descriptorsOf(face),
                data: null,
                sources
            });
        }
        return planned;
    }

    private static _descriptorsOf(face: FontFace): Record<string, string> {
        const descriptors: Record<string, string> = {};
        const values = face as unknown as Record<string, unknown>;
        for (const name of WebFontCollector._descriptorNames) {
            const value = values[name];
            if (typeof value === 'string' && value.length > 0) {
                descriptors[name] = value;
            }
        }
        return descriptors;
    }

    private async _loadFace(face: PlannedFontFace): Promise<WorkerFontFace | null> {
        if (face.data && (await this._isValid(face, face.data))) {
            return { family: face.family, source: face.data, descriptors: face.descriptors };
        }
        for (const url of face.sources.urls) {
            const data = await this._fetchFont(url);
            if (data && (await this._isValid(face, data))) {
                return { family: face.family, source: data, descriptors: face.descriptors };
            }
        }
        if (face.sources.local !== null) {
            return { family: face.family, source: face.sources.local, descriptors: face.descriptors };
        }
        return null;
    }

    /**
     * Whether the browser can load the data as font. The face is not added anywhere.
     */
    private async _isValid(face: PlannedFontFace, data: ArrayBuffer): Promise<boolean> {
        const view = this._document.defaultView as (Window & typeof globalThis) | null;
        const fontFaceType = view?.FontFace ?? (typeof FontFace !== 'undefined' ? FontFace : undefined);
        if (!fontFaceType) {
            return true;
        }
        try {
            await new fontFaceType(face.family, data, face.descriptors as FontFaceDescriptors).load();
            return true;
        } catch (e) {
            Logger.debug('Font', `A font file of '${face.family}' could not be loaded`, e);
            return false;
        }
    }

    private _fetchFont(url: string): Promise<ArrayBuffer | null> {
        let fetch = this._fontFetches.get(url);
        if (!fetch) {
            const data = WebFontCollector.decodeDataUrl(url);
            fetch = data
                ? Promise.resolve(data.buffer as ArrayBuffer)
                : this._fetchData(url, response => response.arrayBuffer());
            this._fontFetches.set(url, fetch);
        }
        return fetch;
    }

    private async _fetchData<T>(url: string, read: (response: Response) => Promise<T>): Promise<T | null> {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timeout = setTimeout(() => controller?.abort(), WebFontCollector.fetchTimeoutMillis);
        try {
            const response = await this._fetch(url, controller ? { signal: controller.signal } : undefined);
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

    private _fontFaceRules(): Promise<Map<string, FontFaceRuleInfo[]>> {
        if (!this._rules) {
            this._rules = this._collectRules();
        }
        return this._rules;
    }

    private async _collectRules(): Promise<Map<string, FontFaceRuleInfo[]>> {
        const rules = new Map<string, FontFaceRuleInfo[]>();
        const tasks: Promise<void>[] = [];
        const fetched = new Set<string>();
        const doc = this._document;
        const baseUrl = doc.baseURI;
        if (doc.styleSheets) {
            for (const sheet of Array.from(doc.styleSheets)) {
                this._walkSheet(sheet, baseUrl, rules, tasks, fetched, 0);
            }
        }
        const adopted = (doc as Document & { adoptedStyleSheets?: CSSStyleSheet[] }).adoptedStyleSheets;
        if (adopted) {
            for (const sheet of adopted) {
                this._walkSheet(sheet, baseUrl, rules, tasks, fetched, 0);
            }
        }
        await Promise.all(tasks);
        return rules;
    }

    private _walkSheet(
        sheet: CSSStyleSheet,
        parentUrl: string,
        rules: Map<string, FontFaceRuleInfo[]>,
        tasks: Promise<void>[],
        fetched: Set<string>,
        depth: number
    ): void {
        const sheetUrl = sheet.href ? (WebFontCollector.resolveUrl(sheet.href, parentUrl) ?? parentUrl) : parentUrl;
        let cssRules: CSSRuleList | null = null;
        try {
            cssRules = sheet.cssRules;
        } catch {
            // cross-origin sheet without CORS access
            cssRules = null;
        }
        if (cssRules) {
            this._walkRules(cssRules, sheetUrl, rules, tasks, fetched, depth);
        } else if (sheet.href) {
            tasks.push(this._fetchSheet(sheetUrl, rules, fetched, depth));
        }
    }

    private _walkRules(
        cssRules: CSSRuleList,
        baseUrl: string,
        rules: Map<string, FontFaceRuleInfo[]>,
        tasks: Promise<void>[],
        fetched: Set<string>,
        depth: number
    ): void {
        for (const rule of Array.from(cssRules)) {
            // CSSRule.type is used instead of instanceof, which fails for sheets of another window
            if (rule.type === 5) {
                WebFontCollector._addRule((rule as CSSFontFaceRule).style, baseUrl, rules);
            } else if (rule.type === 3) {
                const importRule = rule as CSSImportRule;
                if (depth >= WebFontCollector.maxImportDepth) {
                    continue;
                }
                const href = WebFontCollector.resolveUrl(importRule.href, baseUrl);
                if (importRule.styleSheet) {
                    this._walkSheet(importRule.styleSheet, href ?? baseUrl, rules, tasks, fetched, depth + 1);
                } else if (href !== null) {
                    tasks.push(this._fetchSheet(href, rules, fetched, depth + 1));
                }
            } else {
                const children = (rule as unknown as { cssRules?: CSSRuleList }).cssRules;
                if (children && children.length > 0) {
                    this._walkRules(children, baseUrl, rules, tasks, fetched, depth);
                }
            }
        }
    }

    private async _fetchSheet(
        url: string,
        rules: Map<string, FontFaceRuleInfo[]>,
        fetched: Set<string>,
        depth: number
    ): Promise<void> {
        if (depth > WebFontCollector.maxImportDepth || fetched.has(url)) {
            return;
        }
        fetched.add(url);
        const text = await this._fetchData(url, response => response.text());
        if (text === null) {
            return;
        }
        const prepared = WebFontCollector.prepareFetchedSheet(text, url);
        const tasks: Promise<void>[] = prepared.imports.map(i => this._fetchSheet(i, rules, fetched, depth + 1));
        try {
            const view = this._document.defaultView as (Window & typeof globalThis) | null;
            const sheetType = view?.CSSStyleSheet ?? CSSStyleSheet;
            const sheet = new sheetType();
            sheet.replaceSync(prepared.css);
            this._walkRules(sheet.cssRules, url, rules, tasks, fetched, depth);
        } catch (e) {
            Logger.debug('Font', `Could not parse the stylesheet ${url}`, e);
        }
        await Promise.all(tasks);
    }

    private static _addRule(
        style: { getPropertyValue(name: string): string },
        baseUrl: string,
        rules: Map<string, FontFaceRuleInfo[]>
    ): void {
        const src = style.getPropertyValue('src');
        if (!src) {
            return;
        }
        const family = WebFontCollector.normalizeFamily(style.getPropertyValue('font-family'));
        let list = rules.get(family);
        if (!list) {
            list = [];
            rules.set(family, list);
        }
        list.push({
            key: WebFontCollector.faceKey(
                style.getPropertyValue('font-style'),
                style.getPropertyValue('font-weight'),
                style.getPropertyValue('font-stretch'),
                style.getPropertyValue('unicode-range')
            ),
            src,
            baseUrl
        });
    }
}
