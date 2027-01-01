import { type Node, type NodeArray, type SourceFile, type Statement, SyntaxKind } from 'typescript/ast';
import {
    canHaveModifiers,
    isClassDeclaration,
    isConstructorDeclaration,
    isEnumDeclaration,
    isExportDeclaration,
    isIdentifier,
    isInterfaceDeclaration,
    isModuleBlock,
    isModuleDeclaration,
    isNamedExports,
    isStringLiteral,
    isTypeAliasDeclaration,
    isTypeLiteralNode,
    isVariableStatement
} from 'typescript/ast/is';

/** The elements of `node` that get a line of their own, `undefined` if the whole node is one line. */
function elementsOf(node: Node): NodeArray<Node> | undefined {
    if (isClassDeclaration(node) || isInterfaceDeclaration(node) || isEnumDeclaration(node)) {
        return node.members;
    }
    if (isModuleDeclaration(node) && node.body && isModuleBlock(node.body)) {
        return node.body.statements;
    }
    if (isExportDeclaration(node) && node.exportClause && isNamedExports(node.exportClause)) {
        return node.exportClause.elements;
    }
    if (isTypeAliasDeclaration(node) && isTypeLiteralNode(node.type)) {
        return node.type.members;
    }
    return undefined;
}

/** The text between `start` and `end` within `node` on one line, without comments. */
function onOneLine(file: SourceFile, node: Node, start: number, end: number): string {
    // the text between child nodes has keywords, punctuation and comments, but never a string
    const clean = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ' ').replace(/\s+/g, ' ');
    let result = '';
    let position = start;
    node.forEachChild(child => {
        const childStart = child.getStart(file);
        if (childStart >= position && child.end <= end) {
            result += clean(file.text.substring(position, childStart)) + onOneLine(file, child, childStart, child.end);
            position = child.end;
        }
    });
    const rest = file.text.substring(position, end);
    const isStringOrTemplate = position === start && /^['"`}]/.test(rest) && node.end === end;
    return result + (isStringOrTemplate ? rest : clean(rest));
}

/** A private constructor stays, because it says that the class cannot be created from outside. */
function isPrivate(node: Node) {
    return (
        canHaveModifiers(node) &&
        !isConstructorDeclaration(node) &&
        (node.getModifiers()?.some(m => m.kind === SyntaxKind.PrivateKeyword) ?? false)
    );
}

function nameOf(statement: Statement): string {
    const named = isVariableStatement(statement) ? statement.declarationList.declarations[0] : statement;
    const name = (named as { name?: Node }).name;
    return name && (isIdentifier(name) || isStringLiteral(name)) ? name.text : '';
}

/** Statements by name, overloads and merged declarations in their order; those without a name first, by their text. */
function sortedStatements(file: SourceFile, statements: readonly Statement[]): Statement[] {
    const keyed = statements.map(statement => {
        const name = nameOf(statement);
        return {
            statement,
            name,
            text: name ? '' : onOneLine(file, statement, statement.getStart(file), statement.end)
        };
    });
    const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    return keyed.sort((a, b) => compare(a.name, b.name) || compare(a.text, b.text)).map(k => k.statement);
}

function linesOf(file: SourceFile, node: Node, indent: string): string[] {
    const start = node.getStart(file);
    const elements = elementsOf(node);
    if (!elements) {
        return [indent + onOneLine(file, node, start, node.end).trim()];
    }
    const nested = `${indent}    `;
    let lines: string[];
    if (isModuleDeclaration(node)) {
        lines = sortedStatements(file, elements as NodeArray<Statement>).flatMap(s => linesOf(file, s, nested));
    } else {
        lines = elements.filter(e => !isPrivate(e)).flatMap(e => linesOf(file, e, nested));
    }
    if (isEnumDeclaration(node) || isExportDeclaration(node)) {
        lines = lines.map(l => `${l},`);
    }
    if (isExportDeclaration(node)) {
        lines.sort();
    }
    return [
        indent + onOneLine(file, node, start, elements.pos).trim(),
        ...lines,
        indent + onOneLine(file, node, elements.end, node.end).trim()
    ];
}

/**
 * The public API in a declaration file: one member per line, without comments and private members. The top-level
 * declarations are sorted by name, so the order of the modules in a bundle makes no difference.
 */
export function apiLines(file: SourceFile): string[] {
    const statements = file.statements.filter(
        // `export {}` only marks the file as a module
        s => !isExportDeclaration(s) || !s.exportClause || elementsOf(s)?.length !== 0
    );
    return sortedStatements(file, statements).flatMap(s => linesOf(file, s, ''));
}
