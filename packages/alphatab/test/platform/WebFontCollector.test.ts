/**
 * Tests for collecting the page's web fonts for the rendering worker. Uses fake documents, so web-only.
 *
 * @target web
 */

import { WebFontCollector } from '@coderline/alphatab/platform/javascript/WebFontCollector';
import { describe, expect, it } from 'vitest';

describe('WebFontCollectorTests', () => {
    describe('family names', () => {
        it('normalizes-quotes-escapes-and-case', () => {
            expect(WebFontCollector.normalizeFamily('"Open Sans"')).toBe('open sans');
            expect(WebFontCollector.normalizeFamily("'Open Sans'")).toBe('open sans');
            expect(WebFontCollector.normalizeFamily('  Open   Sans ')).toBe('open sans');
            expect(WebFontCollector.normalizeFamily('Open\\ Sans')).toBe('open sans');
            expect(WebFontCollector.normalizeFamily('Open\\20 Sans')).toBe('open sans');
            expect(WebFontCollector.normalizeFamily('"Say \\"Hi\\""')).toBe('say "hi"');
            expect(WebFontCollector.normalizeFamily('\\31 23')).toBe('123');
        });

        it('quotes-all-but-generic-families', () => {
            expect(WebFontCollector.quoteFamily('sans-serif')).toBe('sans-serif');
            expect(WebFontCollector.quoteFamily('Arial')).toBe('"Arial"');
            expect(WebFontCollector.quoteFamily('Say "Hi"')).toBe('"Say \\"Hi\\""');
            expect(WebFontCollector.isGenericFamily('"Serif"')).toBe(true);
            expect(WebFontCollector.isGenericFamily('Georgia')).toBe(false);
        });
    });

    describe('src descriptor', () => {
        const base = 'https://example.com/css/site.css';
        const allTechs = () => true;

        it('parses-urls-locals-formats-and-techs', () => {
            const entries = WebFontCollector.parseSrc(
                'local("Open Sans"), url("a,b.woff2") format("woff2") tech(variations, color-COLRv1), url(b.woff) format(woff)'
            );
            expect(entries).toEqual([
                { url: null, local: 'Open Sans', formats: [], techs: [] },
                { url: 'a,b.woff2', local: null, formats: ['woff2'], techs: ['variations', 'color-colrv1'] },
                { url: 'b.woff', local: null, formats: ['woff'], techs: [] }
            ]);
        });

        it('skips-eot-and-svg', () => {
            const choice = WebFontCollector.chooseSources(
                WebFontCollector.parseSrc(
                    'url(f.eot?#iefix) format("embedded-opentype"), url(f.svg#font) format("svg"), url(g.eot), url(g.svg#x), url(f.woff2) format("woff2")'
                ),
                base,
                allTechs
            );
            expect(choice.urls).toEqual(['https://example.com/css/f.woff2']);
            expect(choice.local).toBeNull();
        });

        it('skips-unknown-formats-and-unsupported-techs', () => {
            const choice = WebFontCollector.chooseSources(
                WebFontCollector.parseSrc(
                    'url(a.font) format("future"), url(b.woff2) format("woff2") tech(incremental), url(c.ttf) format("truetype") tech(variations), url(d.otf)'
                ),
                base,
                t => t === 'variations'
            );
            expect(choice.urls).toEqual(['https://example.com/css/c.ttf', 'https://example.com/css/d.otf']);
        });

        it('keeps-data-and-blob-urls', () => {
            const choice = WebFontCollector.chooseSources(
                WebFontCollector.parseSrc(
                    'url("data:font/woff2;base64,AAEC") format("woff2"), url(blob:https://example.com/1234)'
                ),
                base,
                allTechs
            );
            expect(choice.urls).toEqual(['data:font/woff2;base64,AAEC', 'blob:https://example.com/1234']);
        });

        it('skips-data-urls-of-svg-and-eot-fonts', () => {
            const choice = WebFontCollector.chooseSources(
                WebFontCollector.parseSrc(
                    'url("data:image/svg+xml;base64,AAEC"), url("data:application/vnd.ms-fontobject;base64,AAEC")'
                ),
                base,
                allTechs
            );
            expect(choice.urls).toEqual([]);
        });

        it('sends-local-only-faces-as-string-source', () => {
            const choice = WebFontCollector.chooseSources(
                WebFontCollector.parseSrc("local('Open Sans Bold'), local(OpenSans-Bold)"),
                base,
                allTechs
            );
            expect(choice.urls).toEqual([]);
            expect(choice.local).toBe('local("Open Sans Bold"), local("OpenSans-Bold")');
        });
    });

    describe('urls', () => {
        it('resolves-against-the-sheet', () => {
            expect(WebFontCollector.resolveUrl('../fonts/a.woff2', 'https://example.com/css/site.css')).toBe(
                'https://example.com/fonts/a.woff2'
            );
            expect(WebFontCollector.resolveUrl('/a.woff2', 'https://example.com/css/site.css')).toBe(
                'https://example.com/a.woff2'
            );
            expect(WebFontCollector.resolveUrl('https://cdn.test/a.woff2', 'https://example.com/')).toBe(
                'https://cdn.test/a.woff2'
            );
            expect(WebFontCollector.resolveUrl('a.woff2', 'not a url')).toBeNull();
        });

        it('extracts-imports-and-absolutizes-fetched-sheets', () => {
            const css = `/* @import "commented.css"; */
@import url("theme/fonts.css") screen;
@import 'https://fonts.test/css2?family=Open+Sans';
@import url(plain.css);
@font-face { font-family: A; src: url(../fonts/a.woff2) format("woff2"), url('data:font/woff;base64,AAEC'); }`;
            const prepared = WebFontCollector.prepareFetchedSheet(css, 'https://cdn.test/css/main.css');
            expect(prepared.imports).toEqual([
                'https://cdn.test/css/theme/fonts.css',
                'https://fonts.test/css2?family=Open+Sans',
                'https://cdn.test/css/plain.css'
            ]);
            expect(prepared.css).not.toContain('@import');
            expect(prepared.css).toContain('url("https://cdn.test/fonts/a.woff2")');
            expect(prepared.css).toContain("url('data:font/woff;base64,AAEC')");
        });

        it('decodes-data-urls', () => {
            expect(Array.from(WebFontCollector.decodeDataUrl('data:font/woff2;base64,AAEC/w==')!)).toEqual([
                0, 1, 2, 255
            ]);
            expect(Array.from(WebFontCollector.decodeDataUrl('data:font/ttf,A%00%FFb')!)).toEqual([
                0x41, 0, 0xff, 0x62
            ]);
            expect(WebFontCollector.decodeDataUrl('https://example.com/a.woff2')).toBeNull();
            expect(WebFontCollector.decodeDataUrl('data:font/woff2;base64,***')).toBeNull();
        });
    });

    describe('subsets', () => {
        it('collects-faces-covering-latin-or-already-loaded', () => {
            expect(WebFontCollector.shouldCollect('', 'unloaded')).toBe(true);
            expect(WebFontCollector.shouldCollect('U+0-10FFFF', 'unloaded')).toBe(true);
            expect(WebFontCollector.shouldCollect('U+0000-00FF, U+0131', 'unloaded')).toBe(true);
            expect(WebFontCollector.shouldCollect('U+0100-024F', 'unloaded')).toBe(true);
            expect(WebFontCollector.shouldCollect('U+00??', 'unloaded')).toBe(true);
            expect(WebFontCollector.shouldCollect('U+0400-045F, U+0490-0491', 'unloaded')).toBe(false);
            expect(WebFontCollector.shouldCollect('U+4??', 'unloaded')).toBe(false);
            expect(WebFontCollector.shouldCollect('U+0400-045F', 'loaded')).toBe(true);
            expect(WebFontCollector.shouldCollect('U+3000-303F', 'loading')).toBe(false);
        });

        it('parses-unicode-ranges', () => {
            expect(WebFontCollector.parseUnicodeRange('U+4??, U+0025-00FF, u+20')).toEqual([
                [0x20, 0x20],
                [0x25, 0xff],
                [0x400, 0x4ff]
            ]);
        });
    });

    describe('face matching', () => {
        it('matches-rule-and-font-face-descriptors', () => {
            // a rule without descriptors and the FontFace the browser creates for it
            expect(WebFontCollector.faceKey('', '', '', '')).toBe(
                WebFontCollector.faceKey('normal', 'normal', 'normal', 'U+0-10FFFF')
            );
            expect(WebFontCollector.faceKey('italic', 'bold', 'condensed', 'U+4??')).toBe(
                WebFontCollector.faceKey('italic', '700', '75%', 'U+400-4FF')
            );
            expect(WebFontCollector.faceKey('normal', '100 900', 'normal', '')).toBe(
                WebFontCollector.faceKey('normal', '100 900', '100%', '')
            );
            expect(WebFontCollector.faceKey('normal', '400', '', '')).not.toBe(
                WebFontCollector.faceKey('italic', '400', '', '')
            );
            expect(WebFontCollector.faceKey('normal', '400', '', '')).not.toBe(
                WebFontCollector.faceKey('normal', '700', '', '')
            );
        });
    });

    describe('used variants', () => {
        it('groups-style-weight-and-stretch-by-family', () => {
            const used = WebFontCollector.usedVariants([
                { family: '"Web Font"', style: 'normal', weight: 'normal', stretch: 'normal' },
                { family: 'web font', style: 'italic', weight: 'bold', stretch: '100%' },
                { family: 'Other', style: 'normal', weight: '100 900', stretch: 'normal' }
            ]);
            expect(Array.from(used.keys()).sort()).toEqual(['other', 'web font']);
            const web = used.get('web font');
            expect(
                WebFontCollector.isUsedVariant({ family: 'Web Font', style: '', weight: '400', stretch: '' }, web)
            ).toBe(true);
            expect(
                WebFontCollector.isUsedVariant(
                    { family: 'Web Font', style: 'italic', weight: '700', stretch: 'normal' },
                    web
                )
            ).toBe(true);
            expect(
                WebFontCollector.isUsedVariant(
                    { family: 'Web Font', style: 'normal', weight: '300', stretch: 'normal' },
                    web
                )
            ).toBe(false);
            expect(
                WebFontCollector.isUsedVariant(
                    { family: 'Web Font', style: 'italic', weight: '400', stretch: 'normal' },
                    web
                )
            ).toBe(false);
            expect(
                WebFontCollector.isUsedVariant(
                    { family: 'Other', style: 'normal', weight: '100 900', stretch: 'normal' },
                    used.get('other')
                )
            ).toBe(true);
            expect(
                WebFontCollector.isUsedVariant(
                    { family: 'Unknown', style: 'normal', weight: '300', stretch: 'normal' },
                    undefined
                )
            ).toBe(true);
        });
    });

    describe('collection', () => {
        interface FakeFace {
            family: string;
            style: string;
            weight: string;
            stretch: string;
            unicodeRange: string;
            featureSettings: string;
            status: string;
        }

        function face(family: string, style: string, weight: string, unicodeRange = 'U+0-10FFFF'): FakeFace {
            return {
                family,
                style,
                weight,
                stretch: 'normal',
                unicodeRange,
                featureSettings: 'normal',
                status: 'unloaded'
            };
        }

        function fontFaceRule(descriptors: Record<string, string>) {
            return {
                type: 5,
                style: {
                    getPropertyValue(name: string) {
                        return descriptors[name] ?? '';
                    }
                }
            };
        }

        function fakeDocument(faces: FakeFace[], rules: unknown[], fetched: string[]): Document {
            const sheet = { href: 'https://example.com/css/site.css', cssRules: rules };
            const fetch = async (url: string) => {
                fetched.push(url);
                const bytes = new TextEncoder().encode(url);
                return {
                    ok: true,
                    status: 200,
                    arrayBuffer: async () => bytes.buffer
                };
            };
            return {
                baseURI: 'https://example.com/page/',
                fonts: {
                    forEach(callback: (f: FakeFace) => void) {
                        faces.forEach(callback);
                    }
                },
                styleSheets: [sheet],
                defaultView: { fetch }
            } as unknown as Document;
        }

        it('detects-faces-from-font-face-set-and-rules', async () => {
            const fetched: string[] = [];
            const doc = fakeDocument(
                [
                    face('"Detected Font"', 'normal', 'normal'),
                    face('"Detected Font"', 'italic', '700'),
                    face('"Detected Font"', 'normal', 'normal', 'U+0400-045F'),
                    face('Other', 'normal', 'normal')
                ],
                [
                    fontFaceRule({
                        'font-family': '"Detected Font"',
                        src: 'url("../fonts/regular.eot") format("embedded-opentype"), url("../fonts/regular.woff2") format("woff2")'
                    }),
                    fontFaceRule({
                        'font-family': 'Detected\\ Font',
                        'font-style': 'italic',
                        'font-weight': 'bold',
                        src: 'url(bold-italic.woff2)'
                    }),
                    fontFaceRule({
                        'font-family': '"Detected Font"',
                        'unicode-range': 'U+0400-045F',
                        src: 'url(cyrillic.woff2)'
                    })
                ],
                fetched
            );

            const collector = new WebFontCollector(doc);
            await collector.collect(['Detected Font', 'sans-serif']);

            expect(fetched.sort()).toEqual([
                'https://example.com/css/bold-italic.woff2',
                'https://example.com/fonts/regular.woff2'
            ]);
            const sent = new Set<object>();
            const data = collector.takeUnsent(sent)!;
            expect(data.calibrations).toEqual([]);
            expect(data.faces.map(f => [f.family, f.descriptors.style, f.descriptors.weight]).sort()).toEqual([
                ['Detected Font', 'italic', '700'],
                ['Detected Font', 'normal', 'normal']
            ]);
            const regular = data.faces.find(f => f.descriptors.style === 'normal')!;
            expect(new TextDecoder().decode(regular.source as ArrayBuffer)).toBe(
                'https://example.com/fonts/regular.woff2'
            );
            expect(regular.descriptors.unicodeRange).toBe('U+0-10FFFF');

            expect(collector.takeUnsent(sent)).toBeNull();
            expect(collector.takeUnsent(new Set<object>())!.faces.length).toBe(2);
        });

        it('collects-only-the-variants-the-page-uses', async () => {
            const fetched: string[] = [];
            const latin = 'U+0000-00FF';
            const cyrillic = 'U+0400-045F';
            const loadedCyrillic = { ...face('Used Font', 'normal', '400', cyrillic), status: 'loaded' };
            const regular = face('Used Font', 'normal', '400', latin);
            const doc = fakeDocument(
                [
                    regular,
                    face('Used Font', 'normal', '300', latin),
                    face('Used Font', 'italic', '400', latin),
                    face('Used Font', 'normal', '400', 'U+0100-024F'),
                    loadedCyrillic,
                    face('Used Font', 'normal', '700', cyrillic)
                ],
                [
                    ['normal', '400', latin, 'regular-latin'],
                    ['normal', '300', latin, 'light-latin'],
                    ['italic', '400', latin, 'italic-latin'],
                    ['normal', '400', 'U+0100-024F', 'regular-latin-ext'],
                    ['normal', '400', cyrillic, 'regular-cyrillic'],
                    ['normal', '700', cyrillic, 'bold-cyrillic']
                ].map(([style, weight, range, file]) =>
                    fontFaceRule({
                        'font-family': 'Used Font',
                        'font-style': style,
                        'font-weight': weight,
                        'unicode-range': range,
                        src: `url(${file}.woff2)`
                    })
                ),
                fetched
            );

            const collector = new WebFontCollector(doc);
            await collector.collect(['Used Font'], [regular]);

            expect(fetched.sort()).toEqual([
                'https://example.com/css/regular-cyrillic.woff2',
                'https://example.com/css/regular-latin-ext.woff2',
                'https://example.com/css/regular-latin.woff2'
            ]);
        });

        it('prefers-registered-faces-over-detection', async () => {
            const fetched: string[] = [];
            const doc = fakeDocument(
                [face('Registered Font', 'normal', 'normal')],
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
            expect(data.faces.length).toBe(1);
            expect(data.faces[0].family).toBe('Registered Font');
            expect(data.faces[0].descriptors).toEqual({ weight: 'bold' });
            expect(Array.from(new Uint8Array(data.faces[0].source as ArrayBuffer))).toEqual([2, 3, 4]);
        });

        it('fetches-registered-urls-against-the-page', async () => {
            const fetched: string[] = [];
            const doc = fakeDocument([], [], fetched);
            WebFontCollector.registerFontFace('Registered Url Font', 'fonts/brand.woff2');
            WebFontCollector.registerFontFace('Registered Url Font', 'url(/brand-italic.woff2) format("woff2")', {
                style: 'italic'
            });

            const collector = new WebFontCollector(doc);
            await collector.collect(['Registered Url Font']);

            expect(fetched.sort()).toEqual([
                'https://example.com/brand-italic.woff2',
                'https://example.com/page/fonts/brand.woff2'
            ]);
            expect(collector.takeUnsent(new Set<object>())!.faces.length).toBe(2);
        });

        it('skips-system-fonts-without-faces', async () => {
            const fetched: string[] = [];
            const collector = new WebFontCollector(fakeDocument([], [], fetched));
            await collector.collect(['Arial', 'serif']);
            expect(fetched).toEqual([]);
            expect(collector.takeUnsent(new Set<object>())).toBeNull();
        });
    });
});
