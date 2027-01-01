import { type Node, type NodeArray, type SourceFile, SyntaxKind } from 'typescript/ast';
import {
    canHaveModifiers,
    isClassDeclaration,
    isConstructorDeclaration,
    isEnumDeclaration,
    isExportDeclaration,
    isIdentifier,
    isInterfaceDeclaration,
    isModuleDeclaration,
    isSourceFile,
    isStringLiteral,
    isTypeAliasDeclaration,
    isTypeLiteralNode,
    isVariableDeclaration
} from 'typescript/ast/is';
import {
    type API,
    type Checker,
    ModuleKind,
    ModuleResolutionKind,
    SymbolFlags,
    type Symbol as TsSymbol
} from 'typescript/sync';

/** A declaration file and the names users import it by. */
export interface ApiEntry {
    file: string;
    importNames: string[];
}

/** An export under the name users reach it by. */
interface ApiExport {
    name: string;
    declarations: Node[];
    /** The exports of a namespace. */
    nested?: ApiExport[];
    /** Where the export is listed, if not here. */
    reference?: string;
}

/** The elements of `node` that get a line of their own, `undefined` if the whole node is one line. */
function elementsOf(node: Node): NodeArray<Node> | undefined {
    if (isClassDeclaration(node) || isInterfaceDeclaration(node) || isEnumDeclaration(node)) {
        return node.members;
    }
    if (isTypeAliasDeclaration(node) && isTypeLiteralNode(node.type)) {
        return node.type.members;
    }
    return undefined;
}

/** A private constructor stays, because it says that the class cannot be created from outside. */
function isPrivate(node: Node) {
    return (
        canHaveModifiers(node) &&
        !isConstructorDeclaration(node) &&
        (node.getModifiers()?.some(m => m.kind === SyntaxKind.PrivateKeyword) ?? false)
    );
}

function compare(a: string, b: string) {
    return a < b ? -1 : a > b ? 1 : 0;
}

class ApiLister {
    /** The places where the exports are listed, by their first declaration. */
    private readonly _listed = new Map<Node, string>();
    /** The public names of the declarations a bundler had to rename. */
    private readonly _renamed = new Map<string, string>();
    /** The path of the exports of the module that is being listed. */
    private _module = '';
    private readonly _packageRoot: string;
    private readonly _entries: ApiEntry[];
    private readonly _checker: Checker;

    public constructor(api: API, packageRoot: string, entries: ApiEntry[]) {
        this._packageRoot = packageRoot;
        this._entries = entries;
        const program = api.createProgram(
            entries.map(e => e.file),
            // the exports can be followed without knowing the types of the platform
            { noLib: true, types: [], module: ModuleKind.ESNext, moduleResolution: ModuleResolutionKind.Bundler }
        );
        this._checker = program.getProject().checker;
    }

    public list(): string[] {
        const modules = this._entries.map(({ file, importNames }) => {
            const symbol = this._checker.getSymbolOfSourceFile(file);
            this._module = `import('${importNames[0]}').`;
            return { importNames, exports: symbol ? this._exportsOf(symbol, this._module) : [] };
        });
        return modules
            .filter(m => m.exports.length > 0)
            .flatMap(m => [
                `// import from ${m.importNames.map(n => `'${n}'`).join(', ')}`,
                ...this._linesOfExports(m.exports, '')
            ]);
    }

    private _exportsOf(module: TsSymbol, path: string): ApiExport[] {
        return [...this._checker.getExportsOfModule(module)]
            .map(s => this._export(s, path))
            .sort((a, b) => Number(!!a.nested) - Number(!!b.nested) || compare(a.name, b.name));
    }

