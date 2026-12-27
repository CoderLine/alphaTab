/**@target web */
export * from '@coderline/alphatab/alphaTab.core';
import * as alphaTab from '@coderline/alphatab/alphaTab.core';

if (alphaTab.Environment.isRunningInWorker) {
    alphaTab.Environment.initializeWorker();
} else if (alphaTab.Environment.isRunningInAudioWorklet) {
    alphaTab.Environment.initializeAudioWorklet();
} else {
    alphaTab.Environment.initializeMain(
        settings => {
            if (alphaTab.Environment.webPlatform === alphaTab.WebPlatform.NodeJs) {
                throw new alphaTab.AlphaTabError(
                    alphaTab.AlphaTabErrorType.General,
                    'Workers not yet supported in Node.js'
                );
            }

            if (
                alphaTab.Environment.webPlatform === alphaTab.WebPlatform.BrowserModule ||
                alphaTab.Environment.isWebPackBundled ||
                alphaTab.Environment.isViteBundled ||
                alphaTab.Environment.isTurbopackBundled
            ) {
                alphaTab.Logger.debug('AlphaTab', 'Creating webworker');
                let workerUrl: URL | null = null;
                const webpackUrl = getWebpackWorkerUrl();
                try {
                    // Note: prevent bundlers to copy worker as asset via alphaTabUrl
                    workerUrl =
                        webpackUrl ??
                        (new alphaTab.Environment.alphaTabUrl('./alphaTab.worker.ts', import.meta.url) as URL);
                    // No browser starts a worker from another origin, and Firefox reports that only through the
                    // `error` event. A file URL is the build path of a bundler which rewrites only the standard form.
                    if (!workerUrl.protocol.startsWith('http') || workerUrl.origin === window.origin) {
                        // the standard form bundlers (webpack, Rspack, Vite, Parcel, Turbopack) turn into a worker entry
                        return new Worker(new URL('./alphaTab.worker.ts', import.meta.url), {
                            type: 'module'
                        });
                    }
                } catch (e) {
                    alphaTab.Logger.debug('AlphaTab', 'ESM webworker construction with direct URL failed', e);
                    // continue with fallbacks
                }

                // fallback to blob worker with ESM URL, or the configured one where the module has no URL
                try {
                    if (!workerUrl) {
                        if (!settings.core.scriptFile) {
                            throw new Error('Could not detect alphaTab script file');
                        }
                        workerUrl = new URL(settings.core.scriptFile, document.baseURI);
                    }
                    const url = JSON.stringify(workerUrl);
                    // webpack's classic scripts find their other chunks next to `location`, relative addresses included
                    const script: string = webpackUrl
                        ? `Object.defineProperty(self,'location',{value:new URL(${url})});importScripts=(load=>(...urls)=>load(...urls.map(u=>new URL(u,location))))(importScripts);importScripts(${url})`
                        : `import ${url}`;
                    const blob: Blob = new Blob([script], {
                        type: 'application/javascript'
                    });
                    return new Worker(URL.createObjectURL(blob), {
                        type: webpackUrl ? 'classic' : 'module'
                    });
                } catch (e) {
                    alphaTab.Logger.debug(
                        'AlphaTab',
                        'ESM webworker construction with blob import failed',
                        workerUrl,
                        e
                    );
                }
            }

            // classical browser entry point
            if (!settings.core.scriptFile) {
                throw new alphaTab.AlphaTabError(
                    alphaTab.AlphaTabErrorType.General,
                    'Could not detect alphaTab script file, cannot initialize renderer'
                );
            }

            // inside a blob worker, relative URLs have no base
            const scriptUrl = new URL(settings.core.scriptFile, document.baseURI);
            // a file URL has no origin to compare, browsers return 'null' or 'file://'
            if (scriptUrl.protocol.startsWith('http') && scriptUrl.origin === window.origin) {
                alphaTab.Logger.debug('AlphaTab', 'Creating worker');
                return new Worker(scriptUrl);
            }

            alphaTab.Logger.debug('AlphaTab', 'Creating Blob worker');
            const script: string = `importScripts(${JSON.stringify(scriptUrl)})`;
            const blob: Blob = new Blob([script], {
                type: 'application/javascript'
            });
            return new Worker(URL.createObjectURL(blob));
        },

        // async: a missing script file has to reject like a failed download, so the player falls back
        async (context, settings) => {
            if (alphaTab.Environment.webPlatform === alphaTab.WebPlatform.NodeJs) {
                throw new alphaTab.AlphaTabError(
                    alphaTab.AlphaTabErrorType.General,
                    'Audio Worklets not yet supported in Node.js'
                );
            }

            // Turbopack bundles workers but not worklets: there the worklet loads from core.scriptFile.
            if (
                alphaTab.Environment.webPlatform === alphaTab.WebPlatform.BrowserModule ||
                alphaTab.Environment.isWebPackBundled ||
                alphaTab.Environment.isViteBundled
            ) {
                alphaTab.Logger.debug('AlphaTab', 'Creating Module worklet');
                // Bundlers create the worklet entry from the `*alphaTabWorklet.addModule()` syntax
                // (configured by @coderline/alphatab-webpack, or by the user); the binding name is
                // that contract, and the destructuring keeps it through Rolldown's inlining.
                const { audioWorklet: alphaTabWorklet } = createWorkletContext(context);
                return alphaTabWorklet.addModule(new URL('./alphaTab.worklet.ts', import.meta.url));
            }

            if (!settings.core.scriptFile) {
                throw new alphaTab.AlphaTabError(
                    alphaTab.AlphaTabErrorType.General,
                    'Could not detect alphaTab script file, cannot initialize audio worklet'
                );
            }

            alphaTab.Logger.debug('AlphaTab', 'Creating Script worklet');
            return context.audioWorklet.addModule(settings.core.scriptFile);
        }
    );
}

