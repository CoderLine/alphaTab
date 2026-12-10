import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from '@typescript/typescript6';

type Logger = Pick<Console, 'log' | 'info' | 'warn' | 'error'>;

export function createDiagnosticReporter(pretty: boolean, logger: Logger): ts.DiagnosticReporter {
    const host: ts.FormatDiagnosticsHost = {
        getCurrentDirectory: () => ts.sys.getCurrentDirectory(),
        getNewLine: () => ts.sys.newLine,
        getCanonicalFileName: ts.sys.useCaseSensitiveFileNames ? x => x : x => x.toLowerCase()
    };

    const mapping: Record<ts.DiagnosticCategory, keyof Logger> = {
        [ts.DiagnosticCategory.Warning]: 'warn',
        [ts.DiagnosticCategory.Error]: 'error',
        [ts.DiagnosticCategory.Message]: 'info',
        [ts.DiagnosticCategory.Suggestion]: 'log'
    };

    if (!pretty) {
        return diagnostic => logger[mapping[diagnostic.category]](ts.formatDiagnostic(diagnostic, host));
    }

    return diagnostic => {
        logger[mapping[diagnostic.category]](
            ts.formatDiagnosticsWithColorAndContext([diagnostic], host) + host.getNewLine()
        );
    };
}

export function symbolFromNode(checker: ts.TypeChecker, node: ts.Node) {
    return ((node as any).symbol as ts.Symbol | undefined) || checker.getSymbolAtLocation(node);
}

const moduleFlags = ts.SymbolFlags.ValueModule | ts.SymbolFlags.NamespaceModule;
export function resolveImportedSourceFile(checker: ts.TypeChecker, node: ts.ImportDeclaration) {
    const sourceFile = symbolFromNode(checker, node.moduleSpecifier);
    if (
        sourceFile &&
        (sourceFile.flags & moduleFlags) !== 0 &&
        sourceFile.valueDeclaration &&
        ts.isSourceFile(sourceFile.valueDeclaration)
    ) {
        return sourceFile.valueDeclaration;
    }
    return undefined;
}

function shouldFilterFromDts(node: ts.Node, warn?: (message: string) => void) {
    if (ts.canHaveModifiers(node) && node.modifiers?.some(m => m.kind === ts.SyntaxKind.PrivateKeyword)) {
        return true;
    }
    for (const tag of ts.getJSDocTags(ts.getOriginalNode(node))) {
        switch (tag.tagName.text) {
            case 'public':
                return false;
            case 'internal':
            case 'private':
                return true;
        }
    }

    if (warn) {
        const file = node.getSourceFile();
        const location = file.getLineAndCharacterOfPosition(node.getStart());
        warn(`${file.fileName}:${location.line + 1}:${location.character}: Missing @public or @internal`);
    }

    return false;
}

function exportSymbolKey(sourceFile: string, exportName: string) {
    return `${sourceFile}__${exportName}`;
}

function filterDtsVisitor(
    checker: ts.TypeChecker,
    s: ts.SourceFile,
    removedSymbols: Set<string>,
    warn: (message: string) => void
) {
    return function visitor(node: ts.Node) {
        if (ts.canHaveModifiers(node) && node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) {
            if (!shouldFilterFromDts(node, warn)) {
                return ts.visitEachChild(node, visitor, undefined);
            }

            const name = 'name' in node ? (node.name?.getText() ?? '') : '';
            removedSymbols.add(exportSymbolKey(s.fileName, name));
            return undefined;
        } else if (ts.isExportAssignment(node)) {
            if (!shouldFilterFromDts(node)) {
                return ts.visitEachChild(node, visitor, undefined);
            }

            removedSymbols.add(exportSymbolKey(s.fileName, ''));
            return undefined;
        } else if (ts.isExportDeclaration(node)) {
            if (!shouldFilterFromDts(node)) {
                return ts.visitEachChild(node, visitor, undefined);
            }

            if (node.exportClause && ts.isNamedExports(node.exportClause)) {
                for (const exp of node.exportClause.elements) {
                    const symbol = symbolFromNode(checker, exp);
                    if (symbol) {
                        removedSymbols.add(exportSymbolKey(s.fileName, exp.name.getText()));
                    }
                }
            }

            return undefined;
        } else if (shouldFilterFromDts(node)) {
            return undefined;
        }

        return ts.visitEachChild(node, visitor, undefined);
    };
}

