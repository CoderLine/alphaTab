/**
 * Which address the web entry module starts its workers from. Uses stubbed browser globals, so web-only.
 *
 * @target web
 */

import '@coderline/alphatab/alphaTab.main';
import { Environment } from '@coderline/alphatab/Environment';
import { WebPlatform } from '@coderline/alphatab/platform/javascript/WebPlatform';
import { WebWorkerFactories } from '@coderline/alphatab/platform/javascript/WebWorkerFactories';
import { Settings } from '@coderline/alphatab/Settings';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeWorker extends EventTarget {
    public static created: { url: string; type: string | undefined }[] = [];

    public constructor(url: URL | string, options?: WorkerOptions) {
        super();
        FakeWorker.created.push({ url: String(url), type: options?.type });
    }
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
        WebWorkerFactories.createAlphaTabWebWorker(settings);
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
        WebWorkerFactories.createAlphaTabWebWorker(new Settings());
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
});