    private _export(exported: TsSymbol, path: string): ApiExport {
        const name = exported.name;
        const symbol = exported.flags & SymbolFlags.Alias ? this._checker.getAliasedSymbol(exported) : exported;
        const declarations = symbol.declarations.map(d => d.resolve()).filter(d => d !== undefined) as Node[];
        const first = declarations[0];
        if (!first?.getSourceFile().fileName.startsWith(`${this._packageRoot}/`)) {
            return { name, declarations: [], reference: this._importOf(exported) };
        }
        const listed = this._listed.get(first);
        if (listed) {
            const isHere = listed.startsWith(this._module);
            return { name, declarations: [], reference: isHere ? listed.substring(this._module.length) : listed };
        }
        this._listed.set(first, path + name);
        if (isSourceFile(first) || isModuleDeclaration(first)) {
            return { name, declarations: [], nested: this._exportsOf(symbol, `${path}${name}.`) };
        }
        if (symbol.name !== name) {
            this._renamed.set(symbol.name, name);
        }
        return { name, declarations };
    }

    /** The package that an export is passed on from. */
    private _importOf(exported: TsSymbol): string {
        let node = exported.declarations[0]?.resolve() as Node | undefined;
        while (node && !isExportDeclaration(node)) {
            node = node.parent;
        }
        const from = node?.moduleSpecifier;
        if (!from || !isStringLiteral(from)) {
            throw new Error(`Cannot find the declaration of the export '${exported.name}'`);
        }
        return `import('${from.text}').${exported.name}`;
    }

    private _linesOfExports(exports: ApiExport[], indent: string): string[] {
        return exports.flatMap(({ name, declarations, nested, reference }) => {
            if (reference) {
                return [`${indent}${name} = ${reference};`];
            }
            if (nested) {
                return [`${indent}namespace ${name} {`, ...this._linesOfExports(nested, `${indent}    `), `${indent}}`];
            }
            return declarations.flatMap(d => this._linesOf(isVariableDeclaration(d) ? d.parent.parent : d, indent));
        });
    }

    private _linesOf(node: Node, indent: string): string[] {
        const file = node.getSourceFile();
        const start = node.getStart(file);
        const text = (from: number, to: number) => this._onOneLine(file, node, from, to).trim();
        const withoutKeywords = (line: string) => line.replace(/^(export )?(default )?(declare )?/, '');
        const elements = elementsOf(node);
        if (!elements) {
            return [indent + withoutKeywords(text(start, node.end))];
        }
        const end = isEnumDeclaration(node) ? ',' : '';
        return [
            indent + withoutKeywords(text(start, elements.pos)),
            ...elements
                .filter(e => !isPrivate(e))
                .map(e => `${indent}    ${this._onOneLine(file, e, e.getStart(file), e.end).trim()}${end}`),
            indent + text(elements.end, node.end)
        ];
    }

    /** The text between `start` and `end` within `node` on one line, without comments. */
    private _onOneLine(file: SourceFile, node: Node, start: number, end: number): string {
        if (isIdentifier(node)) {
            return this._renamed.get(node.text) ?? node.text;
        }
        // the text between child nodes has keywords, punctuation and comments, but never a string
        const clean = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ' ').replace(/\s+/g, ' ');
        let result = '';
        let position = start;
        node.forEachChild(child => {
            const childStart = child.getStart(file);
            if (childStart >= position && child.end <= end) {
                result +=
                    clean(file.text.substring(position, childStart)) +
                    this._onOneLine(file, child, childStart, child.end);
                position = child.end;
            }
        });
        const rest = file.text.substring(position, end);
        const isStringOrTemplate = position === start && /^['"`}]/.test(rest) && node.end === end;
        return result + (isStringOrTemplate ? rest : clean(rest));
    }
}

/**
 * The public API of a package as users reach it: every export of the `entries` under its public name, in its
 * namespace, with one member per line, without comments and private members. Exports are sorted by name. An export that
 * can be reached in several ways is listed once, the other places refer to it.
 */
export function apiLines(api: API, packageRoot: string, entries: ApiEntry[]): string[] {
    return new ApiLister(api, packageRoot, entries).list();
}
