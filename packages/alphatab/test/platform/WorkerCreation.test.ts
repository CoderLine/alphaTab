/**
 * Which address the web entry module starts its workers from, how it loads the audio worklet, and what the API
 * object reports about a worker that does not start. Uses stubbed browser globals, so web-only.
 *
 * @target web
 */

import '@coderline/alphatab/alphaTab.main';
import { AlphaTabError } from '@coderline/alphatab/AlphaTabError';
import { Environment } from '@coderline/alphatab/Environment';
import { BrowserPlatformFacade } from '@coderline/alphatab/platform/javascript/BrowserPlatformFacade';
import { WebPlatform } from '@coderline/alphatab/platform/javascript/WebPlatform';
import { WebWorkerFactories } from '@coderline/alphatab/platform/javascript/WebWorkerFactories';
import { Settings } from '@coderline/alphatab/Settings';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeWorker extends EventTarget {
    public static created: { url: string; type: string | undefined; worker: FakeWorker }[] = [];

    public constructor(url: URL | string, options?: WorkerOptions) {
        super();
        FakeWorker.created.push({ url: String(url), type: options?.type, worker: this });
    }

    public postMessage(): void {}

    public terminate(): void {}
}

function setPlatform(platform: WebPlatform): void {
    (Environment as unknown as { webPlatform: WebPlatform }).webPlatform = platform;
}

/** The address the created worker runs: its own, or the one a blob worker loads with the given statement. */
async function workerScript(): Promise<string> {
    expect(FakeWorker.created).toHaveLength(1);
    const url = FakeWorker.created[0].url;
    return url.startsWith('blob:') ? await (await fetch(url)).text() : url;
}

