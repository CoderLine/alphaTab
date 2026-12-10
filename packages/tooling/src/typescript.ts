import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from '@typescript/typescript6';
import {
    type EntityName,
    type Expression,
    getJSDocTags,
    type Node,
    type SourceFile,
    type Statement,
    type StringLiteral,
    SyntaxKind
} from 'typescript/ast';
import {
    canHaveModifiers,
    isClassDeclaration,
    isEnumDeclaration,
    isExportAssignment,
    isExportDeclaration,
    isExpressionWithTypeArguments,
    isIdentifier,
    isImportDeclaration,
    isInterfaceDeclaration,
    isNamedExports,
    isNamedImports,
    isPropertyAccessExpression,
    isQualifiedName,
    isTypeAliasDeclaration,
    isTypeParameterDeclaration,
    isTypeQueryNode,
    isTypeReferenceNode
} from 'typescript/ast/is';
import { API } from 'typescript/sync';
import { applySplices, type TextSplice } from './vite.plugin.emit-dts';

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

function hasModifier(node: Node, kind: SyntaxKind) {
    return canHaveModifiers(node) && (node.getModifiers()?.some(m => m.kind === kind) ?? false);
}

function shouldFilterFromDts(file: SourceFile, node: Node, warn?: (message: string) => void) {
    if (hasModifier(node, SyntaxKind.PrivateKeyword)) {
        return true;
    }
    for (const tag of getJSDocTags(node)) {
        switch (tag.tagName.text) {
            case 'public':
                return false;
            case 'internal':
            case 'private':
                return true;
        }
    }

    if (warn) {
        const location = file.getLineAndCharacterOfPosition(node.getStart(file));
        warn(`${file.fileName}:${location.line + 1}:${location.character}: Missing @public or @internal`);
    }

    return false;
}

/** The range of `node` including its leading trivia and, for list elements, the separating comma. */
function removalOf(file: SourceFile, node: Node): TextSplice {
    let end = node.end;
    let next = end;
    while (next < file.text.length && /\s/.test(file.text[next])) {
        next++;
    }
    if (file.text[next] === ',') {
        end = next + 1;
    }
    return { start: node.pos, end, text: '' };
}

/** The names a statement exports, `''` standing for the default export. */
function exportedNames(statement: Statement): string[] {
    if (isExportAssignment(statement)) {
        return [''];
    }
    if (isExportDeclaration(statement)) {
        return statement.exportClause && isNamedExports(statement.exportClause)
            ? statement.exportClause.elements.map(e => e.name.text)
            : [];
    }
    if (!hasModifier(statement, SyntaxKind.ExportKeyword)) {
        return [];
    }
    if (hasModifier(statement, SyntaxKind.DefaultKeyword)) {
        return [''];
    }
    if (statement.kind === SyntaxKind.VariableStatement) {
        return (
            statement as Statement & { declarationList: { declarations: readonly { name: Node }[] } }
        ).declarationList.declarations.map(d => (isIdentifier(d.name) ? d.name.text : ''));
    }
    const name = (statement as Statement & { name?: Node }).name;
    return name && isIdentifier(name) ? [name.text] : [];
}

/** Whether the statements export anything; `export {}`, which only marks a file as module, counts if `withEmpty` is set. */
function hasExports(statements: readonly Statement[], withEmpty: boolean) {
    return statements.some(e => {
        if (isExportDeclaration(e)) {
            return (
                withEmpty ||
                e.moduleSpecifier !== undefined ||
                !e.exportClause ||
                !isNamedExports(e.exportClause) ||
                e.exportClause.elements.length > 0
            );
        }
        return isExportAssignment(e) || hasModifier(e, SyntaxKind.ExportKeyword);
    });
}

function leftmost(name: EntityName | Expression): Node {
    let current: Node = name;
    while (isQualifiedName(current) || isPropertyAccessExpression(current)) {
        current = isQualifiedName(current) ? current.left : current.expression;
    }
    return current;
}