// The address of the worker script in a webpack build (provided by @coderline/alphatab-webpack).
function getWebpackWorkerUrl(): URL | null {
    // @ts-expect-error
    if (typeof __webpack_require__ === 'function' && typeof __webpack_require__.atwu === 'function') {
        // @ts-expect-error
        return new URL(__webpack_require__.atwu(), document.baseURI);
    }
    return null;
}

// The `audioWorklet` of an AudioContext, with `addModule` preloading the bundler chunks a
// worklet entry needs (see addAudioWorkletModule).
function createWorkletContext(context: AudioContext) {
    return {
        audioWorklet: {
            addModule: (moduleUrl: URL | string) => addAudioWorkletModule(context, moduleUrl)
        }
    };
}

/**
 * Loads an alphaTab worklet module. With webpack-style classic chunk output, the worklet entry
 * needs the chunks it shares with the page (alphaTab's core) in its scope first; the bundler
 * runtime lists them via `__webpack_require__.atwm` (provided by @coderline/alphatab-webpack).
 * An AudioWorkletGlobalScope has no `self`, `location` or `importScripts`, which those chunks
 * expect, so a shim module provides them before the chunks are added.
 */
async function addAudioWorkletModule(context: AudioContext, moduleUrl: URL | string): Promise<void> {
    let preload: string[] = [];
    try {
        // @ts-expect-error
        if (typeof __webpack_require__ === 'function' && typeof __webpack_require__.atwm === 'function') {
            // @ts-expect-error
            preload = __webpack_require__.atwm(String(moduleUrl));
        }
    } catch {
        // not bundled with webpack-style chunks
    }

    if (preload.length > 0) {
        const shim = [
            'globalThis.self = globalThis.self || globalThis;',
            `globalThis.location = ${JSON.stringify(document.baseURI)};`,
            'globalThis.importScripts = () => { throw new Error("importScripts is not available in an AudioWorkletGlobalScope"); };'
        ].join('\n');
        await context.audioWorklet.addModule(
            URL.createObjectURL(new Blob([shim], { type: 'application/javascript' }))
        );
        for (const chunkUrl of preload) {
            await context.audioWorklet.addModule(chunkUrl);
        }
    }

    await context.audioWorklet.addModule(moduleUrl);
    if (preload.length > 0) {
        // The bundler runtime registers the processor in a promise callback, which WebKit does not await.
        // Adding the entry again does not run it twice, but resolves only after that callback.
        await context.audioWorklet.addModule(moduleUrl);
    }
}
