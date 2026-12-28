/**
 * Tests for collecting the page's web fonts for the rendering worker. Uses fake documents, so web-only.
 *
 * @target web
 */

import { WebFontCollector } from '@coderline/alphatab/platform/javascript/WebFontCollector';
import { describe, expect, it } from 'vitest';

/**
 * Serializes its descriptors like a browser does, so a rule's values and the page's faces compare equal.
 * Fails to load data containing `broken`. Like Firefox, it reports `sizeAdjust: 'normal'` when the descriptor is
 * not set, and its constructor rejects that value.
 */
class FakeFontFace {
    public family: string;
    public style: string;
    public weight: string;
    public stretch: string;
    public unicodeRange: string;
    public sizeAdjust: string;
    public status: string = 'loaded';
    private _source: string | ArrayBuffer;

    public constructor(family: string, source: string | ArrayBuffer, descriptors: FontFaceDescriptors = {}) {
        const sizeAdjust = (descriptors as Record<string, string>).sizeAdjust;
        if (sizeAdjust === 'normal') {
            throw new SyntaxError('Invalid font descriptor size-adjust: normal');
        }
        this.sizeAdjust = sizeAdjust ?? 'normal';
        this.family = family;
        this._source = source;
        this.style = descriptors.style ?? 'normal';
        this.weight = descriptors.weight === 'bold' ? '700' : (descriptors.weight ?? 'normal');
        this.stretch = descriptors.stretch ?? 'normal';
        this.unicodeRange = (descriptors.unicodeRange ?? 'U+0-10FFFF').toUpperCase();
    }

    public load(): Promise<FakeFontFace> {
        const text = typeof this._source === 'string' ? this._source : new TextDecoder().decode(this._source);
        return text.includes('broken') ? Promise.reject(new Error('invalid font')) : Promise.resolve(this);
    }
}

function pageFace(family: string, descriptors: FontFaceDescriptors = {}, status: string = 'loaded'): FakeFontFace {
    const face = new FakeFontFace(family, 'local(x)', descriptors);
    face.status = status;
    return face;
}

class FakeFontFaceRule {
    public style: { getPropertyValue(name: string): string };

    public constructor(descriptors: Record<string, string>) {
        this.style = { getPropertyValue: name => descriptors[name] ?? '' };
    }
}

class FakeImportRule {}

function fontFaceRule(descriptors: Record<string, string>): FakeFontFaceRule {
    return new FakeFontFaceRule(descriptors);
}

/**
 * A document with the given faces and one stylesheet. Fetches answer with the URL as content, 404 for URLs
 * containing `missing` and `size` bytes for URLs containing `large`.
 */
function fakeDocument(
    faces: object[],
    rules: unknown[],
    fetched: string[],
    size: number = 0,
    fontFace: unknown = FakeFontFace
): Document {
    const fetch = async (url: string) => {
        fetched.push(url);
        const bytes = url.includes('large') ? new Uint8Array(size) : new TextEncoder().encode(url);
        return { ok: !url.includes('missing'), status: 200, arrayBuffer: async () => bytes.buffer };
    };
    return {
        baseURI: 'https://example.com/page/',
        fonts: { forEach: (callback: (f: object) => void) => faces.forEach(callback) },
        styleSheets: [{ href: 'https://example.com/css/site.css', cssRules: rules }],
        defaultView: { fetch, FontFace: fontFace, CSSFontFaceRule: FakeFontFaceRule, CSSImportRule: FakeImportRule }
    } as unknown as Document;
}

function decode(source: ArrayBuffer): string {
    return new TextDecoder().decode(source);
}

