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
import { WebFontCollector, type WorkerFontFace } from '@coderline/alphatab/platform/javascript/WebFontCollector';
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

    function fontsOf(posted: Posted[]): (WorkerFontFace[] | null)[] {
        const fonts: (WorkerFontFace[] | null)[] = [];
        for (const p of posted) {
            if (p.message.cmd === 'alphaTab.renderScore') {
                fonts.push(p.message.fonts ?? null);
            }
        }
        return fonts;
    }

    async function collectRegisteredFont(family: string): Promise<WebFontCollector> {
        WebFontCollector.registerFontFace(family, new Uint8Array([1, 2, 3]));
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
        await collector.collect([family]);
        return collector;
    }

    it('sends-each-font-once-per-worker', async () => {
        const settings = new Settings();
        settings.core.logLevel = LogLevel.None;
        const score = ScoreLoader.loadAlphaTex('C4 D4 E4 F4', settings);

        const collector = await collectRegisteredFont('Transport Font');

        const posted: Posted[] = [];
        const renderer = createRenderer(settings, posted);
        renderer.fontCollector = collector;
        renderer.renderScore(score, [0]);
        renderer.renderScore(null, null);
        renderer.renderScore(score, [0]);

        const fonts = fontsOf(posted);
        expect(fonts.length).toBe(3);
        expect(fonts[0]!.map(f => f.family)).toEqual(['Transport Font']);
        expect(fonts[1]).toBeNull();
        expect(fonts[2]).toBeNull();
        // the font data is copied, only the score buffer is transferred
        const first = posted.find(p => p.message.cmd === 'alphaTab.renderScore')!;
        expect(first.transfer).toEqual([(first.message as { score: Uint8Array }).score.buffer]);

        const otherPosted: Posted[] = [];
        const other = createRenderer(settings, otherPosted);
        other.fontCollector = collector;
        other.renderScore(score, [0]);
        expect(fontsOf(otherPosted)[0]!.length).toBe(1);
    });

    it('sends-the-fonts-with-the-first-score', async () => {
        const settings = new Settings();
        settings.core.logLevel = LogLevel.None;
        const score = ScoreLoader.loadAlphaTex('C4 D4 E4 F4', settings);

        const collector = await collectRegisteredFont('Waiting Font');

        const posted: Posted[] = [];
        const renderer = createRenderer(settings, posted);
        renderer.fontCollector = collector;
        renderer.renderScore(null, null);
        renderer.renderScore(score, [0]);

        const fonts = fontsOf(posted);
        expect(fonts.length).toBe(2);
        expect(fonts[0]).toBeNull();
        expect(fonts[1]!.map(f => f.family)).toEqual(['Waiting Font']);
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
            const fonts: WorkerFontFace[] = [
                { family: 'Gate Font', source: new ArrayBuffer(4), descriptors: { weight: 'bold' } }
            ];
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
            expect(TextFontsVersion.current).toBe(fontsVersion);

            finishLoad();
            await vi.waitFor(() => {
                expect(received.some(m => m.cmd === 'alphaTab.resizeRenderFinished')).toBe(true);
            });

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
            Logger.logLevel = previousLogLevel;
        }
    });
});
