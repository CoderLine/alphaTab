import fs from 'node:fs';
import path from 'node:path';
import type { Node, SourceFile, StringLiteral } from 'typescript/ast';
import {
    isExportDeclaration,
    isImportDeclaration,
    isImportTypeNode,
    isLiteralTypeNode,
    isStringLiteral
} from 'typescript/ast/is';
import { API, type Diagnostic, flattenDiagnosticMessage } from 'typescript/sync';
import type { Plugin } from 'vite';
import { packagesDir, workspacePackageOf } from './workspace';

/** A replacement of the text between `start` and `end`. */
export interface TextSplice {
    start: number;
    end: number;
    text: string;
}

/** `text` with the non-overlapping `splices` applied. */
export function applySplices(text: string, splices: TextSplice[]): string {
    if (splices.length === 0) {
        return text;
    }
    const sorted = [...splices].sort((a, b) => a.start - b.start);
    let result = '';
    let position = 0;
    for (const splice of sorted) {
        result += text.substring(position, splice.start) + splice.text;
        position = splice.end;
    }
    return result + text.substring(position);
}

/** The string literal module specifiers of the import and export declarations and import types of `file`. */
export function moduleSpecifiers(file: SourceFile): StringLiteral[] {
    const specifiers: StringLiteral[] = [];
    const visit = (node: Node): void => {
        if ((isImportDeclaration(node) || isExportDeclaration(node)) && node.moduleSpecifier) {
            if (isStringLiteral(node.moduleSpecifier)) {
                specifiers.push(node.moduleSpecifier);
            }
            return;
        }
        if (isImportTypeNode(node) && isLiteralTypeNode(node.argument) && isStringLiteral(node.argument.literal)) {
            specifiers.push(node.argument.literal);
        }
        node.forEachChild(visit);
    };
    file.forEachChild(visit);
    return specifiers;
}

/**
 * Rewrites the tsconfig-path-aliased module specifiers of emitted `.d.ts` files to relative paths when they
 * target the package itself or a private workspace package, whose declarations have to ship with it.
 * Aliases of other published packages stay package imports. Relative paths are computed from the source
 * file, so they hold only for an emit that mirrors the source tree.
 */
export class DtsPathsRewriter {
    private readonly _mapping: [prefix: string, target: string][] = [];

    public constructor(paths: Record<string, string[]> | undefined) {
        for (const [k, v] of Object.entries(paths ?? {})) {
            if (k.endsWith('*') && v[0].endsWith('*')) {
                this._mapping.push([k.substring(0, k.length - 1), v[0].substring(0, v[0].length - 1)]);
            }
        }
    }

    /** Whether `text` may contain a specifier {@link rewrite} changes; cheap pre-check before parsing. */
    public mayRewrite(text: string): boolean {
        return this._mapping.some(([prefix]) => text.includes(prefix));
    }

    /** The text of `file`, emitted for the source `sourceFilePath`, with its aliased specifiers rewritten. */
    public rewrite(sourceFilePath: string, file: SourceFile): string {
        const splices: TextSplice[] = [];
        for (const specifier of moduleSpecifiers(file)) {
            const mapped = this._mapPath(sourceFilePath, specifier.text);
            if (mapped) {
                splices.push({ start: specifier.getStart(file), end: specifier.end, text: JSON.stringify(mapped) });
            }
        }
        return applySplices(file.text, splices);
    }

    private _mapPath(filePath: string, input: string): string | undefined {
        for (const [k, v] of this._mapping) {
            if (input.startsWith(k)) {
                const absoluteFile = path.resolve(v, input.substring(k.length));
                if (!isShippedWith(filePath, absoluteFile)) {
                    return undefined;
                }
                return `./${path.relative(path.dirname(filePath), absoluteFile).replaceAll('\\', '/')}`;
            }
        }
        return undefined;
    }
}

function isShippedWith(filePath: string, target: string) {
    const targetPackage = workspacePackageOf(target);
    return !targetPackage || targetPackage.isPrivate || targetPackage === workspacePackageOf(filePath);
}

/** A diagnostic as `file:line:column: message`, the location omitted when it has none. */
export function formatDiagnostic(diagnostic: Diagnostic): string {
    const message = flattenDiagnosticMessage(diagnostic, '\n');
    if (!diagnostic.fileName || !diagnostic.startPosition) {
        return message;
    }
    const { line, character } = diagnostic.startPosition;
    return `${diagnostic.fileName}:${line + 1}:${character + 1}: ${message}`;
}

export interface EmitDtsOptions {
    projectDir: string;
    tsconfigPath?: string;
    /** Output directory for emitted per-file `.d.ts`. Default: `dist/types`. */
    declarationDir?: string;
}

