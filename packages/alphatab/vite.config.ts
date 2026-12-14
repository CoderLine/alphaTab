import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import type { Class, VariableDeclaration } from '@oxc-project/types';
import MagicString from 'magic-string';
import { parseAst } from 'rolldown/parseAst';
import { defineConfig, type LibraryOptions, type Plugin, type Rollup } from 'vite';
import { addDts, defaultBuildUserConfig, esm, umd } from '../tooling/src/vite';
import { stripTracePlugin } from '../tooling/src/vite.plugin.strip-trace';

const __dirname = url.fileURLToPath(new URL('.', import.meta.url));

// ensure we have file extensions in the URL worker resolve area
const adjustScriptPathsPlugin = (min: boolean) => {
    return {
        name: 'adjust-script-paths',
        renderChunk(code) {
            const modifiedCode = new MagicString(code);
            const extension = min ? '.min.mjs' : '.mjs';
            modifiedCode.replaceAll(
                /(@coderline\/alphatab|\.)\/alphaTab\.(core|worker|worklet)(\.ts)?(['"])/g,
                `./alphaTab.$2${extension}$4`
            );

            return {
                code: modifiedCode.toString(),
                map: modifiedCode.generateMap()
            };
        }
    } satisfies Plugin;
};

// Rolldown unconditionally lowers top-level `class X { ... }` declarations to
// `var X = class { ... };` (documented as TDZ-hoisting behaviour, independent
// of `output.topLevelVar`). Downstream tooling that pattern-matches the
// published bundle on `class X` substrings — like the alphatab webpack plugin
// — depends on the declaration form, so we restore it here.
const preserveClassDeclarationsPlugin = (): Plugin => ({
    name: 'preserve-class-declarations',
    renderChunk(code) {
        const program = parseAst(code, { lang: 'js', sourceType: 'module' });
        const ms = new MagicString(code);
        let changed = false;

        for (const stmt of program.body) {
            if (stmt.type !== 'VariableDeclaration') {
                continue;
            }
            const varStmt = stmt as VariableDeclaration;
            if (varStmt.declarations.length !== 1) {
                continue;
            }
            const decl = varStmt.declarations[0];
            if (decl.id.type !== 'Identifier' || !decl.init || decl.init.type !== 'ClassExpression') {
                continue;
            }
            const classExpr = decl.init as Class;
            // skip when the inner name differs from the outer binding — that
            // would change semantics if the body self-references the inner name.
            if (classExpr.id && classExpr.id.name !== decl.id.name) {
                continue;
            }

            // drop `var <id> = ` prefix, leaving the class expression
            ms.remove(varStmt.start, classExpr.start);
            // promote to class declaration: insert the binding name after `class`
            // if it isn't already present as an inner name.
            if (!classExpr.id) {
                ms.appendLeft(classExpr.start + 'class'.length, ` ${decl.id.name}`);
            }
            // drop the trailing semicolon of the var statement
            if (code[varStmt.end - 1] === ';') {
                ms.remove(varStmt.end - 1, varStmt.end);
            }
            changed = true;
        }

        if (!changed) {
            return null;
        }
        return { code: ms.toString(), map: ms.generateMap({ hires: 'boundary' }) };
    }
});

// The worker and worklet `new URL(..., import.meta.url)` references are resolved by the bundler
// of the application consuming alphaTab; building the library must leave them as written instead
// of bundling the worker into `assets/` and inlining the worklet as a data URL.
const keepImportMetaUrlReferencesPlugin = (): Plugin => ({
    name: 'keep-import-meta-url-references',
    configResolved(resolved) {
        const handlers = new Set(['vite:worker-import-meta-url', 'vite:asset-import-meta-url']);
        const plugins = resolved.plugins as Plugin[];
        for (let i = plugins.length - 1; i >= 0; i--) {
            if (handlers.has(plugins[i].name)) {
                plugins.splice(i, 1);
            }
        }
    }
});

// The files of each source directory land flat in the target directory of the output;
// several sources may share a target as long as their file names differ.
const copyFilesPlugin = (targets: { src: string; dest: string }[]): Plugin => ({
    name: 'copy-files',
    apply: 'build',
    generateBundle() {
        const emitted = new Map<string, string>();
        for (const { src, dest } of targets) {
            const sourceDir = path.resolve(__dirname, src);
            for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
                if (entry.isFile()) {
                    const fileName = `${dest}/${entry.name}`;
                    const previous = emitted.get(fileName);
                    if (previous !== undefined) {
                        this.error(`${fileName} is copied from both ${previous} and ${src}`);
                    }
                    emitted.set(fileName, src);
                    this.emitFile({
                        type: 'asset',
                        fileName,
                        source: fs.readFileSync(path.join(sourceDir, entry.name))
                    });
                }
            }
        }
    }
});

export default defineConfig(({ mode, command }) => {
    const config = defaultBuildUserConfig(__dirname);
    if (command === 'build') {
        // Rolldown's own TypeScript transform replaces enum member reads with their values across modules
        // and drops enums nothing else references; Vite's per-file oxc transform cannot see other modules.
        // The dev server does not bundle and needs Vite's transform.
        config.oxc = false;
    }
    // Trace output exists only when running from the TypeScript sources (dev server, tests).
    config.plugins!.push(stripTracePlugin());
    if (command === 'build') {
        config.plugins!.push(keepImportMetaUrlReferencesPlugin());
    }
    config.plugins!.push(
        copyFilesPlugin([
            { src: 'font/bravura', dest: 'font' },
            { src: 'font/generaluser', dest: 'soundfont' },
            { src: 'font/sonivox', dest: 'soundfont' }
        ])
    );

    const lib = config.build!.lib! as LibraryOptions;
    lib.name = 'alphaTab';

    switch (mode) {
        case 'umd':
            umd(config, __dirname, 'alphaTab', 'src/alphaTab.main.ts', true);
            break;
        //case 'esm':
        default: {
            esm(config, __dirname, 'alphaTab', 'src/alphaTab.main.ts');

            const entry = lib.entry as Record<string, string>;
            entry['alphaTab.core'] = path.resolve(__dirname, 'src/alphaTab.core.ts');
            entry['alphaTab.worker'] = path.resolve(__dirname, 'src/alphaTab.worker.ts');
            entry['alphaTab.worklet'] = path.resolve(__dirname, 'src/alphaTab.worklet.ts');

            (config.build!.rollupOptions!.external as string[]).push('@coderline/alphatab/alphaTab.core');

            for (const output of config.build!.rollupOptions!.output as Rollup.OutputOptions[]) {
                const isMin = (output.entryFileNames as string).includes('.min');
                (output.plugins as Plugin[]).push(
                    adjustScriptPathsPlugin(isMin),
                    preserveClassDeclarationsPlugin()
                );
            }

            // alphaTab.core is an internal runtime-split JS chunk; its types
            // are already re-exported through alphaTab.main, so no separate
            // bundled `alphaTab.core.d.ts` is published.
            addDts(config, __dirname, {
                shouldEmitForChunk: chunk => !chunk.facadeModuleId!.endsWith('alphaTab.core.ts')
            });
            break;
        }
    }

    return config;
});
