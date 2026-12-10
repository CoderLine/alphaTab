import path from 'node:path';
import ts from '@typescript/typescript6';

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
            inferLoopCounters: r.inferLoopCounters ?? true
        }));
        this.inferLoopCounters = inferLoopCounters;
    }

    /** The layout of a program without additional source roots. */
    public static ofProgram(program: ts.Program): ProjectLayout {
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

    /** The `.ts` files of all source roots (declaration files excluded), sorted per root. */
    public sourceRootFiles(): string[] {
        const files: string[] = [];
        for (const root of this.sourceRoots) {
            const rootFiles = ts.sys
                .readDirectory(root.dir, ['.ts'], undefined, undefined)
                .filter(f => !f.endsWith('.d.ts'))
                .sort();
            files.push(...rootFiles);
        }
        return files;
    }

    /**
     * A compiler host whose module resolution uses, for files of a source root, the compiler options
     * of the root's tsconfig, and the program's options for all other files.
     */
    public createCompilerHost(options: ts.CompilerOptions): ts.CompilerHost {
        const host = ts.createCompilerHost(options);
        if (this.sourceRoots.length === 0) {
            return host;
        }

        const getCanonicalFileName = (f: string) => host.getCanonicalFileName(f);
        const currentDirectory = host.getCurrentDirectory();
        const scopes = new Map<string, { options: ts.CompilerOptions; cache: ts.ModuleResolutionCache }>();
        const scopeOf = (tsconfig: string | undefined, fallback: ts.CompilerOptions) => {
            const key = tsconfig ?? '';
            let scope = scopes.get(key);
            if (!scope) {
                const scopeOptions = tsconfig ? ProjectLayout._readCompilerOptions(tsconfig) : fallback;
                scope = {
                    options: scopeOptions,
                    cache: ts.createModuleResolutionCache(currentDirectory, getCanonicalFileName, scopeOptions)
                };
                scopes.set(key, scope);
            }
            return scope;
        };

        host.resolveModuleNameLiterals = (
            moduleLiterals,
            containingFile,
            redirectedReference,
            programOptions,
            containingSourceFile
        ) => {
            const scope = scopeOf(this.sourceRootOf(containingFile)?.tsconfig, programOptions);
            return moduleLiterals.map(literal =>
                ts.resolveModuleName(
                    literal.text,
                    containingFile,
                    scope.options,
                    host,
                    scope.cache,
                    redirectedReference,
                    ts.getModeForUsageLocation(containingSourceFile, literal, scope.options)
                )
            );
        };
        return host;
    }

    private static _readCompilerOptions(tsconfig: string): ts.CompilerOptions {
        const parsed = ts.getParsedCommandLineOfConfigFile(tsconfig, undefined, {
            ...ts.sys,
            onUnRecoverableConfigFileDiagnostic: d => {
                throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n'));
            }
        });
        if (!parsed) {
            throw new Error(`Could not read ${tsconfig}`);
        }
        return parsed.options;
    }

    private static _isInside(dir: string, file: string): boolean {
        const relative = path.relative(dir, file);
        return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
    }
}