describe('WorkerCreation', () => {
    const originalPlatform = Environment.webPlatform;

    beforeEach(() => {
        FakeWorker.created = [];
        vi.stubGlobal('Worker', FakeWorker);
        vi.stubGlobal('window', { origin: 'https://page.example' });
        vi.stubGlobal('document', { baseURI: 'https://page.example/scores/index.html' });
    });

    afterEach(() => {
        setPlatform(originalPlatform);
        vi.unstubAllGlobals();
    });

    async function classicWorkerScript(scriptFile: string): Promise<string> {
        setPlatform(WebPlatform.Browser);
        const settings = new Settings();
        settings.core.scriptFile = scriptFile;
        WebWorkerFactories.createAlphaTabWebWorker(settings, () => {});
        expect(FakeWorker.created[0].type).toBeUndefined();
        return await workerScript();
    }

    it('classic script of the page origin runs without a blob', async () => {
        expect(await classicWorkerScript('https://page.example/dist/alphaTab.js')).toBe(
            'https://page.example/dist/alphaTab.js'
        );
    });

    it('relative script file resolves against the page', async () => {
        expect(await classicWorkerScript('../dist/alphaTab.js')).toBe('https://page.example/dist/alphaTab.js');
    });

    it('classic script of another origin runs in a blob', async () => {
        expect(await classicWorkerScript('https://cdn.example/alphaTab.js')).toBe(
            'importScripts("https://cdn.example/alphaTab.js")'
        );
    });

    it('classic script of a file page runs in a blob', async () => {
        vi.stubGlobal('window', { origin: 'null' });
        vi.stubGlobal('document', { baseURI: 'file:///app/index.html' });
        expect(await classicWorkerScript('alphaTab.js')).toBe('importScripts("file:///app/alphaTab.js")');
    });

    /** Creates the worker of the ES module as if the module was served from `moduleUrl`. */
    async function moduleWorkerScript(moduleUrl: string): Promise<string> {
        setPlatform(WebPlatform.BrowserModule);
        const fileUrl = URL;
        vi.stubGlobal(
            'URL',
            class extends fileUrl {
                public constructor(url: string, base?: string | URL) {
                    super(url, base === undefined ? undefined : moduleUrl);
                }

                // Chromium has 'file://', other browsers have 'null' for file URLs
                public override get origin(): string {
                    return this.protocol === 'file:' ? 'file://' : super.origin;
                }
            }
        );
        WebWorkerFactories.createAlphaTabWebWorker(new Settings(), () => {});
        expect(FakeWorker.created[0].type).toBe('module');
        return await workerScript();
    }

    it('module of the page origin runs without a blob', async () => {
        expect(await moduleWorkerScript('https://page.example/dist/alphaTab.mjs')).toBe(
            'https://page.example/dist/alphaTab.worker.ts'
        );
    });

    it('module of another origin runs in a blob', async () => {
        expect(await moduleWorkerScript('https://cdn.example/alphaTab.mjs')).toBe(
            'import "https://cdn.example/alphaTab.worker.ts"'
        );
    });

    it('module bundled with a file URL uses the address of the bundler', async () => {
        expect(await moduleWorkerScript('file:///project/alphaTab.mjs')).toBe('file:///project/alphaTab.worker.ts');
    });

    /** Provides the address of the worker script like the runtime of a webpack build. */
    function stubWebpackWorkerUrl(url: string): void {
        vi.stubGlobal(
            '__webpack_require__',
            Object.assign(() => {}, { atwu: () => url })
        );
    }

    it('webpack worker of the page origin runs without a blob', async () => {
        setPlatform(WebPlatform.BrowserModule);
        stubWebpackWorkerUrl('../assets/736.js');
        WebWorkerFactories.createAlphaTabWebWorker(new Settings(), () => {});
        expect(FakeWorker.created[0].type).toBe('module');
        expect(FakeWorker.created[0].url).not.toMatch(/^blob:/);
    });

    it('webpack worker of another origin runs as classic script in a blob', async () => {
        setPlatform(WebPlatform.BrowserModule);
        stubWebpackWorkerUrl('https://cdn.example/assets/736.js');
        WebWorkerFactories.createAlphaTabWebWorker(new Settings(), () => {});
        expect(FakeWorker.created[0].type).toBe('classic');
        expect(await workerScript()).toBe(
            `Object.defineProperty(self,'location',{value:new URL("https://cdn.example/assets/736.js")});importScripts=(load=>(...urls)=>load(...urls.map(u=>new URL(u,location))))(importScripts);importScripts("https://cdn.example/assets/736.js")`
        );
    });

    /**
     * Loads the audio worklet of a webpack build whose entry shares `chunks` with the page. Like in WebKit, the entry
     * registers its processor in a task after `addModule` resolved, and the next `addModule` waits for that task.
     */
    async function loadWebpackWorklet(chunks: string[]): Promise<{ added: string[]; registered: boolean }> {
        setPlatform(WebPlatform.BrowserModule);
        vi.stubGlobal(
            '__webpack_require__',
            Object.assign(() => {}, { atwm: () => chunks })
        );
        const result = { added: [] as string[], registered: false };
        let entryStart = Promise.resolve();
        const audioWorklet = {
            addModule: async (url: URL | string) => {
                await entryStart;
                const name = String(url).replace(/^.*\//, '');
                result.added.push(String(url).startsWith('blob:') ? 'shim' : name);
                if (name === 'alphaTab.worklet.ts') {
                    entryStart = new Promise(resolve => {
                        setTimeout(() => {
                            result.registered = true;
                            resolve();
                        });
                    });
                }
            }
        };
        await WebWorkerFactories.createAlphaSynthAudioWorklet(
            { audioWorklet } as unknown as AudioContext,
            new Settings()
        );
        return { added: [...result.added], registered: result.registered };
    }

    it('webpack worklet with shared chunks has registered its processor when it is loaded', async () => {
        const { added, registered } = await loadWebpackWorklet(['711.js']);
        expect(registered).toBe(true);
        expect(added).toEqual(['shim', '711.js', 'alphaTab.worklet.ts', 'alphaTab.worklet.ts']);
    });

    it('webpack worklet without shared chunks is added once', async () => {
        const { added } = await loadWebpackWorklet([]);
        expect(added).toEqual(['alphaTab.worklet.ts']);
    });

    /** The errors of an API object whose renderer, player and exporter start their workers. */
    function startWorkers(): Error[] {
        setPlatform(WebPlatform.Browser);
        vi.stubGlobal('window', { origin: 'https://page.example', AudioContext: {}, setInterval: () => 1 });
        const settings = new Settings();
        settings.core.scriptFile = '/missing/alphaTab.js';
        const errors: Error[] = [];
        const facade = Object.create(BrowserPlatformFacade.prototype) as BrowserPlatformFacade;
        (facade as unknown as Record<string, unknown>)._api = {
            settings: settings,
            surface: { renderScale: 1 },
            onError: (e: Error) => errors.push(e)
        };
        facade.createWorkerRenderer();
        facade.createWorkerAudioExporter(null);
        return errors;
    }

    it('worker that does not start raises the error event of the API once', () => {
        const errors = startWorkers();
        expect(FakeWorker.created.map(w => w.url)).toEqual([
            'https://page.example/missing/alphaTab.js',
            'https://page.example/missing/alphaTab.js'
        ]);
        for (const { worker } of FakeWorker.created) {
            worker.dispatchEvent(new Event('error'));
            worker.dispatchEvent(new Event('error'));
        }
        expect(errors).toHaveLength(2);
        expect(errors[0]).toBeInstanceOf(AlphaTabError);
        expect(errors[0].message).toContain("'alphaTab Renderer' did not start.");
        expect(errors[1].message).toContain("'alphaSynth Worker' did not start.");
        for (const error of errors) {
            expect(error.message).toContain('core.scriptFile');
            expect(error.message).toContain('Content Security Policy');
        }
    });

    it('error message of the browser is part of the reported error', () => {
        const errors = startWorkers();
        FakeWorker.created[0].worker.dispatchEvent(Object.assign(new Event('error'), { message: 'NetworkError' }));
        expect(errors[0].message).toContain('did not start (NetworkError).');
    });

    it('error of a started worker is left to its messages', () => {
        const errors = startWorkers();
        const worker = FakeWorker.created[1].worker;
        worker.dispatchEvent(Object.assign(new Event('message'), { data: { cmd: 'alphasynth.ready' } }));
        worker.dispatchEvent(new Event('error'));
        expect(errors).toHaveLength(0);
    });
});