/**
 * Vite plugin that emits the declarations once per process per `(projectDir, declarationDir)` pair, with
 * `@internal` declarations stripped and aliased specifiers rewritten by {@link DtsPathsRewriter}. Produces the
 * per-file `.d.ts` of the package's sources and of the private workspace packages they use under
 * `declarationDir`, placed at `intermediateDeclarationPath()`. The bundling step in `vite.ts` rolls these up
 * into a single bundled `.d.ts` per entry.
 */
const emitCache = new Map<string, boolean>();

export function emitDtsPlugin(options: EmitDtsOptions): Plugin {
    const tsconfigPath = options.tsconfigPath ?? path.resolve(options.projectDir, 'tsconfig.json');
    const declarationDir = path.resolve(options.projectDir, options.declarationDir ?? 'dist/types');
    const cacheKey = `${options.projectDir}::${declarationDir}`;

    return {
        name: 'alphatab:emit-dts',
        async buildStart() {
            if (emitCache.get(cacheKey)) {
                return;
            }

            const api = new API({ cwd: options.projectDir });
            try {
                const parsed = api.parseConfigFile(tsconfigPath);
                for (const diagnostic of parsed.errors) {
                    this.warn(formatDiagnostic(diagnostic));
                }

                const program = api.createProgram(parsed.fileNames, {
                    ...parsed.options,
                    declaration: true,
                    emitDeclarationOnly: true,
                    declarationDir,
                    noEmit: false,
                    declarationMap: false,
                    stripInternal: true,
                    // see intermediateDeclarationPath()
                    rootDir: packagesDir
                });

                // only the package's own sources and the private packages it uses
                // ship declarations; other packages are referenced by name.
                const srcDir = path.resolve(options.projectDir, 'src');
                const srcDirPrefix = srcDir + path.sep;
                const ownPackage = workspacePackageOf(srcDir);
                const isEmitted = (sourceFile: string) => {
                    if (sourceFile.startsWith(srcDirPrefix)) {
                        return true;
                    }
                    const sourcePackage = workspacePackageOf(sourceFile);
                    return sourcePackage !== undefined && sourcePackage !== ownPackage && sourcePackage.isPrivate;
                };
                const emitted = program
                    .getSourceFileNames()
                    .filter(f => !/\.d\.[cm]?ts$/.test(f) && !/\.json$/.test(f) && isEmitted(path.resolve(f)));

                const emitResult = program.getDeclarationEmit(emitted);

                // Tolerated diagnostics that don't block emission:
                // TS18003: no inputs were found (false alarm when the program is
                //   constrained via fileNames).
                const tolerated = new Set<number>([18003]);
                const diagnostics = [
                    ...program.getConfigFileParsingDiagnostics(),
                    ...program.getProgramDiagnostics(),
                    ...program.getGlobalDiagnostics(),
                    ...program.getSyntacticDiagnostics(),
                    ...program.getSemanticDiagnostics(),
                    ...emitResult.diagnostics
                ];
                for (const diagnostic of diagnostics) {
                    if (!tolerated.has(diagnostic.code)) {
                        this.warn(formatDiagnostic(diagnostic));
                    }
                }

                // semantic errors surface as warnings; TS still emits `.d.ts`.
                // `npm run typecheck` is the canonical strict gate.
                if (emitResult.emitSkipped) {
                    this.error('TypeScript declaration emit was skipped');
                }

                const rewriter = new DtsPathsRewriter(program.getCompilerOptions().paths);
                const toParse: [fileName: string, sourceFileName: string, text: string][] = [];
                const outputs: [fileName: string, text: string][] = [];
                for (const [fileName, output] of emitResult.outputFiles) {
                    if (!output.sourceFileName) {
                        continue;
                    }
                    if (rewriter.mayRewrite(output.text)) {
                        toParse.push([fileName, output.sourceFileName, output.text]);
                    } else {
                        outputs.push([fileName, output.text]);
                    }
                }
                const parsedFiles = api.batch(
                    ...toParse.map(([fileName, , text]) => api.createSourceFile.gen(fileName, text))
                );
                for (let i = 0; i < toParse.length; i++) {
                    outputs.push([toParse[i][0], rewriter.rewrite(toParse[i][1], parsedFiles[i].sourceFile)]);
                }

                for (const [fileName, text] of outputs) {
                    await fs.promises.mkdir(path.dirname(fileName), { recursive: true });
                    await fs.promises.writeFile(fileName, text);
                }
            } finally {
                api.close();
            }

            emitCache.set(cacheKey, true);
        }
    };
}
