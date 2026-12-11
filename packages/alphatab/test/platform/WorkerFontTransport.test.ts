/**
 * Tests for sending the page's fonts to the rendering worker. Uses fake browser font APIs, so web-only.
 *
 * @target web
 */

import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { Logger } from '@coderline/alphatab/Logger';
import { LogLevel } from '@coderline/alphatab/LogLevel';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import { FontCalibration } from '@coderline/alphatab/platform/javascript/FontCalibration';
import { WebFontCollector, type WorkerFontData } from '@coderline/alphatab/platform/javascript/WebFontCollector';
import { TextFontsVersion } from '@coderline/alphatab/platform/TextFontsVersion';
import { AlphaTabWebWorker } from '@coderline/alphatab/platform/worker/AlphaTabWebWorker';
import type {
    IAlphaTabRenderingWorker,
    IAlphaTabWorkerGlobalScope,
    IAlphaTabWorkerMessage
} from '@coderline/alphatab/platform/worker/AlphaTabWorkerProtocol';
import { AlphaTabWorkerScoreRenderer } from '@coderline/alphatab/platform/worker/AlphaTabWorkerScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it, vi } from 'vitest';

describe('WorkerFontTransportTests', () => {
    interface Posted {
        message: IAlphaTabWorkerMessage;
        transfer: unknown[] | undefined;
    }

    function createRenderer(settings: Settings, posted: Posted[]): AlphaTabWorkerScoreRenderer<unknown> {
        const worker = {
            postMessage: (message: IAlphaTabWorkerMessage, transfer?: unknown[]) => posted.push({ message, transfer }),
            addEventListener: () => {},
            removeEventListener: () => {},
            terminate: () => {}
        };
        const api = { settings } as unknown as AlphaTabApiBase<unknown>;
        return new AlphaTabWorkerScoreRenderer(api, worker as unknown as IAlphaTabRenderingWorker);
    }

    function fontsOf(posted: Posted[]): (WorkerFontData | null)[] {
        return posted
            .filter(p => p.message.cmd === 'alphaTab.renderScore')
            .map(p => ((p.message as { fonts?: unknown }).fonts ?? null) as WorkerFontData | null);
    }

    it('sends-each-font-once-per-worker', async () => {
        const settings = new Settings();
        settings.core.logLevel = LogLevel.None;
        const score = ScoreLoader.loadAlphaTex('C4 D4 E4 F4', settings);

        WebFontCollector.registerFontFace('Transport Font', new Uint8Array([1, 2, 3]));
        const doc = {
            baseURI: 'https://example.com/',
            styleSheets: [],
            defaultView: {
                FontFace: class {
                    public load() {
                        return Promise.resolve(this);
                    }
                }
            }
        } as unknown as Document;
        const collector = new WebFontCollector(doc);
        await collector.collect(['Transport Font']);

        const posted: Posted[] = [];
        const renderer = createRenderer(settings, posted);
        renderer.fontCollector = collector;
        renderer.renderScore(score, [0]);
        renderer.renderScore(null, null);
        renderer.renderScore(score, [0]);

        const fonts = fontsOf(posted);
        expect(fonts.length).toBe(3);
        expect(fonts[0]!.faces.map(f => f.family)).toEqual(['Transport Font']);
        expect(fonts[1]).toBeNull();
        expect(fonts[2]).toBeNull();
        // the font data is copied, only the score buffer is transferred
        const first = posted.find(p => p.message.cmd === 'alphaTab.renderScore')!;
        expect(first.transfer).toEqual([(first.message as { score: Uint8Array }).score.buffer]);

        const otherPosted: Posted[] = [];
        const other = createRenderer(settings, otherPosted);
        other.fontCollector = collector;
        other.renderScore(score, [0]);
        expect(fontsOf(otherPosted)[0]!.faces.length).toBe(1);
    });

    it('commands-wait-for-the-font-registration', async () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.logLevel = LogLevel.None;
        settings.core.enableLazyLoading = false;
        const score = ScoreLoader.loadAlphaTex('C4 D4 E4 F4', settings);

        let finishLoad: () => void = () => {};
        const loaded = new Promise<void>(resolve => {
            finishLoad = resolve;
        });
        const added: unknown[] = [];
        class FakeFontFace {
            public constructor(
                public family: string,
                public source: unknown,
                public descriptors: unknown
            ) {}
            public load(): Promise<unknown> {
                return loaded.then(() => this);
            }
        }
        class FakeOffscreenCanvas {
            public getContext() {
                return { font: '', textBaseline: '', measureText: () => ({ width: 1 }) };
            }
        }

        const key = FontCalibration.key(['Gate Font'], 0, 0);
        const fontsVersion = TextFontsVersion.current;
        const previousLogLevel = Logger.logLevel;
        vi.stubGlobal('fonts', { add: (f: unknown) => added.push(f) });
        vi.stubGlobal('FontFace', FakeFontFace);
        vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas);
        try {
            const received: IAlphaTabWorkerMessage[] = [];
            let handler: ((e: MessageEvent<IAlphaTabWorkerMessage>) => void) | null = null;
            const scope: IAlphaTabWorkerGlobalScope<IAlphaTabWorkerMessage> = {
                postMessage: m => received.push(m),
                addEventListener: (_, h) => {
                    handler = h;
                },
                removeEventListener: () => {}
            };
            new AlphaTabWebWorker(scope);
            const send = (message: unknown) => handler!({ data: message } as MessageEvent<IAlphaTabWorkerMessage>);

            send({ cmd: 'alphaTab.initialize', settings: JsonConverter.settingsToJsObject(settings) });
            send({ cmd: 'alphaTab.setWidth', width: 800 });
            const fonts: WorkerFontData = {
                faces: [{ family: 'Gate Font', source: new ArrayBuffer(4), descriptors: { weight: 'bold' } }],
                calibrations: [{ key, width: 42 }]
            };
            send({
                cmd: 'alphaTab.renderScore',
                scoreId: 1,
                score: JsonConverter.scoreToJsObject(score),
                trackIndexes: [0],
                fontSizes: new Map(),
                fonts,
                renderHints: undefined
            });
            send({ cmd: 'alphaTab.resizeRender' });

            expect(added.length).toBe(1);
            expect(received.length).toBe(0);
            expect(FontCalibration.expectedWidths.has(key)).toBe(false);

            finishLoad();
            await vi.waitFor(() => {
                expect(received.some(m => m.cmd === 'alphaTab.resizeRenderFinished')).toBe(true);
            });

            expect(FontCalibration.expectedWidths.get(key)).toBe(42);
            expect(TextFontsVersion.current).toBe(fontsVersion + 1);
            const renderFinished = received.findIndex(m => m.cmd === 'alphaTab.renderFinished');
            const resizeFinished = received.findIndex(m => m.cmd === 'alphaTab.resizeRenderFinished');
            expect(received.some(m => m.cmd === 'alphaTab.error')).toBe(false);
            expect(renderFinished).toBeGreaterThanOrEqual(0);
            expect(renderFinished).toBeLessThan(resizeFinished);

            // without pending registrations messages run right away again
            const count = received.length;
            send({ cmd: 'alphaTab.resizeRender' });
            expect(received.length).toBeGreaterThan(count);
        } finally {
            vi.unstubAllGlobals();
            FontCalibration.expectedWidths.delete(key);
            Logger.logLevel = previousLogLevel;
        }
    });
});