function filterDtsImportsVisitor(checker: ts.TypeChecker, removedSymbols: Set<string>, removedImports: string[]) {
    let importedSourceFile: string | undefined;
    return function visitor(node: ts.Node) {
        if (ts.isImportDeclaration(node) && node.importClause) {
            const sourceFile = resolveImportedSourceFile(checker, node);
            if (!sourceFile) {
                return node;
            }

            // import a from 'x'
            if (node.importClause.name) {
                const symbol = exportSymbolKey(sourceFile.fileName, '');
                if (removedSymbols.has(symbol)) {
                    removedImports.push(node.importClause.name.text);
                    return undefined;
                }
            } else if (node.importClause.namedBindings) {
                // import * as x from 'x';
                if (ts.isNamespaceImport(node.importClause.namedBindings)) {
                    // cannot nicely filter these. hard to detect if all removed members are ununsed
                }
                // import { a, b, c as d} from 'x'
                else if (ts.isNamedImports(node.importClause.namedBindings)) {
                    importedSourceFile = sourceFile.fileName;
                    const rewritten = ts.visitEachChild(node, visitor, undefined);
                    importedSourceFile = undefined;

                    if ((rewritten.importClause!.namedBindings! as ts.NamedImports).elements.length === 0) {
                        return undefined;
                    }
                    return rewritten;
                }
            }
        } else if (ts.isImportSpecifier(node) && importedSourceFile) {
            const symbol = exportSymbolKey(importedSourceFile, node.name.getText());
            if (removedSymbols.has(symbol)) {
                removedImports.push(node.name.text);
                return undefined;
            }
        }

        return ts.visitEachChild(node, visitor, undefined);
    };
}

function findTypeReferences(file: ts.SourceFile, names: string[]): Set<string> {
    const found = new Set<string>();
    if (names.length === 0) {
        return found;
    }
    const leftMost = (name: ts.EntityName | ts.Expression): ts.Node =>
        ts.isQualifiedName(name)
            ? leftMost(name.left)
            : ts.isPropertyAccessExpression(name)
              ? leftMost(name.expression)
              : name;
    const check = (node: ts.Node) => {
        if (ts.isIdentifier(node) && names.includes(node.text)) {
            found.add(node.text);
        }
    };
    const visit = (node: ts.Node) => {
        if (ts.isTypeReferenceNode(node)) {
            check(leftMost(node.typeName));
        } else if (ts.isExpressionWithTypeArguments(node)) {
            check(leftMost(node.expression));
        } else if (ts.isTypeQueryNode(node)) {
            check(leftMost(node.exprName));
        }
        ts.forEachChild(node, visit);
    };
    ts.forEachChild(file, visit);
    return found;
}

/** Whether the file exports anything; `export {}`, which only marks a file as module, counts if `withEmpty` is set. */
function hasExports(file: ts.SourceFile, withEmpty: boolean) {
    return file.statements.some(e => {
        if (ts.isExportDeclaration(e)) {
            return (
                withEmpty ||
                e.moduleSpecifier !== undefined ||
                !e.exportClause ||
                !ts.isNamedExports(e.exportClause) ||
                e.exportClause.elements.length > 0
            );
        }
        return ts.canHaveModifiers(e) && e.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword);
    });
}

const declarationTargets = ['', '.d.ts', '.d.mts', '/index.d.ts'];

/**
 * The relative module specifiers and reference paths of the declaration file `file` that do not resolve to a
 * declaration file inside `rootDir`.
 */
export function unresolvedRelativeImports(file: string, content: string, rootDir: string): string[] {
    const info = ts.preProcessFile(content, true, true);
    const unresolved: string[] = [];
    for (const { fileName } of [...info.importedFiles, ...info.referencedFiles]) {
        if (!fileName.startsWith('.')) {
            continue;
        }
        const target = path.resolve(path.dirname(file), fileName).replace(/\.[cm]?js$/, '');
        const relative = path.relative(rootDir, target);
        const inside = !relative.startsWith('..') && !path.isAbsolute(relative);
        const resolves = declarationTargets.some(
            ext => /\.d\.[cm]?ts$/.test(target + ext) && fs.existsSync(target + ext)
        );
        if (!inside || !resolves) {
            unresolved.push(fileName);
        }
    }
    return unresolved;
}

/**
 * The integer type family of the transpiler (`packages/transpiler/types/numeric.d.ts`). The aliases are
 * internal: they exist only in the programs of this repository, so a published declaration that names one
 * is an unresolved type for app developers.
 */
const numericFamilyTypeNames: ReadonlySet<string> = new Set([
    'int8',
    'uint8',
    'int16',
    'uint16',
    'int32',
    'int',
    'uint32',
    'float32'
]);

