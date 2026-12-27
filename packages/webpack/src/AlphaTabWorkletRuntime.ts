import type * as webpackTypes from 'webpack';

/**
 * Matches the entry module of alphaTab's audio worklet (dist or TypeScript sources).
 */
const workletEntryPattern = /[\\/]alphaTab\.worklet\.(m?js|ts)$/;

/**
 * Matches the entry module of alphaTab's web worker (dist or TypeScript sources).
 */
const workerEntryPattern = /[\\/]alphaTab\.worker(\.min)?\.(m?js|ts)$/;

function isWorkletEntryChunk(compilation: webpackTypes.Compilation, chunk: webpackTypes.Chunk): boolean {
    return isEntryChunk(compilation, chunk, workletEntryPattern);
}

function isEntryChunk(compilation: webpackTypes.Compilation, chunk: webpackTypes.Chunk, pattern: RegExp): boolean {
    for (const module of compilation.chunkGraph.getChunkEntryModulesIterable(chunk)) {
        const name = module.nameForCondition?.();
        if (name && pattern.test(name)) {
            return true;
        }
    }
    return false;
}

function chunkFileName(compilation: webpackTypes.Compilation, chunk: webpackTypes.Chunk): string {
    const output = compilation.outputOptions;
    const template = chunk.filenameTemplate || (chunk.canBeInitial() ? output.filename : output.chunkFilename);
    return compilation.getPath(template as string, { chunk, contentHashType: 'javascript' });
}

/**
 * Makes alphaTab's audio worklet entry load the chunks it shares with the page, and tells the page the address of
 * alphaTab's web worker.
 *
 * An AudioWorkletGlobalScope cannot load scripts on its own, so the page adds them before the
 * worklet entry (alphaTab's `addAudioWorkletModule`). Contract with alphaTab:
 * - every runtime except the worklet's gets `__webpack_require__.atwm(workletUrl)`, returning the
 *   URLs of the chunks the worklet entry depends on, resolved against the worklet URL (an empty array
 *   for any other URL);
 * - the worklet runtime installs the chunks pushed to the chunk loading global before it started;
 * - with classic scripts as output, `__webpack_require__.atwu()` returns the URL of the worker entry, which alphaTab
 *   starts from a blob when it is on another origin.
 *
 * Only APIs present in both webpack and Rspack are used.
 * @internal
 */
export function registerWorkletRuntime(pluginName: string, compiler: webpackTypes.Compiler) {
    const { RuntimeModule, RuntimeGlobals } = compiler.webpack;

    class WorkletChunkMapRuntimeModule extends RuntimeModule {
        constructor() {
            super('alphaTab audio worklet chunk map', RuntimeModule.STAGE_NORMAL);
            // the generated map contains the content hashes of other chunks
            this.dependentHash = true;
        }

        override generate(): string {
            const compilation = this.compilation!;
            const map: Record<string, string[]> = {};
            for (const chunk of compilation.chunks) {
                if (isWorkletEntryChunk(compilation, chunk)) {
                    map[String(chunk.id)] = Array.from(
                        compilation.chunkGraph.getChunkEntryDependentChunksIterable(chunk),
                        c => chunkFileName(compilation, c)
                    );
                }
            }

            const lines = [
                `${RuntimeGlobals.require}.atwm = function (url) {`,
                `    var map = ${JSON.stringify(map)};`,
                '    for (var id in map) {',
                `        var file = ${RuntimeGlobals.getChunkScriptFilename}(id);`,
                '        var base = url.length - file.length;',
                "        if (base >= 0 && url.endsWith(file) && (base === 0 || url[base - 1] === '/')) {",
                '            return map[id].map(function (f) { return url.slice(0, base) + f; });',
                '        }',
                '    }',
                '    return [];',
                '};'
            ];
            const worker = Array.from(compilation.chunks).find(c => isEntryChunk(compilation, c, workerEntryPattern));
            if (worker && !compilation.outputOptions.module) {
                // the runtime of the page has both globals, its `new Worker(...)` uses them
                const publicPath = compilation.outputOptions.workerPublicPath;
                const base = publicPath ? JSON.stringify(publicPath) : RuntimeGlobals.publicPath;
                const file = `${RuntimeGlobals.getChunkScriptFilename}(${JSON.stringify(worker.id)})`;
                lines.push(`${RuntimeGlobals.require}.atwu = function () { return ${base} + ${file}; };`);
            }
            return lines.join('\n');
        }
    }

    class WorkletChunkInstallRuntimeModule extends RuntimeModule {
        constructor() {
            // after the chunk loading runtime replaced the `push` of the chunk loading global
            super('alphaTab audio worklet chunk install', RuntimeModule.STAGE_TRIGGER);
        }

        override generate(): string {
            const output = this.compilation!.outputOptions;
            const global = `${output.globalObject || 'self'}[${JSON.stringify(output.chunkLoadingGlobal)}]`;
            // The global object (`self` by default) exists only when alphaTab added its worker-scope
            // shim, which it does only for worklets with chunks to preload.
            return [
                "if (typeof AudioWorkletGlobalScope !== 'undefined') {",
                '    var preloaded;',
                `    try { preloaded = ${global}; } catch (e) {}`,
                '    if (Array.isArray(preloaded)) {',
                '        preloaded.slice().forEach(function (data) { preloaded.push(data); });',
                '    }',
                '}'
            ].join('\n');
        }
    }

    compiler.hooks.thisCompilation.tap(pluginName, compilation => {
        if (compiler.webpack.dependencies?.WorkerAndWorkletPlugin) {
            compilation.hooks.succeedModule.tap(pluginName, module => {
                for (const block of module.blocks) {
                    // Entries added for every worker, like the client of webpack-dev-server, cannot run in a worklet.
                    const entry = block.dependencies.find(d =>
                        workletEntryPattern.test((d as webpackTypes.dependencies.ModuleDependency).request)
                    );
                    if (entry) {
                        block.dependencies = [entry];
                    }
                }
            });
        }
        compilation.hooks.additionalTreeRuntimeRequirements.tap(pluginName, (chunk, runtimeRequirements) => {
            if (isWorkletEntryChunk(compilation, chunk)) {
                compilation.addRuntimeModule(chunk, new WorkletChunkInstallRuntimeModule());
                return;
            }

            // Decided per runtime: `executeModule` (used by loaders and builders at build time)
            // runs this hook for temporary chunks before the real chunk graph exists.
            const hasEntry = Array.from(compilation.chunks).some(
                c => isWorkletEntryChunk(compilation, c) || isEntryChunk(compilation, c, workerEntryPattern)
            );
            if (hasEntry) {
                compilation.addRuntimeModule(chunk, new WorkletChunkMapRuntimeModule());
                runtimeRequirements.add(RuntimeGlobals.getChunkScriptFilename);
            }
        });
    });
}
