import fs from 'node:fs';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import { cwd } from 'node:process';
import url from 'node:url';
import MagicString from 'magic-string';
import { defineConfig, type LibraryOptions, type MinifyOptions, type Plugin, type Rollup, type UserConfig } from 'vite';
import { bundleDts, type DtsBundle } from './dtsBundler';
import { buildTsconfigAliases } from './tsconfig-aliases';
import { createApiDtsFiles } from './typescript';
import { emitDtsPlugin } from './vite.plugin.emit-dts';
import min from './vite.plugin.min';
import { stripProfilingPlugin } from './vite.plugin.strip-profiling';
import { elementStyleUsingPlugin } from './vite.plugin.transform';
import { intermediateDeclarationDir, intermediateDeclarationPath } from './workspace';

const minifyOptions: MinifyOptions = {
    mangleProps: {
        include: /^_/,
        // enum members that would start with a digit carry a `_` prefix and are public, like `Ottavia._8va`
        exclude: /^_\d/
    },
    codegen: {
        legalComments: 'inline'
    }
};

const __dirname = url.fileURLToPath(new URL('.', import.meta.url));

let repositoryRoot = __dirname;
while (!fs.existsSync(path.resolve(repositoryRoot, '.git'))) {
    const parent = path.resolve(repositoryRoot, '..');
    if (parent === repositoryRoot) {
        throw new Error('Could not find repository root');
    }
    repositoryRoot = parent;
}

// In a linked worktree `.git` is a file pointing at the worktree's git directory.
function resolveGitDir(): string {
    const dotGit = path.resolve(repositoryRoot, '.git');
    if (fs.existsSync(dotGit) && fs.statSync(dotGit).isFile()) {
        const match = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(dotGit, 'utf8'));
        if (match) {
            return path.resolve(repositoryRoot, match[1].trim());
        }
    }
    return dotGit;
}

function getGitBranch(): string {
    const filepath = path.resolve(resolveGitDir(), 'HEAD');
    if (!fs.existsSync(filepath)) {
        throw new Error(`${filepath} does not exist`);
    }
    const buf = fs.readFileSync(filepath);
    const match = /ref: refs\/heads\/([^\n]+)/.exec(buf.toString());
    return match ? match[1] : '';
}

/**
 * Fills the placeholders of a `LICENSE.header` template: `<%= pkg.version %>`, `<%= data.branch %>`,
 * `<%= data.build %>` and `<%= moment().format('YYYY') %>`.
 */
function fillLicenseHeader(template: string, version: string): string {
    const values: Record<string, string> = {
        'pkg.version': version,
        'data.branch': getGitBranch(),
        'data.build': String(process.env.GITHUB_RUN_NUMBER || 0),
        "moment().format('YYYY')": String(new Date().getFullYear())
    };
    return template.replace(/<%=\s*(.+?)\s*%>/g, (placeholder, expression: string) => {
        if (!(expression in values)) {
            throw new Error(`Unknown placeholder ${placeholder} in LICENSE.header`);
        }
        return values[expression];
    });
}

/**
 * Starts every output chunk with the `LICENSE.header` of the package in the working directory,
 * as a `/*!` comment that minifiers keep.
 */
export function licenseHeaderPlugin(): Plugin {
    let banner: string | undefined;
    const createBanner = () => {
        const projectDir = process.cwd();
        const pkg = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf8'));
        const text = fillLicenseHeader(fs.readFileSync(path.join(projectDir, 'LICENSE.header'), 'utf8'), pkg.version);
        const lines = text
            .trim()
            .split('\n')
            .map(line => (line ? ` * ${line.trim()}` : ' *'));
        return ['/*!', ...lines, ' */', '', ''].join('\n');
    };
    return {
        name: 'alphatab:license-header',
        renderChunk(code, _chunk, options) {
            banner ??= createBanner();
            const ms = new MagicString(code);
            ms.prepend(banner);
            return {
                code: ms.toString(),
                map: options.sourcemap === false ? undefined : ms.generateMap({ hires: true })
            };
        }
    };
}

interface PackageDependencies {
    name: string;
    /** The dependencies, peer dependencies and optional dependencies. */
    dependencies: string[];
}