/**
 * The type references of the declaration file content `content` that name a numeric family alias, as
 * `name (line:column)`. A name the file declares itself (type, interface, class, enum, type parameter) is
 * not the global alias and is not reported.
 */
export function numericFamilyTypeReferences(file: string, content: string): string[] {
    const sourceFile = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
    const declared = new Set<string>();
    const references: ts.TypeReferenceNode[] = [];
    const visit = (node: ts.Node): void => {
        if (
            (ts.isTypeAliasDeclaration(node) ||
                ts.isInterfaceDeclaration(node) ||
                ts.isClassDeclaration(node) ||
                ts.isEnumDeclaration(node) ||
                ts.isTypeParameterDeclaration(node)) &&
            node.name
        ) {
            declared.add(node.name.text);
        }
        if (
            ts.isTypeReferenceNode(node) &&
            ts.isIdentifier(node.typeName) &&
            numericFamilyTypeNames.has(node.typeName.text)
        ) {
            references.push(node);
        }
        ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    return references
        .filter(r => !declared.has((r.typeName as ts.Identifier).text))
        .map(r => {
            const { line, character } = sourceFile.getLineAndCharacterOfPosition(r.getStart(sourceFile));
            return `${(r.typeName as ts.Identifier).text} (${line + 1}:${character + 1})`;
        });
}

export async function createApiDtsFiles(
    dtsBaseDir: string,
    dtsFiles: string[],
    projectDir: string,
    outDir: string,
    logger: Logger
) {
    const commandLine = ts.parseCommandLine([]);
    if (!commandLine.options.project) {
        commandLine.options.project = path.resolve(projectDir, 'tsconfig.json');
    }

    const reportDiagnostic = createDiagnosticReporter(true, logger);

    const parseConfigFileHost: ts.ParseConfigFileHost = ts.sys as any;
    parseConfigFileHost.onUnRecoverableConfigFileDiagnostic = diagnostic => {
        reportDiagnostic(diagnostic);
        ts.sys.exit(ts.ExitStatus.InvalidProject_OutputsSkipped);
    };

    const parsedCommandLine = ts.getParsedCommandLineOfConfigFile(
        commandLine.options.project!,
        commandLine.options,
        parseConfigFileHost,
        /*extendedConfigCache*/ undefined,
        commandLine.watchOptions
    )!;

    const removedSymbols = new Set<string>();

    const program = ts.createProgram({
        rootNames: dtsFiles,
        options: parsedCommandLine.options,
        projectReferences: parsedCommandLine.projectReferences,
        host: ts.createCompilerHost(parsedCommandLine.options)
    });

    const originalSourceFiles = dtsFiles.map(f => program.getSourceFile(f)!);
    let sourceFiles = originalSourceFiles;

    const checker = program.getTypeChecker();

    // Pass 1: Filter all exports
    sourceFiles = sourceFiles.map(
        s => ts.visitEachChild(s, filterDtsVisitor(checker, s, removedSymbols, logger.warn), undefined) as ts.SourceFile
    );

    // Pass 2: Filter imports of remoevd exports
    sourceFiles = sourceFiles.map(s => {
        const removedImports: string[] = [];
        const filtered = ts.visitEachChild(
            s,
            filterDtsImportsVisitor(checker, removedSymbols, removedImports),
            undefined
        ) as ts.SourceFile;
        for (const name of findTypeReferences(filtered, removedImports)) {
            logger.error(
                `${s.fileName}: '${name}' is still referenced, but its import was removed because the export is not public`
            );
        }
        return filtered;
    });

    // Pass 3: filter any files which do not have any exports, or lost all of them in pass 1
    sourceFiles = sourceFiles.filter(
        (s, i) => hasExports(s, true) && (hasExports(s, false) || !hasExports(originalSourceFiles[i], false))
    );

    // Pass 4(todo): Collect and Filter any unused imports from externals

    const printer = ts.createPrinter({
        newLine: ts.NewLineKind.LineFeed,
        removeComments: false,
        noEmitHelpers: true
    });

    const written: [file: string, content: string][] = [];
    for (const s of sourceFiles) {
        const result = printer.printFile(s);
        const relativePath = path.relative(dtsBaseDir, s.fileName);
        const outputFile = path.resolve(outDir, relativePath);
        const parent = path.dirname(outputFile);
        await fs.promises.mkdir(parent, { recursive: true });
        await fs.promises.writeFile(outputFile, result);
        written.push([outputFile, result]);
    }

    for (const [file, content] of written) {
        for (const specifier of unresolvedRelativeImports(file, content, outDir)) {
            logger.error(`${file}: '${specifier}' does not resolve to a declaration file of the package`);
        }
    }
}