describe('WebFontCollectorTests', () => {
    it('normalizes-family-names', () => {
        expect(WebFontCollector.normalizeFamily('"Open Sans"')).toBe('open sans');
        expect(WebFontCollector.normalizeFamily(" 'Open Sans' ")).toBe('open sans');
        expect(WebFontCollector.normalizeFamily('Open Sans')).toBe('open sans');
    });

    it('extracts-and-resolves-urls', () => {
        const base = 'https://example.com/css/site.css';
        expect(
            WebFontCollector.extractUrls(
                'local("Open Sans"), url("../fonts/a,b.woff2") format("woff2"), url(\'/b.woff\'), url(c.ttf) format(truetype), url(https://cdn.test/d.otf)',
                base
            )
        ).toEqual([
            'https://example.com/fonts/a,b.woff2',
            'https://example.com/b.woff',
            'https://example.com/css/c.ttf',
            'https://cdn.test/d.otf'
        ]);
        expect(WebFontCollector.extractUrls('url("data:font/woff2;base64,AAEC")', base)).toEqual([
            'data:font/woff2;base64,AAEC'
        ]);
        expect(WebFontCollector.extractUrls('fonts/brand.woff2', base)).toEqual([
            'https://example.com/css/fonts/brand.woff2'
        ]);
        expect(WebFontCollector.extractUrls('url(a.woff2)', 'not a url')).toEqual([]);
    });

    it('sends-the-loaded-page-faces-with-the-urls-of-their-rules', async () => {
        const fetched: string[] = [];
        const doc = fakeDocument(
            [
                pageFace('"Detected Font"'),
                pageFace('Detected Font', { style: 'italic', weight: '700' }),
                pageFace('Detected Font', { unicodeRange: 'U+400-45F' }),
                pageFace('Detected Font', { unicodeRange: 'U+100-24F' }, 'unloaded'),
                pageFace('Other')
            ],
            [
                fontFaceRule({ 'font-family': '"Detected Font"', src: 'url("../fonts/regular.woff2")' }),
                fontFaceRule({
                    'font-family': 'detected font',
                    'font-style': 'italic',
                    'font-weight': 'bold',
                    src: 'url(bold-italic.woff2)'
                }),
                fontFaceRule({
                    'font-family': '"Detected Font"',
                    'unicode-range': 'u+400-45f',
                    src: 'url(cyrillic.woff2)'
                }),
                fontFaceRule({
                    'font-family': '"Detected Font"',
                    'unicode-range': 'U+100-24F',
                    src: 'url(latin-ext.woff2)'
                }),
                fontFaceRule({ 'font-family': 'Other', src: 'url(other.woff2)' })
            ],
            fetched
        );

        const collector = new WebFontCollector(doc);
        await collector.collect(['Detected Font', 'sans-serif', '"detected font"']);

        expect(fetched.sort()).toEqual([
            'https://example.com/css/bold-italic.woff2',
            'https://example.com/css/cyrillic.woff2',
            'https://example.com/fonts/regular.woff2'
        ]);
        const sent = new Set<object>();
        const data = collector.takeUnsent(sent)!;
        expect(data.map(f => [f.family, f.descriptors, decode(f.source)])).toEqual([
            ['Detected Font', {}, 'https://example.com/fonts/regular.woff2'],
            ['Detected Font', { style: 'italic', weight: 'bold' }, 'https://example.com/css/bold-italic.woff2'],
            ['Detected Font', { unicodeRange: 'u+400-45f' }, 'https://example.com/css/cyrillic.woff2']
        ]);
        expect(collector.takeUnsent(sent)).toBeNull();
        expect(collector.takeUnsent(new Set<object>())!.length).toBe(3);
    });

    it('sends-the-descriptors-the-rule-declares', async () => {
        const fetched: string[] = [];
        const doc = fakeDocument(
            [pageFace('Font'), pageFace('Font', { weight: '700', sizeAdjust: '90%' } as FontFaceDescriptors)],
            [
                fontFaceRule({ 'font-family': 'Font', 'font-weight': 'normal', src: 'url(regular.woff2)' }),
                fontFaceRule({
                    'font-family': 'Font',
                    'font-weight': '700',
                    'size-adjust': '90%',
                    'ascent-override': '80%',
                    src: 'url(bold.woff2)'
                })
            ],
            fetched
        );

        const collector = new WebFontCollector(doc);
        await collector.collect(['Font']);

        expect(fetched.length).toBe(2);
        expect(collector.takeUnsent(new Set<object>())!.map(f => f.descriptors)).toEqual([
            { weight: 'normal' },
            { weight: '700', sizeAdjust: '90%', ascentOverride: '80%' }
        ]);
    });

    it('matches-rules-without-stretch-and-unicode-range-like-webkit', async () => {
        /**
         * Like WebKit: a face created in JavaScript serializes the defaults of the constructor differently than
         * a face of a rule which does not declare them.
         */
        class WebKitFontFace {
            public style: string;
            public weight: string;
            public stretch: string;
            public unicodeRange: string;

            public constructor(_family: string, _source: string, descriptors: FontFaceDescriptors = {}) {
                this.style = descriptors.style ?? 'normal';
                const weight = descriptors.weight ?? 'normal';
                this.weight = weight === 'normal' ? '400' : weight === 'bold' ? '700' : weight;
                const stretch = descriptors.stretch ?? 'normal';
                this.stretch = stretch === 'normal' ? '100%' : stretch;
                this.unicodeRange = (descriptors.unicodeRange ?? 'U+0-10FFFF').toLowerCase();
            }

            public load(): Promise<WebKitFontFace> {
                return Promise.resolve(this);
            }
        }
        const ruleFace = (style: string, weight: string) => ({
            family: 'Noto Test',
            style,
            weight,
            stretch: 'normal',
            unicodeRange: 'U+0-10FFFF',
            status: 'loaded'
        });
        const fetched: string[] = [];
        const doc = fakeDocument(
            [ruleFace('normal', '400'), ruleFace('italic', '700')],
            [
                fontFaceRule({
                    'font-family': 'Noto Test',
                    'font-style': 'normal',
                    'font-weight': '400',
                    src: 'url("regular.woff2") format("woff2")'
                }),
                fontFaceRule({
                    'font-family': 'Noto Test',
                    'font-style': 'italic',
                    'font-weight': '700',
                    src: 'url("bold-italic.woff2") format("woff2")'
                })
            ],
            fetched,
            0,
            WebKitFontFace
        );

        const collector = new WebFontCollector(doc);
        await collector.collect(['Noto Test']);

        expect(fetched.sort()).toEqual([
            'https://example.com/css/bold-italic.woff2',
            'https://example.com/css/regular.woff2'
        ]);
        expect(collector.takeUnsent(new Set<object>())!.map(f => f.descriptors)).toEqual([
            { style: 'normal', weight: '400' },
            { style: 'italic', weight: '700' }
        ]);
    });

    it('tries-the-next-url-when-a-file-does-not-load', async () => {
        const fetched: string[] = [];
        const doc = fakeDocument(
            [pageFace('Font')],
            [fontFaceRule({ 'font-family': 'Font', src: 'url(broken.woff2), url(missing.eot), url(good.woff)' })],
            fetched
        );

        const collector = new WebFontCollector(doc);
        await collector.collect(['Font']);

        expect(fetched).toEqual([
            'https://example.com/css/broken.woff2',
            'https://example.com/css/missing.eot',
            'https://example.com/css/good.woff'
        ]);
        expect(collector.takeUnsent(new Set<object>())!.map(f => decode(f.source))).toEqual([
            'https://example.com/css/good.woff'
        ]);
    });

    it('prefers-registered-faces-over-detection', async () => {
        const fetched: string[] = [];
        const doc = fakeDocument(
            [pageFace('Registered Font')],
            [fontFaceRule({ 'font-family': 'Registered Font', src: 'url(detected.woff2)' })],
            fetched
        );
        const bytes = new Uint8Array([1, 2, 3, 4, 5]);
        WebFontCollector.registerFontFace('Registered Font', bytes.subarray(1, 4), { weight: 'bold' });
        bytes[1] = 9;

        const collector = new WebFontCollector(doc);
        await collector.collect(['registered font']);

        expect(fetched).toEqual([]);
        const data = collector.takeUnsent(new Set<object>())!;
        expect(data.length).toBe(1);
        expect(data[0].family).toBe('Registered Font');
        expect(data[0].descriptors).toEqual({ weight: 'bold' });
        expect(Array.from(new Uint8Array(data[0].source))).toEqual([2, 3, 4]);
    });

    it('fetches-registered-urls-against-the-page', async () => {
        const fetched: string[] = [];
        WebFontCollector.registerFontFace('Registered Url Font', 'fonts/brand.woff2');
        WebFontCollector.registerFontFace('Registered Url Font', 'url(/brand-italic.woff2) format("woff2")', {
            style: 'italic'
        });

        const collector = new WebFontCollector(fakeDocument([], [], fetched));
        await collector.collect(['Registered Url Font']);

        expect(fetched.sort()).toEqual([
            'https://example.com/brand-italic.woff2',
            'https://example.com/page/fonts/brand.woff2'
        ]);
        expect(collector.takeUnsent(new Set<object>())!.length).toBe(2);
    });

    it('skips-system-fonts-without-page-faces', async () => {
        const fetched: string[] = [];
        const collector = new WebFontCollector(
            fakeDocument(
                [pageFace('Arial', {}, 'unloaded')],
                [fontFaceRule({ 'font-family': 'Arial', src: 'url(arial.woff2)' })],
                fetched
            )
        );
        await collector.collect(['Arial', 'serif']);
        expect(fetched).toEqual([]);
        expect(collector.takeUnsent(new Set<object>())).toBeNull();
    });

    it('stops-at-the-size-cap', async () => {
        const fetched: string[] = [];
        const weights = ['400', '500', '600'];
        const doc = fakeDocument(
            weights.map(weight => pageFace('Large Font', { weight })),
            weights.map(weight =>
                fontFaceRule({ 'font-family': 'Large Font', 'font-weight': weight, src: `url(large-${weight}.woff2)` })
            ),
            fetched,
            WebFontCollector.maxBytes / 2
        );

        const collector = new WebFontCollector(doc);
        await collector.collect(['Large Font']);

        expect(fetched.length).toBe(3);
        expect(collector.takeUnsent(new Set<object>())!.map(f => f.descriptors.weight)).toEqual(['400', '500']);
    });
});
