import fs from 'node:fs';
import path from 'node:path';
import { isNoSubstitutionTemplateLiteral, isStringLiteral } from 'typescript/ast/is';
import type { RequestFileSystem } from 'typescript/proto';
import type { API, CompilerOptions, ModuleResolutionEntry, Program } from 'typescript/sync';

/**
 * A folder outside the transpiled project whose sources are transpiled as if they were located at
 * `projectPath` inside the project: namespaces and output paths derive from that path. Imports in
 * these sources resolve with the compiler options of `tsconfig`, the project the folder belongs to,
 * so package-local aliases such as `test/*` keep pointing into that package.
 */
export interface SourceRoot {
    /** Absolute path of the folder; every `.ts` file below it is transpiled. */
    dir: string;
    /** Path the folder takes inside the transpiled project, relative to the project directory (e.g. `src/alphaSynth/core`). */
    projectPath: string;
    /** Absolute path of the tsconfig owning `dir`. */
    tsconfig: string;
    /**
     * Whether the types of this root are internal to the emitted assembly or module, also those
     * tagged `@public`.
     */
    internal?: boolean;
    /** Whether the root contains the shared runtime. */
    isRuntime?: boolean;
    /** Whether `for` loop counters of this root are inferred as `int32` (see SYNTAX.md); `true` if omitted. */
    inferLoopCounters?: boolean;
}

/**
 * Maps source files to their location within the transpiled project, from which the transpiler
 * derives namespaces and output paths. Files of the project itself keep their path relative to the
 * project directory; files of a {@link SourceRoot} take the root's `projectPath`.
 */
export class ProjectLayout {
    public readonly projectDir: string;
    public readonly sourceRoots: readonly SourceRoot[];
    /** Whether `for` loop counters of the project's own files (outside every source root) are inferred as `int32`. */
    public readonly inferLoopCounters: boolean;

    public constructor(projectDir: string, sourceRoots: readonly SourceRoot[] = [], inferLoopCounters = true) {
        this.projectDir = path.resolve(projectDir);
        this.sourceRoots = sourceRoots.map(r => ({
            dir: path.resolve(r.dir),
            projectPath: path.normalize(r.projectPath),
            tsconfig: path.resolve(r.tsconfig),
            internal: r.internal ?? false,
            isRuntime: r.isRuntime ?? false,
            inferLoopCounters: r.inferLoopCounters ?? true
        }));
        this.inferLoopCounters = inferLoopCounters;
    }

    /** The layout of a program without additional source roots. */
    public static ofProgram(program: Program): ProjectLayout {
        const configFile = program.getCompilerOptions().configFilePath as string | undefined;
        return new ProjectLayout(configFile ? path.dirname(configFile) : program.getCurrentDirectory());
    }

    /** The source root containing `fileName`, if any. */
    public sourceRootOf(fileName: string): SourceRoot | undefined {
        const resolved = path.resolve(fileName);
        return this.sourceRoots.find(r => ProjectLayout._isInside(r.dir, resolved));
    }

    /** Whether the types declared in `fileName` are internal regardless of their visibility tags. */
    public isInternal(fileName: string): boolean {
        return this.sourceRootOf(fileName)?.internal === true;
    }

    /** Whether `fileName` belongs to the shared runtime. */
    public isRuntime(fileName: string): boolean {
        return this.sourceRootOf(fileName)?.isRuntime === true;
    }

    /** Whether `for` loop counters declared in `fileName` are inferred as `int32`. */
    public infersLoopCounters(fileName: string): boolean {
        const root = this.sourceRootOf(fileName);
        return root ? root.inferLoopCounters !== false : this.inferLoopCounters;
    }

    /** The path of `fileName` within the transpiled project, relative to the project directory. */
    public relativePath(fileName: string): string {
        const resolved = path.resolve(fileName);
        const root = this.sourceRootOf(resolved);
        if (root) {
            return path.join(root.projectPath, path.relative(root.dir, resolved));
        }
        return path.relative(this.projectDir, resolved);
    }

    /** Whether `fileName` lies in the test folder of the transpiled project. */
    public isTest(fileName: string): boolean {
        return this.relativePath(fileName).split(path.sep)[0] === 'test';
    }

