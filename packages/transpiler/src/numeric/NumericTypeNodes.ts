import type TypeQueries from '../TypeQueries';
import * as ts from '../typescript';
import { NumericKind } from './NumericKind';

/**
 * Reads the numeric family types (`int8`, `uint8`, `int16`, `uint16`, `int32`/`int`, `uint32`,
 * `float32`, declared in `types/numeric.d.ts`) off written type nodes.
 *
 * The checker resolves the aliases to plain `number` without an alias symbol, so the family type
 * of a declaration is only visible in its type node. A name counts as a family type only when the
 * checker resolves it to the global alias: a type of the same name declared in a module is not one.
 */
export class NumericTypeNodes {
    private constructor() {}

    private static readonly _familyKinds: ReadonlyMap<string, NumericKind> = new Map([
        ['int8', NumericKind.Int8],
        ['uint8', NumericKind.Uint8],
        ['int16', NumericKind.Int16],
        ['uint16', NumericKind.Uint16],
        ['int32', NumericKind.Int32],
        ['int', NumericKind.Int32],
        ['uint32', NumericKind.Uint32],
        ['float32', NumericKind.Float32]
    ]);

    /**
     * The family kind `typeNode` names, through parentheses and a union with `null`/`undefined`
     * (`int32 | null` is `Int32`); `None` for every other type node.
     */
    public static kindOf(types: TypeQueries, typeNode: ts.Node | undefined): NumericKind {
        const inner = NumericTypeNodes.withoutNullable(typeNode);
        if (!inner || !ts.isTypeReferenceNode(inner) || !ts.isIdentifier(inner.typeName)) {
            return NumericKind.None;
        }
        const kind = NumericTypeNodes._familyKinds.get(inner.typeName.text);
        if (kind === undefined || !NumericTypeNodes._isGlobalAlias(types, inner.typeName)) {
            return NumericKind.None;
        }
        return kind;
    }

    /** `typeNode` without parentheses and without `null`/`undefined` members of a union of one other type. */
    public static withoutNullable(typeNode: ts.Node | undefined): ts.Node | undefined {
        let node = typeNode;
        while (node) {
            if (ts.isParenthesizedTypeNode(node)) {
                node = node.type;
                continue;
            }
            if (ts.isUnionTypeNode(node)) {
                const others = node.types.filter(t => !NumericTypeNodes._isNullOrUndefined(t));
                if (others.length === 1 && others.length !== node.types.length) {
                    node = others[0];
                    continue;
                }
            }
            break;
        }
        return node;
    }

    /**
     * The type-argument nodes of a written generic type, positionally matching the checker's type
     * arguments: `Array<T>`, `Map<K, V>`, `Set<T>`, ..., `T[]` and the element types of a tuple
     * `[K, V]`; `undefined` for other nodes.
     */
    public static typeArgumentNodes(typeNode: ts.Node | undefined): readonly ts.TypeNode[] | undefined {
        const inner = NumericTypeNodes.withoutNullable(typeNode);
        if (!inner) {
            return undefined;
        }
        if (ts.isArrayTypeNode(inner)) {
            return [inner.elementType];
        }
        if (ts.isTupleTypeNode(inner)) {
            return inner.elements.map(e => (ts.isNamedTupleMember(e) ? e.type : e));
        }
        if (ts.isTypeOperatorNode(inner) && inner.operator === ts.SyntaxKind.ReadonlyKeyword) {
            return NumericTypeNodes.typeArgumentNodes(inner.type);
        }
        if (ts.isTypeReferenceNode(inner) && inner.typeArguments) {
            return inner.typeArguments;
        }
        return undefined;
    }

    /** Whether `node` or any type node below it names a family type (used for public-API checks). */
    public static containsFamilyType(types: TypeQueries, node: ts.Node | undefined): boolean {
        if (!node) {
            return false;
        }
        let found = false;
        const visit = (n: ts.Node): void => {
            if (found) {
                return;
            }
            if (ts.isTypeReferenceNode(n) && NumericTypeNodes.kindOf(types, n) !== NumericKind.None) {
                found = true;
                return;
            }
            n.forEachChild(visit);
        };
        visit(node);
        return found;
    }

    /**
     * The written type of a declaration's value: the type node of a variable, parameter, property
     * or property signature, and the return type node of a function-like declaration (the
     * parameter type of a set accessor).
     */
    public static declaredTypeNode(declaration: ts.Declaration): ts.TypeNode | undefined {
        if (ts.isSetAccessorDeclaration(declaration)) {
            return declaration.parameters[0]?.type;
        }
        if (
            ts.isVariableDeclaration(declaration) ||
            ts.isParameterDeclaration(declaration) ||
            ts.isPropertyDeclaration(declaration) ||
            ts.isPropertySignatureDeclaration(declaration) ||
            ts.isFunctionLike(declaration)
        ) {
            return declaration.type as ts.TypeNode | undefined;
        }
        return undefined;
    }

    private static _isNullOrUndefined(node: ts.TypeNode): boolean {
        if (node.kind === ts.SyntaxKind.UndefinedKeyword) {
            return true;
        }
        return ts.isLiteralTypeNode(node) && node.literal.kind === ts.SyntaxKind.NullKeyword;
    }

    private static _isGlobalAlias(types: TypeQueries, name: ts.Identifier): boolean {
        const symbol = types.getSymbolAtLocation(name);
        if (!symbol || (symbol.flags & ts.SymbolFlags.TypeAlias) === 0) {
            return false;
        }
        const declaration = types.getDeclarations(symbol)?.[0];
        if (!declaration || !ts.isTypeAliasDeclaration(declaration)) {
            return false;
        }
        const file = declaration.getSourceFile();
        return (
            file.isDeclarationFile &&
            !ts.isExternalModule(file) &&
            declaration.type.kind === ts.SyntaxKind.NumberKeyword
        );
    }
}