/** The type references of `file` outside of `removed` whose leftmost name is one of `names`. */
function findTypeReferences(file: SourceFile, names: Set<string>, removed: TextSplice[]): Set<string> {
    const found = new Set<string>();
    if (names.size === 0) {
        return found;
    }
    const check = (node: Node) => {
        if (
            isIdentifier(node) &&
            names.has(node.text) &&
            !removed.some(r => node.pos >= r.start && node.end <= r.end)
        ) {
            found.add(node.text);
        }
    };
    const visit = (node: Node): void => {
        if (isTypeReferenceNode(node)) {
            check(leftmost(node.typeName));
        } else if (isExpressionWithTypeArguments(node)) {
            check(leftmost(node.expression));
        } else if (isTypeQueryNode(node)) {
            check(leftmost(node.exprName));
        }
        node.forEachChild(visit);
    };
    file.forEachChild(visit);
    return found;
}

const declarationTargets = ['', '.d.ts', '.d.mts', '/index.d.ts'];

/**
 * The relative module specifiers and reference paths of the declaration file `file` that do not resolve to a
 * declaration file inside `rootDir`.
 */
export function unresolvedRelativeImports(file: string, content: SourceFile, rootDir: string): string[] {
    const unresolved: string[] = [];
    const specifiers = [...content.imports, ...content.referencedFiles]
        .sort((a, b) => a.pos - b.pos)
        .map(i => ('fileName' in i ? i.fileName : (i as StringLiteral).text));
    for (const fileName of specifiers) {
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
 * The type references of the declaration file `file` that name a numeric family alias, as
 * `name (line:column)`. A name the file declares itself (type, interface, class, enum, type parameter) is
 * not the global alias and is not reported.
 */
export function numericFamilyTypeReferences(file: SourceFile): string[] {
    const declared = new Set<string>();
    const references: { name: string; node: Node }[] = [];
    const visit = (node: Node): void => {
        if (
            isTypeAliasDeclaration(node) ||
            isInterfaceDeclaration(node) ||
            isClassDeclaration(node) ||
            isEnumDeclaration(node) ||
            isTypeParameterDeclaration(node)
        ) {
            if (node.name && isIdentifier(node.name)) {
                declared.add(node.name.text);
            }
        }
        if (
            isTypeReferenceNode(node) &&
            isIdentifier(node.typeName) &&
            numericFamilyTypeNames.has(node.typeName.text)
        ) {
            references.push({ name: node.typeName.text, node });
        }
        node.forEachChild(visit);
    };
    file.forEachChild(visit);
    return references
        .filter(r => !declared.has(r.name))
        .map(r => {
            const { line, character } = file.getLineAndCharacterOfPosition(r.node.getStart(file));
            return `${r.name} (${line + 1}:${character + 1})`;
        });
}

interface FilteredFile {
    readonly file: SourceFile;
    readonly removed: TextSplice[];
    readonly statements: Statement[];
}

/**
 * Writes the per-file declarations `dtsFiles` below `dtsBaseDir` to `outDir` as the public API files of the
 * package: declarations marked `@internal` or `@private` and private members are removed, and so are files
 * that lose all their exports. The declarations mirror the sources in `projectDir/src`.
 */
export async function createApiDtsFiles(
    dtsBaseDir: string,
    dtsFiles: string[],
    projectDir: string,
    outDir: string,
    logger: Logger
) {
    const api = new API({ cwd: projectDir });
    try {
        const parsed = api.parseConfigFile(path.resolve(projectDir, 'tsconfig.json'));
        const program = api.createProgram(dtsFiles, parsed.options);
        const files = api.batch(...dtsFiles.map(f => program.getSourceFile.gen(f))).map((f, i) => {
            if (!f) {
                throw new Error(`${dtsFiles[i]} is not part of the declaration program`);
            }
            return f;
        });

        // Pass 1: filter the exports and their members
        const filtered = files.map((file): FilteredFile => {
            const removed: TextSplice[] = [];
            const visit = (node: Node): void => {
                const exported = hasModifier(node, SyntaxKind.ExportKeyword);
                if (
                    exported || isExportAssignment(node) || isExportDeclaration(node)
                        ? shouldFilterFromDts(file, node, exported ? logger.warn : undefined)
                        : shouldFilterFromDts(file, node)
                ) {
                    removed.push(removalOf(file, node));
                    return;
                }
                node.forEachChild(visit);
            };
            file.forEachChild(visit);
            const statements = file.statements.filter(s => !removed.some(r => r.start === s.pos));
            return { file, removed, statements };
        });

        // Pass 2: filter the imports of exports that are gone
        const exportsByFile = new Map<string, { names: Set<string>; star: boolean }>();
        for (const { file, statements } of filtered) {
            exportsByFile.set(file.fileName, {
                names: new Set(statements.flatMap(exportedNames)),
                star: statements.some(s => isExportDeclaration(s) && !s.exportClause)
            });
        }
        const imports = filtered.flatMap(({ file, statements }) =>
            statements.filter(isImportDeclaration).map(declaration => ({ file, declaration }))
        );
        const resolutions = api.batch(
            ...imports.map(({ file, declaration }) =>
                program.getResolvedModuleFromModuleSpecifier.gen(
                    declaration.moduleSpecifier as StringLiteral,
                    file.fileName
                )
            )
        );
        const removedImports = new Map<SourceFile, Set<string>>();
        imports.forEach(({ file, declaration }, i) => {
            const target = resolutions[i] && exportsByFile.get(resolutions[i]!.resolvedFileName);
            const clause = declaration.importClause;
            if (!target || target.star || !clause) {
                return;
            }
            const removedNames = removedImports.get(file) ?? new Set<string>();
            removedImports.set(file, removedNames);
            const fileRemovals = filtered.find(f => f.file === file)!.removed;
            if (clause.name && !target.names.has('')) {
                removedNames.add(clause.name.text);
                fileRemovals.push(removalOf(file, declaration));
            } else if (clause.namedBindings && isNamedImports(clause.namedBindings)) {
                const elements = clause.namedBindings.elements;
                const gone = elements.filter(e => !target.names.has((e.propertyName ?? e.name).text));
                for (const element of gone) {
                    removedNames.add(element.name.text);
                }
                if (gone.length === elements.length && elements.length > 0) {
                    fileRemovals.push(removalOf(file, declaration));
                } else if (gone.length > 0) {
                    const keptElements = elements.filter(e => !gone.includes(e)).map(e => e.getText(file));
                    fileRemovals.push({
                        start: clause.namedBindings.getStart(file),
                        end: clause.namedBindings.end,
                        text: `{ ${keptElements.join(', ')} }`
                    });
                }
            }
        });
        for (const [file, names] of removedImports) {
            for (const name of findTypeReferences(file, names, filtered.find(f => f.file === file)!.removed)) {
                logger.error(
                    `${file.fileName}: '${name}' is still referenced, but its import was removed because the export is not public`
                );
            }
        }

        // Pass 3: filter any files which do not have any exports, or lost all of them. A file whose source
        // exports only `@internal` declarations has none left after the declaration emit.
        const kept: FilteredFile[] = [];
        for (const f of filtered) {
            if (!hasExports(f.statements, true)) {
                continue;
            }
            if (!hasExports(f.statements, false)) {
                if (hasExports(f.file.statements, false)) {
                    continue;
                }
                const source = path
                    .resolve(projectDir, 'src', path.relative(dtsBaseDir, f.file.fileName))
                    .replace(/\.d\.ts$/, '.ts');
                if (fs.existsSync(source)) {
                    const sourceFile = api.createSourceFile(source, fs.readFileSync(source, 'utf8')).sourceFile;
                    if (hasExports(sourceFile.statements, false)) {
                        continue;
                    }
                }
            }
            kept.push(f);
        }

        const written: [file: string, content: string][] = [];
        for (const { file, removed } of kept) {
            const result = applySplices(file.text, removed);
            const outputFile = path.resolve(outDir, path.relative(dtsBaseDir, file.fileName));
            await fs.promises.mkdir(path.dirname(outputFile), { recursive: true });
            await fs.promises.writeFile(outputFile, result);
            written.push([outputFile, result]);
        }

        const outputs = api.batch(...written.map(([file, content]) => api.createSourceFile.gen(file, content)));
        written.forEach(([file], i) => {
            for (const specifier of unresolvedRelativeImports(file, outputs[i].sourceFile, outDir)) {
                logger.error(`${file}: '${specifier}' does not resolve to a declaration file of the package`);
            }
        });
    } finally {
        api.close();
    }
}