function readPackageDependencies(projectDir: string): PackageDependencies {
    const pkg = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf8'));
    return {
        name: pkg.name,
        dependencies: [
            ...Object.keys(pkg.dependencies ?? {}),
            ...Object.keys(pkg.peerDependencies ?? {}),
            ...Object.keys(pkg.optionalDependencies ?? {})
        ]
    };
}

/** The package an import specifier like `@scope/pkg/sub` or `pkg/sub` refers to. */
function packageName(specifier: string): string {
    return specifier.startsWith('@') ? specifier.split('/', 2).join('/') : specifier.split('/', 1)[0];
}

/**
 * Fails the build when an output chunk statically imports a package that the package.json in `projectDir`
 * does not declare as a dependency, peer dependency or optional dependency. Dynamic imports are not checked,
 * they may load optional modules.
 */
export function declaredDependenciesPlugin(projectDir: string): Plugin {
    const pkg = readPackageDependencies(projectDir);
    const declared = new Set<string>([pkg.name, ...pkg.dependencies]);
    return {
        name: 'alphatab:declared-dependencies',
        generateBundle(_options, bundle) {
            for (const chunk of Object.values(bundle)) {
                if (chunk.type !== 'chunk') {
                    continue;
                }
                for (const id of chunk.imports) {
                    if (id in bundle || id.startsWith('.') || path.isAbsolute(id) || isBuiltin(id)) {
                        continue;
                    }
                    const name = packageName(id);
                    if (!declared.has(name)) {
                        this.error(`${chunk.fileName} imports '${id}', but ${pkg.name} does not declare '${name}'`);
                    }
                }
            }
        }
    };
}

export function defineEsmAndCommonJsConfig(entry: string) {
    return defineConfig(({ mode }) => {
        const config = defaultBuildUserConfig();

        const libName = path.parse(entry).name;

        switch (mode) {
            case 'cjs':
                commonjs(config, __dirname, libName, entry);
                break;
            // case 'esm':
            default:
                esm(config, __dirname, libName, entry);
                break;
        }

        return config;
    });
}

export function defaultBuildUserConfig(projectDir: string = process.cwd()): UserConfig {
    return {
        plugins: [
            licenseHeaderPlugin(),
            elementStyleUsingPlugin(),
            stripProfilingPlugin({ enabled: false }),
            declaredDependenciesPlugin(projectDir)
        ],
        resolve: {
            tsconfigPaths: true,
            alias: buildTsconfigAliases(projectDir)
        },
        oxc: {
            // skip pre-built `.js` and `.d.ts` chunks; oxc only needs the TS sources.
            exclude: [/\.js$/, /\.d\.[cm]?ts$/]
        },
        build: {
            emptyOutDir: false,
            lib: {
                entry: {}
            },
            minify: false,
            rollupOptions: {
                external: [
                    'jQuery',
                    'vite',
                    'rollup',
                    /node:\w+/,
                    'child_process',
                    'fs',
                    'path',
                    'url',
                    'os',
                    'crypto',
                    'net',
                    /^vscode/
                ],
                output: [],
                onLog(level, log, handler) {
                    switch (log.code) {
                        case 'CIRCULAR_DEPENDENCY': // ignore circular dependency warnings
                        case 'EMPTY_BUNDLE': // ignore empty bundles
                        case 'EMPTY_IMPORT_META': // rolldown's automatic `{}` substitution in non-ESM
                            return;
                    }
                    handler(level, log);
                }
            }
        }
    };
}

export interface DtsRegistration {
    /**
     * Predicate that returns `false` for ESM entry chunks whose bundled `.d.ts`
     * should NOT be emitted (internal split-build entries that are not part of
     * the public type surface but still ship as JS chunks).
     */
    shouldEmitForChunk?: (chunk: Rollup.OutputChunk) => boolean;
    /** Override the tsconfig used for declaration emission. */
    tsconfigPath?: string;
    /**
     * Modules whose declarations the bundled `.d.ts` imports instead of inlining. Needed for sibling
     * packages that the tsconfig path aliases resolve to source; packages from node_modules stay imports anyway.
     */
    externalTypes?: (string | RegExp)[];
}

