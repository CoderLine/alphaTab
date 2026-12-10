import fs from 'node:fs';
import path from 'node:path';
import {
    type EntityName,
    type Expression,
    type Identifier,
    type ImportTypeNode,
    type Node,
    type SourceFile,
    type Statement,
    type StringLiteral,
    SyntaxKind,
    type VariableDeclaration,
    type VariableStatement
} from 'typescript/ast';
import {
    isClassDeclaration,
    isComputedPropertyName,
    isEnumDeclaration,
    isExportAssignment,
    isExportDeclaration,
    isExpressionWithTypeArguments,
    isFunctionDeclaration,
    isIdentifier,
    isImportDeclaration,
    isImportEqualsDeclaration,
    isImportTypeNode,
    isInterfaceDeclaration,
    isLiteralTypeNode,
    isModuleDeclaration,
    isNamedExports,
    isNamedImports,
    isNamespaceExport,
    isNamespaceImport,
    isPropertyAccessExpression,
    isQualifiedName,
    isStringLiteral,
    isTypeAliasDeclaration,
    isTypeOperatorNode,
    isTypeQueryNode,
    isTypeReferenceNode,
    isVariableStatement
} from 'typescript/ast/is';
import { API, type Checker, type Program, SymbolFlags, type Symbol as TsSymbol } from 'typescript/sync';
import { numericFamilyTypeReferences, unresolvedRelativeImports } from './typescript';
import { applySplices, formatDiagnostic, type TextSplice } from './vite.plugin.emit-dts';
import { workspacePackageOf } from './workspace';

/** A bundled declaration file to produce: the declarations reachable from `entry`, written to `outFile`. */
export interface DtsBundle {
    entry: string;
    outFile: string;
}

export interface DtsBundleOptions {
    /** The tsconfig whose options resolve the module specifiers of the declarations. */
    tsconfigPath: string;
    /**
     * Modules kept as imports instead of inlined: exact module names, or patterns for subpaths. Modules
     * resolved from `node_modules` stay imports anyway.
     */
    externalTypes?: (string | RegExp)[];
}

type ModuleRef = { readonly module: ModuleInfo } | { readonly external: string };

type ExportTarget =
    | { readonly kind: 'local'; readonly name: string }
    | { readonly kind: 'reexport'; readonly specifier: StringLiteral; readonly name: string }
    | { readonly kind: 'namespace'; readonly specifier: StringLiteral; readonly name: string };

interface ImportBinding {
    readonly specifier: StringLiteral;
    /** The imported export, `*` for a namespace import. */
    readonly name: string;
    readonly typeOnly: boolean;
}

/** One top-level declaration of a name; variable statements contribute one per declarator. */
interface DeclarationUnit {
    readonly statement: Statement;
    readonly variable?: VariableDeclaration;
}

interface ReferenceSite {
    readonly node: Identifier | ImportTypeNode;
    symbol?: TsSymbol;
}

interface ModuleInfo {
    readonly fileName: string;
    readonly file: SourceFile;
    readonly locals: Map<string, DeclarationUnit[]>;
    readonly imports: Map<string, ImportBinding>;
    readonly exports: [name: string, target: ExportTarget][];
    readonly stars: StringLiteral[];
    references?: Map<DeclarationUnit, ReferenceSite[]>;
}

interface EntityBase {
    readonly localName: string;
    readonly exportNames: Set<string>;
    nameForEmit?: string;
}

interface SymbolEntity extends EntityBase {
    readonly kind: 'symbol';
    readonly module: ModuleInfo;
    readonly units: DeclarationUnit[];
}

interface NamespaceEntity extends EntityBase {
    readonly kind: 'namespace';
    readonly module: ModuleInfo;
    /** `export * as ns` declarations are exported where they are declared, `import * as ns` ones are not. */
    readonly exported: boolean;
}

interface ImportEntity extends EntityBase {
    readonly kind: 'import';
    readonly importKind: 'named' | 'star';
    readonly modulePath: string;
    /** The imported name; for namespace imports the local name. */
    readonly exportName: string;
    typeOnlyEverywhere: boolean;
}

type Entity = SymbolEntity | NamespaceEntity | ImportEntity;

const declarationFile = /\.d\.[cm]?ts$/;
const typeScriptFile = /\.[cm]?tsx?$/;

function leftmostIdentifier(name: EntityName | Expression): Identifier | undefined {
    let current: Node = name;
    for (;;) {
        if (isIdentifier(current)) {
            return current;
        }
        if (isQualifiedName(current)) {
            current = current.left;
        } else if (isPropertyAccessExpression(current)) {
            current = current.expression;
        } else {
            return undefined;
        }
    }
}

