/**
 * The TypeScript 7 API surface the transpiler uses, as one namespace: the syntax tree
 * (`typescript/ast`, including guards and the node factory) and the type system enums and object
 * types of the checker (`typescript/sync`).
 */
export * from 'typescript/ast';
export type {
    Checker,
    CompilerOptions,
    GenericType,
    InterfaceType,
    IntersectionType,
    LiteralType,
    NumberLiteralType,
    ObjectType,
    Program,
    Signature,
    StringLiteralType,
    Symbol,
    TupleTypeReference,
    Type,
    TypeParameter,
    TypeReference,
    UnionOrIntersectionType,
    UnionType
} from 'typescript/sync';
export {
    DiagnosticCategory,
    NodeBuilderFlags,
    ObjectFlags,
    SignatureKind,
    SymbolFlags,
    TypeFlags
} from 'typescript/sync';

import type {
    ClassDeclaration,
    ClassExpression,
    Declaration,
    DeclarationName,
    Node,
    StringLiteralLikeNode,
    TemplateLiteralLikeNode
} from 'typescript/ast';
import { isClassDeclaration, isClassExpression } from 'typescript/ast/is';

/** A declaration that may carry a name; the TS 7 typings declare `name` on the concrete declaration kinds only. */
export type NamedDeclaration = Declaration & { readonly name?: DeclarationName };

export function isClassLike(node: Node): node is ClassDeclaration | ClassExpression {
    return isClassDeclaration(node) || isClassExpression(node);
}

const leadingByteOrderMark = /^(?:\uFEFF|\\u[fF][eE][fF][fF]|\\u\{0*[fF][eE][fF][fF]\})/;

/**
 * The cooked text of a string or template literal. The TypeScript 7.1 API strips a leading U+FEFF (literal
 * or escaped) from `text`; it is restored from the source text, which follows the opening delimiter.
 */
export function literalText(node: StringLiteralLikeNode | TemplateLiteralLikeNode): string {
    const text = node.text;
    if (text.startsWith('\uFEFF') || !leadingByteOrderMark.test(node.getText().substring(1))) {
        return text;
    }
    return `\uFEFF${text}`;
}