/**
 * Wires the DTS pipeline:
 * - {@link emitDtsPlugin} emits the per-source `.d.ts` under `dist/types/`.
 * - An output-side `writeBundle` plugin bundles the declarations of each ESM entry chunk
 *   into the published `dist/<name>.d.ts` with {@link bundleDts}.
 */
export function addDts(config: UserConfig, projectDir: string, options: DtsRegistration = {}) {
    const tsconfigPath = options.tsconfigPath ?? path.resolve(projectDir, 'tsconfig.json');
    const declarationDir = path.resolve(projectDir, 'dist/types');
    const shouldEmitForChunk = options.shouldEmitForChunk ?? (() => true);

    config.plugins!.push(emitDtsPlugin({ projectDir, tsconfigPath, declarationDir: 'dist/types' }));

    const output = config.build!.rollupOptions!.output as Rollup.OutputOptions[];
    const ensureBundlingPlugin = (o: Rollup.OutputOptions) => {
        o.plugins ??= [];
        (o.plugins as Rollup.Plugin[]).push({
            name: 'alphatab:bundle-dts',
            async writeBundle(opts, bundle) {
                const bundles: DtsBundle[] = [];
                for (const fileName of Object.keys(bundle)) {
                    const chunk = bundle[fileName];
                    if (
                        chunk.type !== 'chunk' ||
                        !chunk.isEntry ||
                        !fileName.endsWith('.mjs') ||
                        !shouldEmitForChunk(chunk)
                    ) {
                        continue;
                    }
                    const entry = intermediateDeclarationPath(declarationDir, chunk.facadeModuleId!);
                    if (!fs.existsSync(entry)) {
                        this.error(`Could not find intermediate d.ts at ${entry}`);
                    }
                    bundles.push({ entry, outFile: path.resolve(opts.dir!, fileName.replace(/\.mjs$/, '.d.ts')) });
                }
                bundleDts(bundles, { tsconfigPath, externalTypes: options.externalTypes });
            }
        });
    };

    for (const o of output) {
        if (o.format === 'es' || o.format === 'esm') {
            ensureBundlingPlugin(o);
        }
    }
}

export function umd(config: UserConfig, projectDir: string, name: string, entry: string, withMin: boolean = true) {
    const lib = config.build!.lib! as LibraryOptions;
    lib.entry = {
        [name]: path.resolve(projectDir, entry)
    };

    (config.build!.rollupOptions!.output as Rollup.OutputOptions[]).push({
        globals: {
            jQuery: 'jQuery'
        },
        dir: 'dist/',
        format: 'umd',
        name: name,
        entryFileNames: '[name].js',
        chunkFileNames: '[name].js'
    });

    if (withMin) {
        for (const output of config.build!.rollupOptions!.output as Rollup.OutputOptions[]) {
            output.plugins ??= [];
            (output.plugins as Rollup.Plugin[]).push(min(minifyOptions));
        }
    }
}

export function commonjs(config: UserConfig, projectDir: string, name: string, entry: string) {
    const lib = config.build!.lib! as LibraryOptions;
    lib.entry = {
        [name]: path.resolve(projectDir, entry)
    };
    (config.build!.rollupOptions!.output as Rollup.OutputOptions[]).push({
        globals: {
            jQuery: 'jQuery'
        },
        dir: 'dist/',
        format: 'cjs',
        name: name,
        entryFileNames: '[name].cjs'
    });
}

export interface EsmOptions {
    withMin?: boolean;
}

export function esm(config: UserConfig, projectDir: string, name: string, entry: string, options: EsmOptions = {}) {
    const { withMin = true } = options;

    const lib = config.build!.lib! as LibraryOptions;
    const libEntry = lib.entry! as Record<string, string>;
    libEntry[name] = path.resolve(projectDir, entry);

    const output = config.build!.rollupOptions!.output as Rollup.OutputOptions[];
    if (!output.some(o => o.format === 'es')) {
        output.push({
            globals: {
                jQuery: 'jQuery'
            },
            dir: 'dist/',
            format: 'es',
            entryFileNames: '[name].mjs',
            chunkFileNames: '[name].mjs'
        });
    }

    if (withMin) {
        for (const o of output) {
            o.plugins ??= [];
            (o.plugins as Rollup.Plugin[]).push(min(minifyOptions));
        }
    }
}