function firstIdentifier(node: Node): Identifier | undefined {
    if (isIdentifier(node)) {
        return node;
    }
    return node.forEachChild(firstIdentifier);
}

function location(file: SourceFile, node: Node) {
    const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));
    return `${file.fileName}:${line + 1}:${character + 1}`;
}

function unsupported(file: SourceFile, node: Node, what: string): Error {
    return new Error(`${location(file, node)}: ${what} is not supported in bundled declarations`);
}

function isWhitespace(code: number) {
    return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

function skipWhitespace(text: string, position: number) {
    while (position < text.length && isWhitespace(text.charCodeAt(position))) {
        position++;
    }
    return position;
}

/**
 * `text` re-indented with four spaces per enclosing brace and one more on the continuation lines of a
 * documentation comment, so the output does not depend on the indentation the declaration emit copied
 * from the sources.
 */
function normalizeIndentation(text: string): string {
    let result = '';
    let depth = 0;
    let comment: 'doc' | 'block' | undefined;
    let quote: string | undefined;
    let atLineStart = true;
    let i = 0;
    while (i < text.length) {
        const c = text[i];
        if (atLineStart && c === ' ') {
            i++;
            continue;
        }
        if (atLineStart && c !== '\n') {
            atLineStart = false;
            // a brace opening the line changes the indentation of the line itself
            const isBrace = !comment && !quote && (c === '{' || c === '}');
            if (isBrace) {
                depth += c === '{' ? 1 : -1;
            }
            result += '    '.repeat(Math.max(depth, 0)) + (comment === 'doc' ? ' ' : '');
            if (isBrace) {
                result += c;
                i++;
                continue;
            }
        }
        if (c === '\n') {
            atLineStart = true;
        } else if (comment) {
            if (c === '*' && text[i + 1] === '/') {
                result += '*/';
                i += 2;
                comment = undefined;
                continue;
            }
        } else if (quote) {
            if (c === '\\') {
                result += c + (text[i + 1] ?? '');
                i += 2;
                continue;
            }
            if (c === quote) {
                quote = undefined;
            }
        } else if (c === '/' && (text[i + 1] === '*' || text[i + 1] === '/')) {
            if (text[i + 1] === '/') {
                const end = text.indexOf('\n', i);
                const stop = end < 0 ? text.length : end;
                result += text.substring(i, stop);
                i = stop;
                continue;
            }
            comment = text[i + 2] === '*' ? 'doc' : 'block';
            result += '/*';
            i += 2;
            continue;
        } else if (c === "'" || c === '"' || c === '`') {
            quote = c;
        } else if (c === '{') {
            depth++;
        } else if (c === '}') {
            depth--;
        }
        result += c;
        i++;
    }
    return result;
}

/** The order of the declarations: case-insensitive, ignoring a leading underscore. */
function sortKey(name: string) {
    return name.startsWith('_')
        ? `${name.substring(1).toLowerCase()}*${name.substring(1)}*_`
        : `${name.toLowerCase()}*${name}`;
}

function compareOrdinal(a: string, b: string) {
    return a < b ? -1 : a > b ? 1 : 0;
}

interface ExternalTypeModule {
    readonly declared: string | RegExp;
    readonly matches: (moduleName: string) => boolean;
    count: number;
}

function toExternalTypeModule(declared: string | RegExp): ExternalTypeModule {
    if (typeof declared === 'string') {
        return { declared, matches: name => name === declared, count: 0 };
    }
    // `g`/`y` make `test()` resume at `lastIndex`, so repeated calls would alternate between results.
    const pattern = new RegExp(declared.source, declared.flags.replace(/[gy]/g, ''));
    return { declared, matches: name => pattern.test(name), count: 0 };
}

/**
 * The declarations of one program: the per-file `.d.ts` of the package, their module structure and the
 * resolution of their references, shared by all bundles of the program.
 */
class DeclarationProgram {
    private readonly _modules = new Map<string, ModuleInfo>();
    private readonly _resolutions = new Map<StringLiteral, ModuleRef>();
    private readonly _globalNames = new Map<string, boolean>();
    public readonly sourceImports: string[] = [];

    public constructor(
        private readonly _api: API,
        private readonly _program: Program,
        private readonly _checker: Checker,
        private readonly _externalTypes: ExternalTypeModule[]
    ) {}

    public module(fileName: string): ModuleInfo {
        let info = this._modules.get(fileName);
        if (!info) {
            const file = this._program.getSourceFile(fileName);
            if (!file) {
                throw new Error(`${fileName} is not part of the declaration program`);
            }
            info = DeclarationProgram._analyzeModule(fileName, file);
            this._modules.set(fileName, info);
        }
        return info;
    }

    private static _analyzeModule(fileName: string, file: SourceFile): ModuleInfo {
        const info: ModuleInfo = { fileName, file, locals: new Map(), imports: new Map(), exports: [], stars: [] };
        const addLocal = (name: string, unit: DeclarationUnit, exported: boolean) => {
            let units = info.locals.get(name);
            if (!units) {
                units = [];
                info.locals.set(name, units);
                if (exported) {
                    info.exports.push([name, { kind: 'local', name }]);
                }
            }
            units.push(unit);
        };
        for (const statement of file.statements) {
            if (isImportDeclaration(statement)) {
                const clause = statement.importClause;
                const specifier = statement.moduleSpecifier as StringLiteral;
                if (!clause) {
                    continue;
                }
                const typeOnly = clause.phaseModifier === SyntaxKind.TypeKeyword;
                if (clause.name) {
                    throw unsupported(file, statement, 'a default import');
                }
                const bindings = clause.namedBindings;
                if (bindings && isNamespaceImport(bindings)) {
                    info.imports.set(bindings.name.text, { specifier, name: '*', typeOnly });
                } else if (bindings && isNamedImports(bindings)) {
                    for (const element of bindings.elements) {
                        info.imports.set(element.name.text, {
                            specifier,
                            name: (element.propertyName ?? element.name).text,
                            typeOnly
                        });
                    }
                }
            } else if (isExportDeclaration(statement)) {
                const specifier = statement.moduleSpecifier as StringLiteral | undefined;
                const clause = statement.exportClause;
                if (!clause) {
                    info.stars.push(specifier!);
                } else if (isNamespaceExport(clause)) {
                    info.exports.push([
                        clause.name.text,
                        { kind: 'namespace', specifier: specifier!, name: clause.name.text }
                    ]);
                } else if (isNamedExports(clause)) {
                    for (const element of clause.elements) {
                        const name = (element.propertyName ?? element.name).text;
                        info.exports.push([
                            element.name.text,
                            specifier ? { kind: 'reexport', specifier, name } : { kind: 'local', name }
                        ]);
                    }
                }
            } else if (isExportAssignment(statement)) {
                throw unsupported(file, statement, statement.isExportEquals ? '`export =`' : '`export default`');
            } else if (isImportEqualsDeclaration(statement)) {
                throw unsupported(file, statement, '`import =`');
            } else {
                const modifiers = statement.getModifiers() ?? [];
                const exported = modifiers.some(m => m.kind === SyntaxKind.ExportKeyword);
                if (modifiers.some(m => m.kind === SyntaxKind.DefaultKeyword)) {
                    throw unsupported(file, statement, '`export default`');
                }
                if (isVariableStatement(statement)) {
                    for (const variable of statement.declarationList.declarations) {
                        if (!isIdentifier(variable.name)) {
                            throw unsupported(file, variable, 'a destructuring declaration');
                        }
                        addLocal(variable.name.text, { statement, variable }, exported);
                    }
                } else if (isModuleDeclaration(statement)) {
                    if (statement.keyword !== SyntaxKind.NamespaceKeyword || !isIdentifier(statement.name)) {
                        throw unsupported(file, statement, '`declare module` or `declare global`');
                    }
                    addLocal(statement.name.text, { statement }, exported);
                } else if (
                    isClassDeclaration(statement) ||
                    isInterfaceDeclaration(statement) ||
                    isEnumDeclaration(statement) ||
                    isFunctionDeclaration(statement) ||
                    isTypeAliasDeclaration(statement)
                ) {
                    if (!statement.name) {
                        throw unsupported(file, statement, 'an unnamed declaration');
                    }
                    addLocal(statement.name.text, { statement }, exported);
                }
            }
        }
        return info;
    }

    public resolveModule(info: ModuleInfo, specifier: StringLiteral): ModuleRef {
        let resolved = this._resolutions.get(specifier);
        if (resolved) {
            return resolved;
        }
        let isExternal = false;
        for (const external of this._externalTypes) {
            if (external.matches(specifier.text)) {
                external.count++;
                isExternal = true;
            }
        }
        if (isExternal) {
            resolved = { external: specifier.text };
        } else {
            const resolution = this._program.getResolvedModuleFromModuleSpecifier(specifier, info.fileName);
            if (!resolution || resolution.isExternalLibraryImport) {
                resolved = { external: specifier.text };
            } else if (
                typeScriptFile.test(resolution.resolvedFileName) &&
                !declarationFile.test(resolution.resolvedFileName)
            ) {
                // the declaration text is copied, so inlining a TypeScript source would ship its code
                this.sourceImports.push(`'${specifier.text}' in ${info.fileName} (${resolution.resolvedFileName})`);
                resolved = { external: specifier.text };
            } else {
                resolved = { module: this.module(resolution.resolvedFileName) };
            }
        }
        this._resolutions.set(specifier, resolved);
        return resolved;
    }

    /** The reference sites of the top-level declarations of `info`, with their symbols. */
    public references(info: ModuleInfo): Map<DeclarationUnit, ReferenceSite[]> {
        if (info.references) {
            return info.references;
        }
        const references = new Map<DeclarationUnit, ReferenceSite[]>();
        const identifiers: ReferenceSite[] = [];
        for (const units of info.locals.values()) {
            for (const unit of units) {
                const sites: ReferenceSite[] = [];
                const add = (node: Identifier | ImportTypeNode | undefined) => {
                    if (node) {
                        const site: ReferenceSite = { node };
                        sites.push(site);
                        if (isIdentifier(node)) {
                            identifiers.push(site);
                        }
                    }
                };
                const visit = (node: Node): void => {
                    if (isTypeReferenceNode(node)) {
                        add(leftmostIdentifier(node.typeName));
                    } else if (isExpressionWithTypeArguments(node)) {
                        add(leftmostIdentifier(node.expression));
                    } else if (isTypeQueryNode(node)) {
                        add(leftmostIdentifier(node.exprName));
                    } else if (isComputedPropertyName(node)) {
                        add(firstIdentifier(node.expression));
                    } else if (isImportTypeNode(node)) {
                        if (node.isTypeOf) {
                            throw unsupported(info.file, node, '`typeof import()`');
                        }
                        add(node);
                    } else if (isTypeOperatorNode(node) && node.operator === SyntaxKind.UniqueKeyword) {
                        throw unsupported(info.file, node, '`unique symbol`');
                    }
                    node.forEachChild(visit);
                };
                if (unit.variable) {
                    visit(unit.variable);
                } else {
                    unit.statement.forEachChild(visit);
                }
                references.set(unit, sites);
            }
        }
        const symbols = this._checker.getSymbolAtLocation(identifiers.map(s => s.node));
        for (let i = 0; i < identifiers.length; i++) {
            identifiers[i].symbol = symbols[i];
        }
        info.references = references;
        return references;
    }

    /** Whether `name` is declared globally, so a bundled declaration of that name would shadow it. */
    public hasGlobalName(name: string): boolean {
        let has = this._globalNames.get(name);
        if (has === undefined) {
            has = this._checker.resolveName(name, SymbolFlags.All) !== undefined;
            this._globalNames.set(name, has);
        }
        return has;
    }

    /** Resolves the global-name lookups of `names` in one request. */
    public prefetchGlobalNames(names: Iterable<string>) {
        const missing = [...new Set(names)].filter(n => !this._globalNames.has(n));
        const symbols = this._api.batch(...missing.map(n => this._checker.resolveName.gen(n, SymbolFlags.All)));
        for (let i = 0; i < missing.length; i++) {
            this._globalNames.set(missing[i], symbols[i] !== undefined);
        }
    }
}

/** Text output that separates declarations by exactly one blank line. */
class Writer {
    private _text = '';
    private _previousLineIsBlank = true;
    private _currentLineIsBlank = true;

    public write(text: string) {
        let lineStart = 0;
        for (;;) {
            const newLine = text.indexOf('\n', lineStart);
            const line = newLine < 0 ? text.substring(lineStart) : text.substring(lineStart, newLine);
            if (/\S/.test(line)) {
                this._currentLineIsBlank = false;
            }
            if (newLine < 0) {
                break;
            }
            this._previousLineIsBlank = this._currentLineIsBlank;
            this._currentLineIsBlank = true;
            lineStart = newLine + 1;
        }
        this._text += text;
    }

    public writeLine(text = '') {
        this.write(`${text}\n`);
    }

    public ensureNewLine() {
        if (this._text.length > 0 && !this._text.endsWith('\n')) {
            this.write('\n');
        }
    }

    public ensureSkippedLine() {
        this.ensureNewLine();
        if (!this._previousLineIsBlank) {
            this.write('\n');
        }
    }

    public toString() {
        return this._text;
    }
}

/** The entities of one bundled file: what its entry exports and everything those declarations reference. */
class Bundle {
    /** In order of discovery, which decides the `_N` suffixes on name collisions. */
    private readonly _entities: Entity[] = [];
    private readonly _registered = new Set<Entity>();
    private readonly _byKey = new Map<string, Entity>();
    private readonly _siteEntities = new Map<Node, Entity | undefined>();
    private readonly _namespaceMembers = new Map<NamespaceEntity, [name: string, entity: Entity][]>();
    private readonly _directiveModules = new Set<ModuleInfo>();

    public constructor(
        private readonly _declarations: DeclarationProgram,
        private readonly _entry: ModuleInfo
    ) {}

    public generate(): string {
        for (const [name, entity] of this._exportedEntities(this._entry, true)) {
            this._register(entity);
            entity.exportNames.add(name);
        }
        const seen = new Set<Entity>();
        for (const entity of [...this._entities]) {
            this._collectReferences(entity, seen);
        }
        this._assignNames();
        return this._emit();
    }

    private _register(entity: Entity) {
        if (!this._registered.has(entity)) {
            this._registered.add(entity);
            this._entities.push(entity);
        }
    }

    private _symbolEntity(module: ModuleInfo, name: string): SymbolEntity {
        const key = `s:${module.fileName}#${name}`;
        let entity = this._byKey.get(key) as SymbolEntity | undefined;
        if (!entity) {
            entity = {
                kind: 'symbol',
                module,
                units: module.locals.get(name)!,
                localName: name,
                exportNames: new Set()
            };
            this._byKey.set(key, entity);
        }
        return entity;
    }

    private _namespaceEntity(module: ModuleInfo, localName: string, exported: boolean): NamespaceEntity {
        const key = `n:${module.fileName}`;
        let entity = this._byKey.get(key) as NamespaceEntity | undefined;
        if (!entity) {
            entity = { kind: 'namespace', module, exported, localName, exportNames: new Set() };
            this._byKey.set(key, entity);
        }
        return entity;
    }

    private _importEntity(
        importKind: ImportEntity['importKind'],
        modulePath: string,
        exportName: string,
        typeOnly: boolean
    ): ImportEntity {
        const key = `i:${modulePath}:${importKind === 'star' ? '*' : exportName}`;
        let entity = this._byKey.get(key) as ImportEntity | undefined;
        if (!entity) {
            entity = {
                kind: 'import',
                importKind,
                modulePath,
                exportName,
                typeOnlyEverywhere: typeOnly,
                localName: exportName,
                exportNames: new Set()
            };
            this._byKey.set(key, entity);
        } else if (!typeOnly) {
            entity.typeOnlyEverywhere = false;
        }
        return entity;
    }

    /**
     * The exports of `module` in declaration order, followed by the ones of the modules it star-exports.
     * Re-exports of declarations stripped as `@internal` have no target and are left out like the declaration.
     */
    private _exportedEntities(module: ModuleInfo, isEntry: boolean): [string, Entity][] {
        const result = new Map<string, Entity>();
        const visited = new Set<ModuleInfo>();
        const collect = (current: ModuleInfo) => {
            if (visited.has(current)) {
                return;
            }
            visited.add(current);
            if (isEntry) {
                this._directiveModules.add(current);
            }
            for (const [name, target] of current.exports) {
                if (!result.has(name)) {
                    const entity = this._resolveExportTarget(current, target);
                    if (entity) {
                        result.set(name, entity);
                    }
                }
            }
            for (const star of current.stars) {
                collect(this._bundledModule(current, star, 'a star export of an external module'));
            }
        };
        collect(module);
        return [...result];
    }

    private _bundledModule(module: ModuleInfo, specifier: StringLiteral, what: string): ModuleInfo {
        const ref = this._declarations.resolveModule(module, specifier);
        if ('external' in ref) {
            throw unsupported(module.file, specifier, what);
        }
        return ref.module;
    }

    private _resolveExportTarget(module: ModuleInfo, target: ExportTarget): Entity | undefined {
        switch (target.kind) {
            case 'local':
                return this._resolveLocal(module, target.name);
            case 'reexport': {
                const ref = this._declarations.resolveModule(module, target.specifier);
                return 'external' in ref
                    ? this._importEntity('named', ref.external, target.name, false)
                    : this._resolveExport(ref.module, target.name, new Set());
            }
            case 'namespace':
                return this._namespaceEntity(
                    this._bundledModule(module, target.specifier, 'a namespace export of an external module'),
                    target.name,
                    true
                );
        }
    }

    private _resolveExport(module: ModuleInfo, name: string, visited: Set<ModuleInfo>): Entity | undefined {
        if (visited.has(module)) {
            return undefined;
        }
        visited.add(module);
        for (const [exportName, target] of module.exports) {
            if (exportName === name) {
                return this._resolveExportTarget(module, target);
            }
        }
        for (const star of module.stars) {
            const entity = this._resolveExport(
                this._bundledModule(module, star, 'a star export of an external module'),
                name,
                visited
            );
            if (entity) {
                return entity;
            }
        }
        return undefined;
    }

    private _resolveLocal(module: ModuleInfo, name: string): Entity | undefined {
        if (module.locals.has(name)) {
            return this._symbolEntity(module, name);
        }
        const binding = module.imports.get(name);
        if (!binding) {
            return undefined;
        }
        const ref = this._declarations.resolveModule(module, binding.specifier);
        if ('external' in ref) {
            return binding.name === '*'
                ? this._importEntity('star', ref.external, name, binding.typeOnly)
                : this._importEntity('named', ref.external, binding.name, binding.typeOnly);
        }
        return binding.name === '*'
            ? this._namespaceEntity(ref.module, name, false)
            : this._resolveExport(ref.module, binding.name, new Set());
    }

    private _siteEntity(module: ModuleInfo, site: ReferenceSite): Entity | undefined {
        if (this._siteEntities.has(site.node)) {
            return this._siteEntities.get(site.node);
        }
        let entity: Entity | undefined;
        const node = site.node;
        if (isImportTypeNode(node)) {
            const argument = isLiteralTypeNode(node.argument) ? node.argument.literal : undefined;
            const qualifier = node.qualifier ? leftmostIdentifier(node.qualifier) : undefined;
            if (!argument || !isStringLiteral(argument) || !qualifier) {
                throw unsupported(module.file, node, 'an `import()` type without a qualified name');
            }
            const ref = this._declarations.resolveModule(module, argument);
            entity =
                'external' in ref
                    ? this._importEntity('named', ref.external, qualifier.text, false)
                    : this._resolveExport(ref.module, qualifier.text, new Set());
            if (!entity) {
                throw new Error(
                    `${location(module.file, node)}: '${qualifier.text}' is not exported by '${argument.text}'`
                );
            }
        } else {
            entity = this._symbolSiteEntity(module, node, site.symbol);
        }
        this._siteEntities.set(node, entity);
        return entity;
    }

    private _symbolSiteEntity(module: ModuleInfo, node: Identifier, symbol: TsSymbol | undefined) {
        // symbols declared elsewhere are globals or library types the bundle can reference by name
        if (!symbol || !symbol.declarations.some(d => d.path === module.file.path)) {
            return undefined;
        }
        if (symbol.flags & SymbolFlags.Alias) {
            const entity = this._resolveLocal(module, symbol.name);
            if (!entity) {
                throw new Error(
                    `${location(module.file, node)}: '${symbol.name}' does not resolve to a declaration, ` +
                        'it may reference an @internal declaration'
                );
            }
            return entity;
        }
        if (!module.locals.has(symbol.name)) {
            return undefined;
        }
        const isTopLevel = symbol.declarations.some(handle => {
            if (handle.path !== module.file.path) {
                return false;
            }
            const declaration = handle.resolve();
            return (
                declaration !== undefined &&
                (declaration.parent === module.file ||
                    (declaration.kind === SyntaxKind.VariableDeclaration &&
                        declaration.parent?.parent?.parent === module.file))
            );
        });
        return isTopLevel ? this._symbolEntity(module, symbol.name) : undefined;
    }

    private _collectReferences(entity: Entity, seen: Set<Entity>) {
        if (seen.has(entity)) {
            return;
        }
        seen.add(entity);
        const visit = (referenced: Entity) => {
            this._register(referenced);
            this._collectReferences(referenced, seen);
        };
        if (entity.kind === 'symbol') {
            this._directiveModules.add(entity.module);
            const references = this._declarations.references(entity.module);
            for (const unit of entity.units) {
                for (const site of references.get(unit)!) {
                    const referenced = this._siteEntity(entity.module, site);
                    if (referenced) {
                        visit(referenced);
                    }
                }
            }
        } else if (entity.kind === 'namespace') {
            this._directiveModules.add(entity.module);
            const members = this._exportedEntities(entity.module, false);
            this._namespaceMembers.set(entity, members);
            for (const [, member] of members) {
                visit(member);
            }
        }
    }

    private _assignNames() {
        const usedNames = new Set<string>();
        for (const entity of this._entities) {
            for (const name of entity.exportNames) {
                if (usedNames.has(name)) {
                    throw new Error(`${this._entry.fileName} has two exports with the name '${name}'`);
                }
                usedNames.add(name);
            }
        }
        const idealName = (entity: Entity) => {
            const name = entity.exportNames.size === 1 ? [...entity.exportNames][0] : entity.localName;
            return name.split('.')[0];
        };
        this._declarations.prefetchGlobalNames(this._entities.map(idealName));
        for (const entity of this._entities) {
            const ideal = idealName(entity);
            if (entity.exportNames.has(ideal) && !this._declarations.hasGlobalName(ideal)) {
                entity.nameForEmit = ideal;
                continue;
            }
            let suffix = 1;
            let name = ideal;
            while (usedNames.has(name) || this._declarations.hasGlobalName(name)) {
                name = `${ideal}_${++suffix}`;
            }
            entity.nameForEmit = name;
            usedNames.add(name);
        }
    }

    private static _isInlineExport(entity: Entity) {
        if (entity.kind === 'namespace') {
            return entity.exported;
        }
        return entity.kind === 'symbol' && entity.exportNames.size === 1 && entity.exportNames.has(entity.nameForEmit!);
    }

    private _emit(): string {
        const writer = new Writer();
        const typeDirectives = new Set<string>();
        const libDirectives = new Set<string>();
        for (const module of this._directiveModules) {
            for (const directive of module.file.typeReferenceDirectives) {
                typeDirectives.add(directive.fileName);
            }
            for (const directive of module.file.libReferenceDirectives) {
                libDirectives.add(directive.fileName);
            }
        }
        for (const directive of [...typeDirectives].sort(compareOrdinal)) {
            writer.writeLine(`/// <reference types="${directive}" />`);
        }
        for (const directive of [...libDirectives].sort(compareOrdinal)) {
            writer.writeLine(`/// <reference lib="${directive}" />`);
        }
        writer.ensureSkippedLine();

        const keys = new Map(this._entities.map(e => [e, sortKey(e.nameForEmit!)]));
        const sorted = [...this._entities].sort((a, b) => compareOrdinal(keys.get(a)!, keys.get(b)!));
        for (const entity of sorted) {
            if (entity.kind === 'import') {
                writer.writeLine(Bundle._importText(entity));
            }
        }
        writer.ensureSkippedLine();

        for (const entity of sorted) {
            const inline = Bundle._isInlineExport(entity);
            if (entity.kind === 'symbol') {
                for (const unit of entity.units) {
                    writer.ensureSkippedLine();
                    writer.write(normalizeIndentation(this._declarationText(entity, unit, inline)));
                    writer.ensureNewLine();
                }
            } else if (entity.kind === 'namespace') {
                const members = this._namespaceMembers
                    .get(entity)!
                    .map(([name, member]) =>
                        member.nameForEmit === name ? `        ${name}` : `        ${member.nameForEmit} as ${name}`
                    );
                writer.ensureSkippedLine();
                writer.writeLine(`${inline ? 'export ' : ''}declare namespace ${entity.nameForEmit} {`);
                writer.writeLine('    export {');
                writer.writeLine(members.join(',\n'));
                writer.writeLine('    }');
                writer.writeLine('}');
            }
            if (!inline) {
                for (const name of [...entity.exportNames].sort(compareOrdinal)) {
                    writer.writeLine(
                        entity.nameForEmit === name
                            ? `export { ${name} }`
                            : `export { ${entity.nameForEmit} as ${name} }`
                    );
                }
            }
            writer.ensureSkippedLine();
        }
        writer.ensureSkippedLine();
        writer.writeLine('export { }');
        return writer.toString();
    }

    private static _importText(entity: ImportEntity) {
        const keyword = entity.typeOnlyEverywhere ? 'import type' : 'import';
        if (entity.importKind === 'star') {
            return `${keyword} * as ${entity.nameForEmit} from '${entity.modulePath}';`;
        }
        const binding =
            entity.nameForEmit === entity.exportName
                ? entity.exportName
                : `${entity.exportName} as ${entity.nameForEmit}`;
        return `${keyword} { ${binding} } from '${entity.modulePath}';`;
    }

    private _declarationText(entity: SymbolEntity, unit: DeclarationUnit, inline: boolean): string {
        const file = entity.module.file;
        const text = file.text;
        const statement = unit.statement;
        const splices: TextSplice[] = [];
        for (const site of this._declarations.references(entity.module).get(unit)!) {
            const referenced = this._siteEntity(entity.module, site);
            if (!referenced) {
                continue;
            }
            const node = site.node;
            if (isImportTypeNode(node)) {
                splices.push({
                    start: node.getStart(file),
                    end: leftmostIdentifier(node.qualifier!)!.end,
                    text: referenced.nameForEmit!
                });
            } else if (node.text !== referenced.nameForEmit) {
                splices.push({ start: node.getStart(file), end: node.end, text: referenced.nameForEmit! });
            }
        }
        const name = (unit.variable ?? (statement as Statement & { name: Identifier })).name as Identifier;
        if (name.text !== entity.nameForEmit) {
            splices.push({ start: name.getStart(file), end: name.end, text: entity.nameForEmit! });
        }

        const prefix = `${inline ? 'export ' : ''}declare `;
        const jsDoc = statement.jsDoc;
        if (unit.variable) {
            const list = (statement as VariableStatement).declarationList;
            const listPrefix = text.substring(list.getStart(file), list.declarations[0].getStart(file));
            let comment = '';
            if (jsDoc?.length) {
                const last = jsDoc[jsDoc.length - 1];
                comment = text.substring(skipWhitespace(text, last.pos), last.end);
                if (!/\r?\n\s*$/.test(comment)) {
                    comment += '\n';
                }
            }
            const start = unit.variable.getStart(file);
            const body = applySplices(
                text.substring(start, unit.variable.end),
                splices.map(s => ({ ...s, start: s.start - start, end: s.end - start }))
            );
            return `${comment}${prefix}${listPrefix}${body};`;
        }

        const declarationStart = statement.getStart(file);
        const modifiers = statement.getModifiers() ?? [];
        if (modifiers.length > 0) {
            const kept = modifiers
                .filter(
                    m =>
                        m.kind !== SyntaxKind.ExportKeyword &&
                        m.kind !== SyntaxKind.DeclareKeyword &&
                        m.kind !== SyntaxKind.DefaultKeyword
                )
                .map(m => `${m.getText(file)} `);
            splices.push({
                start: modifiers[0].getStart(file),
                end: skipWhitespace(text, modifiers[modifiers.length - 1].end),
                text: prefix + kept.join('')
            });
        } else {
            splices.push({ start: declarationStart, end: declarationStart, text: prefix });
        }
        const start = jsDoc?.length ? skipWhitespace(text, jsDoc[0].pos) : declarationStart;
        return applySplices(
            text.substring(start, statement.end),
            splices.map(s => ({ ...s, start: s.start - start, end: s.end - start }))
        );
    }
}

function sourceImportsError(entry: string, imports: string[]) {
    return new Error(
        `The declarations of ${entry} import TypeScript sources, list published packages in externalTypes:\n` +
            [...new Set(imports)].join('\n')
    );
}

/**
 * Bundles the per-file declarations reachable from each entry into one declaration file: every declaration
 * the entry exports or references is copied with its documentation, modules of `node_modules` and of
 * `externalTypes` stay imports, `export * as ns` becomes a namespace, and names that collide with another
 * declaration or a global get a `_N` suffix.
 * Fails when an entry of `externalTypes` is imported by none of the bundles, a misconfiguration or a sign
 * that the declarations were inlined.
 */
export function bundleDts(bundles: DtsBundle[], options: DtsBundleOptions): void {
    const externalTypes = (options.externalTypes ?? []).map(toExternalTypeModule);
    const api = new API({ cwd: path.dirname(options.tsconfigPath) });
    try {
        const parsed = api.parseConfigFile(options.tsconfigPath);
        if (parsed.errors.length > 0) {
            throw new Error(parsed.errors.map(formatDiagnostic).join('\n'));
        }
        // the declaration files of the project contribute globals, like the numeric type aliases
        const roots = [...bundles.map(b => b.entry), ...parsed.fileNames.filter(f => declarationFile.test(f))];
        const program = api.createProgram(roots, parsed.options);
        const declarations = new DeclarationProgram(api, program, program.getProject().checker, externalTypes);

        const outputs: [file: string, text: string][] = [];
        for (const bundle of bundles) {
            const text = new Bundle(declarations, declarations.module(bundle.entry)).generate();
            if (declarations.sourceImports.length > 0) {
                throw sourceImportsError(bundle.entry, declarations.sourceImports);
            }
            outputs.push([bundle.outFile, text]);
        }

        for (const [outFile, text] of outputs) {
            fs.mkdirSync(path.dirname(outFile), { recursive: true });
            fs.writeFileSync(outFile, text);
            const parsedOutput = api.createSourceFile(outFile, text).sourceFile;
            const unresolved = unresolvedRelativeImports(outFile, parsedOutput, path.dirname(outFile));
            if (unresolved.length > 0) {
                throw new Error(
                    `${outFile} imports modules that are not part of the package: ${unresolved.join(', ')}`
                );
            }
            // the programs of the workspace, which alone consume private packages, declare the numeric types
            const familyTypes = workspacePackageOf(outFile)?.isPrivate ? [] : numericFamilyTypeReferences(parsedOutput);
            if (familyTypes.length > 0) {
                throw new Error(
                    `${outFile} exposes internal numeric types (mark the members @internal): ${familyTypes.join(', ')}`
                );
            }
            console.log('DTS bundled', outFile);
        }
        const unmatched = externalTypes.filter(m => m.count === 0).map(m => m.declared);
        if (unmatched.length > 0) {
            throw new Error(
                `externalTypes ${unmatched.join(', ')} never matched an import of the declarations; ` +
                    'they may have been inlined'
            );
        }
    } finally {
        api.close();
    }
}
