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

import type { ClassDeclaration, ClassExpression, Declaration, DeclarationName, Node } from 'typescript/ast';
import { isClassDeclaration, isClassExpression } from 'typescript/ast/is';

/** A declaration that may carry a name; the TS 7 typings declare `name` on the concrete declaration kinds only. */
export type NamedDeclaration = Declaration & { readonly name?: DeclarationName };

export function isClassLike(node: Node): node is ClassDeclaration | ClassExpression {
    return isClassDeclaration(node) || isClassExpression(node);
}