/**
 * Starts the given entry chunks with a `#!/usr/bin/env node` line so they can be run as package `bin` scripts.
 */
export function addHashbang(config: UserConfig, entryNames: string[]) {
    for (const o of config.build!.rollupOptions!.output as Rollup.OutputOptions[]) {
        o.plugins ??= [];
        (o.plugins as Rollup.Plugin[]).push({
            name: 'alphatab:hashbang',
            renderChunk(code, chunk) {
                if (!chunk.isEntry || !entryNames.includes(chunk.name)) {
                    return null;
                }
                const ms = new MagicString(code);
                ms.prepend('#!/usr/bin/env node\n');
                return { code: ms.toString(), map: ms.generateMap({ hires: true }).toString() };
            }
        });
    }
}

/**
 * Keeps the dependencies, peer dependencies and optional dependencies that the package.json in `projectDir`
 * declares (including their subpaths) and the Node builtins as imports instead of bundling them.
 * Builtins are imported with the `node:` prefix. Specifiers rewritten by `resolve.alias` are resolved as usual.
 */
export function packageExternalsPlugin(projectDir: string): Plugin {
    const dependencies = new Set(readPackageDependencies(projectDir).dependencies);
    return {
        name: 'alphatab:package-externals',
        apply: 'build',
        enforce: 'pre',
        resolveId(source, _importer, { isEntry }) {
            if (isEntry) {
                return null;
            }
            if (isBuiltin(source)) {
                return {
                    id: source.startsWith('node:') ? source : `node:${source}`,
                    external: true,
                    moduleSideEffects: false
                };
            }
            return dependencies.has(packageName(source)) ? { id: source, external: true } : null;
        }
    };
}

export function defineEsmCjsLibConfig(setup?: (config: UserConfig) => void) {
    return defineEsmLibConfig(config => {
        const output = config.build!.rollupOptions!.output as Rollup.OutputOptions[];

        output.push({
            dir: 'dist/',
            format: 'cjs',
            entryFileNames: '[name].cjs',
            chunkFileNames: '[name].cjs'
        });

        setup?.(config);
        return config;
    });
}

export function defineEsmLibConfig(setup?: (config: UserConfig) => void) {
    return defineConfig(() => {
        const projectDir = cwd();
        const config = defaultBuildUserConfig(projectDir);

        const lib = config.build!.lib! as LibraryOptions;
        const libEntry = lib.entry! as Record<string, string>;

        config.plugins!.push(packageExternalsPlugin(projectDir));
        for (const file of fs.globSync('src/**/*.ts')) {
            libEntry[path.relative('src', file.slice(0, file.length - path.extname(file).length))] = file;
        }

        const declarationDir = path.resolve(projectDir, 'dist/types');
        config.plugins!.push(emitDtsPlugin({ projectDir, declarationDir: 'dist/types' }));

        const esmOutput: Rollup.OutputOptions = {
            dir: 'dist/',
            format: 'es',
            entryFileNames: '[name].mjs',
            chunkFileNames: '[name].mjs',
            plugins: [
                {
                    name: 'alphatab:filter-per-file-dts',
                    async writeBundle(opts) {
                        const dtsBaseDir = intermediateDeclarationDir(declarationDir, path.resolve(projectDir, 'src'));
                        if (!fs.existsSync(dtsBaseDir)) {
                            this.error(`Expected declaration directory ${dtsBaseDir} to exist`);
                        }
                        const dtsFiles: string[] = [];
                        const collect = (dir: string) => {
                            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                                const full = path.join(dir, entry.name);
                                if (entry.isDirectory()) {
                                    collect(full);
                                } else if (entry.name.endsWith('.d.ts')) {
                                    dtsFiles.push(full);
                                }
                            }
                        };
                        collect(dtsBaseDir);

                        await createApiDtsFiles(dtsBaseDir, dtsFiles, projectDir, path.resolve(opts.dir!), {
                            error: msg => this.error(msg),
                            info: msg => this.info(msg),
                            log: msg => this.debug(msg),
                            warn: msg => this.warn(msg)
                        });
                    }
                }
            ]
        };
        const output = config.build!.rollupOptions!.output as Rollup.OutputOptions[];
        output.push(esmOutput);

        setup?.(config);
        return config;
    });
}