    /**
     * The namespace folders of `fileName`: the folders of its project path without the leading
     * `src` or `test` folder.
     */
    public namespaceFolders(fileName: string): string[] {
        const folders = path.dirname(this.relativePath(fileName)).split(path.sep);
        if (folders.length > 0 && (folders[0] === 'src' || folders[0] === 'test')) {
            folders.shift();
        }
        return folders.filter(f => f !== '' && f !== '.');
    }

    /** Whether `fileName` lies in the project's own `src` or `test` folder, the files the project transpiles. */
    public isProjectSource(fileName: string): boolean {
        const topFolder = path.relative(this.projectDir, path.resolve(fileName)).split(path.sep)[0];
        return topFolder === 'src' || topFolder === 'test';
    }

    /** The `.ts` files of all source roots (declaration files excluded), sorted per root. */
    public sourceRootFiles(): string[] {
        const files: string[] = [];
        for (const root of this.sourceRoots) {
            const rootFiles = fs
                .readdirSync(root.dir, { recursive: true, encoding: 'utf8' })
                .filter(f => f.endsWith('.ts') && !f.endsWith('.d.ts'))
                .map(f => path.join(root.dir, f))
                .sort();
            files.push(...rootFiles);
        }
        return files;
    }

    /**
     * Creates the program of `rootFiles`. Imports in files of a source root resolve with the
     * compiler options of the root's tsconfig, all other imports with `compilerOptions`. The files of
     * `fileSystem` take the place of those on disk.
     */
    public createProgram(
        api: API,
        rootFiles: readonly string[],
        compilerOptions: CompilerOptions,
        fileSystem?: RequestFileSystem
    ): Program {
        const moduleResolver =
            this.sourceRoots.length > 0
                ? api.createModuleResolver(compilerOptions, {
                      moduleResolutions: { fallback: 'resolve', entries: this._sourceRootModuleResolutions(api) }
                  })
                : undefined;
        try {
            if (!fileSystem) {
                return api.createProgram(rootFiles, compilerOptions, { moduleResolver });
            }
            // the snapshot stays until the API is closed
            return api.createSnapshot({
                createPrograms: [{ rootFiles, compilerOptions, options: { moduleResolver } }],
                fileSystem
            }).operation.createdPrograms[0];
        } finally {
            moduleResolver?.dispose();
        }
    }

    /**
     * The resolution of every import of the source root files, resolved with the root's tsconfig.
     * Imports without a resolution are left to the program's resolution.
     */
    private _sourceRootModuleResolutions(api: API): ModuleResolutionEntry[] {
        const entries = new Map<string, ModuleResolutionEntry>();
        for (const root of this.sourceRoots) {
            const parsed = api.parseConfigFile(root.tsconfig);
            if (parsed.errors.length > 0) {
                throw new Error(`Could not read ${root.tsconfig}: ${parsed.errors.map(e => e.text).join('\n')}`);
            }
            const resolver = api.createModuleResolver(parsed.options);
            try {
                for (const file of this.sourceRootFiles().filter(f => this.sourceRootOf(f) === root)) {
                    const containingDirectory = path.dirname(file);
                    const sourceFile = api.createSourceFileFromFile(file);
                    try {
                        for (const specifier of sourceFile.sourceFile.imports) {
                            if (!isStringLiteral(specifier) && !isNoSubstitutionTemplateLiteral(specifier)) {
                                continue;
                            }
                            const moduleName = specifier.text;
                            const key = `${containingDirectory}\0${moduleName}`;
                            if (entries.has(key)) {
                                continue;
                            }
                            const resolved = resolver.resolveModuleName(moduleName, containingDirectory).resolvedModule;
                            if (resolved) {
                                entries.set(key, {
                                    moduleName,
                                    containingDirectory,
                                    result: { resolvedFileName: resolved.resolvedFileName }
                                });
                            }
                        }
                    } finally {
                        sourceFile.dispose();
                    }
                }
            } finally {
                resolver.dispose();
            }
        }
        return [...entries.values()];
    }

    private static _isInside(dir: string, file: string): boolean {
        const relative = path.relative(dir, file);
        return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
    }
}
