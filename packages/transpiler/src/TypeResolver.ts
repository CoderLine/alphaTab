import type EmitterContextBase from './EmitterContextBase';
import * as cs from './ir/Ir';
import { primitiveTypeOfKind } from './numeric/NumericKind';
import { NumericKindAnalysis } from './numeric/NumericKindAnalysis';
import { NumericTypeNodes } from './numeric/NumericTypeNodes';
import { shouldSkip } from './TransformerHelpers';
import type TypeQueries from './TypeQueries';
import { NativeArrayType, TsBuiltin } from './typeRegistry';
import * as ts from './typescript';

/**
 * Encapsulates the six-strategy `getTypeFromTsType` cascade that maps a
 * TypeScript `ts.Type` (plus optional symbol / type-arguments / source
 * node) onto an IR `cs.TypeNode`. The resolver is pure type lookup:
 *  - `tsType` in, IR `TypeNode` out;
 *  - no symbol-cache writes, no IR mutations beyond constructing nodes,
 *    no buffer maintenance;
 *  - all callbacks into context-only helpers (`buildCoreNamespace`,
 *    `addNodeDiagnostics`, `makeIterableType`, ...) go through the
 *    bound `_ctx` reference.
 *
 * Behaviour is preserved verbatim from the original methods on
 * `CSharpEmitterContext` (now `EmitterContextBase`). The class mirrors
 * the `SmartCastResolver` pattern: bound to a context at construction
 * time so per-target overrides (Kotlin's `makeIterableType` etc.)
 * dispatch correctly through the strategy hooks.
 */
export default class TypeResolver {
    private readonly _ctx: EmitterContextBase;

    public constructor(ctx: EmitterContextBase) {
        this._ctx = ctx;
    }

    private get _types(): TypeQueries {
        return this._ctx.types;
    }

    /**
     * Top-level dispatch. Six strategies are tried in order:
     *  1. known-symbol lookup (resolves to a previously registered type),
     *  2. type-parameter shortcut,
     *  3. type-operator shortcut (`keyof T` collapses to string),
     *  4. primitive resolution (number/string/boolean/...),
     *  5. union/intersection resolution,
     *  6. unknown-symbol resolution (builtins + external/core types).
     *
     * Nullability is derived structurally at every IR-type construction
     * site via `checker.getNonNullableType(t) !== t`; no post-pass is
     * needed.
     */
    public getTypeFromTsType(
        node: cs.Node,
        tsType: ts.Type,
        tsSymbol?: ts.Symbol,
        typeArguments?: cs.LazyTypeRef[],
        typeNode?: ts.Node,
        numericTypeNode?: ts.Node
    ): cs.TypeNode | null {
        const familyType = this._resolveNumericFamilyType(tsType, numericTypeNode ?? typeNode);
        if (familyType) {
            return familyType;
        }
        const nativeArray = this._resolveNativeArray(node, tsType, numericTypeNode ?? typeNode);
        if (nativeArray) {
            return nativeArray;
        }
        const familyTuple = this._resolveFamilyTupleType(node, tsType, typeArguments);
        if (familyTuple) {
            return familyTuple;
        }

        // `Readonly<T>` only restricts writes at compile time; the runtime type is T.
        const readonlyTarget = this._getReadonlyTarget(tsType);
        if (readonlyTarget) {
            return this.getTypeFromTsType(node, readonlyTarget);
        }

        // An alias of a function type that this target does not have is written out.
        if (this._ctx.isFunctionType(tsType) && this._isSkippedForTarget(this._types.getAliasSymbol(tsType))) {
            return this.resolveFunctionTypeFromTsType(node, tsType);
        }

        let csType: cs.TypeNode | null = this.resolveKnownTypeSymbol(node, tsType, typeArguments);
        if (csType) {
            return csType;
        }

        if (this._types.isTypeParameter(tsType)) {
            return {
                nodeType: cs.SyntaxKind.TypeReference,
                parent: node.parent,
                tsNode: node.tsNode,
                reference: this._types.getSymbolOfType(tsType).name
            } as cs.TypeReference;
        }

        if (typeNode && ts.isTypeOperatorNode(typeNode)) {
            if (typeNode.operator === ts.SyntaxKind.KeyOfKeyword) {
                // `keyof typeof EnumType` is consumed by the special-case
                // enum bracket-access path in CSharpAstTransformer
                // (Enum[string] -> TypeHelper.parseEnum); the synthesized
                // keyof type itself is never emitted there. For every
                // other shape, emitting `string` silently is wrong (TS
                // would have narrowed to a string-literal union).
                const operand = typeNode.type;
                const isKeyofTypeofEnum =
                    ts.isTypeQueryNode(operand) &&
                    (() => {
                        const operandType = this._types.getTypeAtLocation(operand.exprName);
                        return (
                            (operandType.flags & ts.TypeFlags.Object) !== 0 &&
                            this._types.getSymbolOfType(operandType) !== undefined &&
                            (this._types.getSymbolOfType(operandType).flags & ts.SymbolFlags.Enum) !== 0
                        );
                    })();

                if (!isKeyofTypeofEnum && this.isNodeEmitted(node)) {
                    this._ctx.addNodeDiagnostics(
                        node,
                        'keyof T type operator is not supported. See SYNTAX.md for the workaround.',
                        ts.DiagnosticCategory.Error
                    );
                }
                return {
                    nodeType: cs.SyntaxKind.PrimitiveTypeNode,
                    type: cs.PrimitiveType.String,
                    isNullable: false
                } as cs.PrimitiveTypeNode;
            }
            return null;
        }

        csType = this.resolvePrimitiveType(node, tsType);
        if (csType) {
            return csType;
        }

        csType = this.resolveUnionType(node, tsType, typeArguments);
        if (csType) {
            return csType;
        }

        csType = this.resolveIntersectionType(node, tsType, typeArguments);
        if (csType) {
            return csType;
        }

        return this.resolveUnknownTypeSymbol(node, tsType, tsSymbol, typeArguments);
    }

    /**
     * A `number` slot written with a numeric family type (`int32`, `uint8 | null`, ...): the
     * checker resolves the aliases to `number`, so the family type comes from the written node.
     */
    private _resolveNumericFamilyType(tsType: ts.Type, writtenType: ts.Node | undefined): cs.TypeNode | null {
        if (!writtenType) {
            return null;
        }
        const nonNullable = this._types.getNonNullableType(tsType);
        if ((nonNullable.flags & ts.TypeFlags.NumberLike) === 0 || (nonNullable.flags & ts.TypeFlags.EnumLike) !== 0) {
            return null;
        }
        const primitive = primitiveTypeOfKind(NumericTypeNodes.kindOf(this._types, writtenType));
        if (primitive === null) {
            return null;
        }
        return {
            nodeType: cs.SyntaxKind.PrimitiveTypeNode,
            type: primitive,
            isNullable: nonNullable !== tsType
        } as cs.PrimitiveTypeNode;
    }

    /**
     * A tuple whose element types are written with numeric family types (`[int32, string]`): the
     * elements resolve through their written types, which the checker's element types have lost.
     */
    private _resolveFamilyTupleType(
        parent: cs.Node,
        tsType: ts.Type,
        typeArguments: cs.LazyTypeRef[] | undefined
    ): cs.TypeNode | null {
        if (
            !typeArguments ||
            this._types.getAliasSymbol(tsType) ||
            !this._types.isTupleType(tsType) ||
            !typeArguments.some(a => NumericTypeNodes.containsFamilyType(this._types, a.numericTypeNode))
        ) {
            return null;
        }
        const tuple = { parent, nodeType: cs.SyntaxKind.ArrayTupleNode } as cs.ArrayTupleNode;
        tuple.types = typeArguments.map(a => {
            a.parent = tuple;
            return a.resolve();
        });
        return tuple;
    }

    /**
     * Typed-array and DataView symbol names whose type arguments must be
     * stripped because the C#/Kotlin targets don't carry the underlying
     * ArrayBuffer generic.
     */
    private static readonly _typedArraySymbolNames: ReadonlySet<string> = new Set([
        'Int8Array',
        'Uint8Array',
        'Int16Array',
        'Uint16Array',
        'Int32Array',
        'Uint32Array',
        'Float32Array',
        'Float64Array',
        'DataView'
    ]);

    /** `NativeArray<T>` (`short[]`, `ShortArray`); the element type is read off the written type. */
    private _resolveNativeArray(node: cs.Node, tsType: ts.Type, writtenType: ts.Node | undefined): cs.TypeNode | null {
        const nonNullable = this._types.getNonNullableType(tsType);
        const name = this._types.getSymbolOfType(nonNullable)?.name;
        if (name !== NativeArrayType.name && name !== NativeArrayType.unsigned) {
            return null;
        }
        const written = NumericTypeNodes.typeArgumentNodes(writtenType)?.[0];
        const elementType = this._types.getReferenceTypeArguments(nonNullable as ts.TypeReference)?.[0];
        if (!elementType) {
            return null;
        }
        return {
            nodeType: cs.SyntaxKind.ArrayTypeNode,
            parent: node.parent,
            tsNode: node.tsNode,
            isNative: true,
            isUnsigned: name === NativeArrayType.unsigned,
            isNullable: nonNullable !== tsType,
            elementType: this.getTypeFromTsType(node, elementType, undefined, undefined, written, written)
        } as cs.ArrayTypeNode;
    }

    private _getReadonlyTarget(tsType: ts.Type): ts.Type | undefined {
        const alias = this._types.getAliasSymbol(tsType);
        const aliasTypeArguments = this._types.getAliasTypeArguments(tsType);
        if (alias?.name !== 'Readonly' || aliasTypeArguments?.length !== 1) {
            return undefined;
        }
        const declaration = this._types.getDeclarations(alias)?.[0];
        if (!declaration || !this._ctx.isDeclaredInDefaultLibrary(declaration)) {
            return undefined;
        }
        return aliasTypeArguments[0];
    }

    private resolveKnownTypeSymbol(
        node: cs.Node,
        tsType: ts.Type,
        typeArguments?: cs.LazyTypeRef[]
    ): cs.TypeNode | null {
        const tsSymbol = this._types.getAliasSymbol(tsType) ?? this._types.getSymbolOfType(tsType);
        if (!tsSymbol) {
            return null;
        }
        const declaration = this._ctx.symbols.resolve(tsSymbol);
        if (!declaration) {
            return null;
        }

        const reference = {
            nodeType: cs.SyntaxKind.TypeReference,
            parent: node.parent,
            tsNode: node.tsNode,
            reference: declaration
        } as cs.TypeReference;

        if (typeArguments) {
            reference.typeArguments = [];
            for (const a of typeArguments) {
                const parameterType = this._ctx.resolveLazyTypeRef(a);
                if (!parameterType) {
                    this._ctx.addTsNodeDiagnostics(
                        node.tsNode!,
                        'Could not resolve type parameter',
                        ts.DiagnosticCategory.Error
                    );
                } else {
                    reference.typeArguments!.push(parameterType);
                }
            }
        } else {
            const tsTypeArguments =
                this._types.getReferenceTypeArguments(tsType as ts.TypeReference) ??
                this._types.getAliasTypeArguments(tsType);
            if (tsTypeArguments) {
                reference.typeArguments = [];
                for (const a of tsTypeArguments) {
                    const parameterType = this.getTypeFromTsType(node, a);
                    if (!parameterType) {
                        this._ctx.addTsNodeDiagnostics(
                            node.tsNode!,
                            'Could not resolve type parameter',
                            ts.DiagnosticCategory.Error
                        );
                    } else {
                        reference.typeArguments!.push(parameterType);
                    }
                }
            }
        }

        // union type alias with nullable?
        if (cs.isUsingDeclaration(declaration)) {
            const nonNullable = this._types.getNonNullableType(tsType);
            if (nonNullable !== tsType) {
                reference.isNullable = true;
            }
        }

        return reference;
    }

    private resolvePrimitiveType(parent: cs.Node, tsType: ts.Type): cs.TypeNode | null {
        const handleNullablePrimitive = (type: cs.PrimitiveType) => {
            const isNullable = this._types.getNonNullableType(tsType) !== tsType;

            return {
                nodeType: cs.SyntaxKind.PrimitiveTypeNode,
                type: type,
                isNullable: isNullable
            } as cs.PrimitiveTypeNode;
        };

        // raw object without symbol -> dynamic
        if ((tsType.flags & ts.TypeFlags.Object) !== 0 && !this._types.getSymbolOfType(tsType)) {
            if (this._types.isTupleType(tsType)) {
                // Note: named tuples here if we start using it
                const aliasSymbol = this._types.getAliasSymbol(tsType);
                if (aliasSymbol) {
                    const type = this._types.getTypeOfSymbol(aliasSymbol);
                    const aliasTuple = this.getTypeFromTsType(parent, type, aliasSymbol);
                    // nullable?
                    if (this._types.getNonNullableType(type) !== type) {
                        aliasTuple!.isNullable = true;
                    }
                    return aliasTuple;
                }

                // Array style tuples: [unknown,unknown]
                return this._ctx.makeArrayTupleType(parent, this._types.getTypeArguments(tsType as ts.TypeReference));
            }

            this._ctx.addWarning(
                parent.tsNode,
                'unknown-type',
                `Could not translate type ${this._types.typeToString(tsType)}, fallback to object`
            );
            return handleNullablePrimitive(cs.PrimitiveType.Object);
        }

        // undefined or null -> nullable object
        if (
            (tsType.flags & ts.TypeFlags.Undefined) === ts.TypeFlags.Undefined ||
            (tsType.flags & ts.TypeFlags.Null) === ts.TypeFlags.Null
        ) {
            const undefinedType = handleNullablePrimitive(cs.PrimitiveType.Object);
            undefinedType.isNullable = true;
            return undefinedType;
        }

        // any -> dynamic
        if ((tsType.flags & ts.TypeFlags.Any) !== 0) {
            return handleNullablePrimitive(cs.PrimitiveType.Object);
        }

        // object -> object
        if (tsType.flags === ts.TypeFlags.NonPrimitive && this._types.getIntrinsicName(tsType) !== undefined) {
            const unknown = handleNullablePrimitive(cs.PrimitiveType.Object);
            unknown.isNullable = true;
            return unknown;
        }

        // unknown -> object
        if ((tsType.flags & ts.TypeFlags.Unknown) !== 0) {
            const unknown = handleNullablePrimitive(cs.PrimitiveType.Object);
            unknown.isNullable = true;
            return unknown;
        }

        // bigint -> long, number or number literal -> double
        const numericSlotType = primitiveTypeOfKind(NumericKindAnalysis.slotKindOfPrimitive(tsType));
        if (numericSlotType !== null) {
            return handleNullablePrimitive(numericSlotType);
        }

        // string or string literal -> string
        if ((tsType.flags & ts.TypeFlags.String) !== 0 || (tsType.flags & ts.TypeFlags.StringLiteral) !== 0) {
            return handleNullablePrimitive(cs.PrimitiveType.String);
        }

        // boolean or boolean literal -> bool
        if ((tsType.flags & ts.TypeFlags.Boolean) !== 0 || (tsType.flags & ts.TypeFlags.BooleanLiteral) !== 0) {
            return handleNullablePrimitive(cs.PrimitiveType.Bool);
        }

        // void -> void
        if ((tsType.flags & ts.TypeFlags.Void) !== 0) {
            return {
                nodeType: cs.SyntaxKind.PrimitiveTypeNode,
                type: cs.PrimitiveType.Void
            } as cs.PrimitiveTypeNode;
        }

        // never -> void
        if ((tsType.flags & ts.TypeFlags.Never) !== 0) {
            return {
                nodeType: cs.SyntaxKind.PrimitiveTypeNode,
                type: cs.PrimitiveType.Void
            } as cs.PrimitiveTypeNode;
        }

        return null;
    }

    private resolveUnionType(parent: cs.Node, tsType: ts.Type, typeArguments?: cs.LazyTypeRef[]): cs.TypeNode | null {
        if (!this._types.isUnionType(tsType)) {
            return null;
        }

        // external union type alias, refer by name
        const externalAlias = this._types.getAliasSymbol(tsType);
        if (!this._types.getSymbolOfType(tsType) && externalAlias) {
            const isNullable = this._types.getNonNullableType(tsType) !== tsType;

            return {
                nodeType: cs.SyntaxKind.TypeReference,
                parent: parent,
                reference: this._ctx.buildCoreNamespace(externalAlias) + externalAlias.name,
                isNullable: isNullable
            } as cs.TypeReference;
        }

        const isNullable = this._types.getNonNullableType(tsType) !== tsType;

        // `Alias | null` flattens into the alias members plus null and loses the alias symbol;
        // refer to the alias itself instead of picking one of its members.
        const memberAlias = isNullable ? this._commonTypeAlias(tsType) : undefined;
        if (memberAlias) {
            const aliasType = this.getTypeFromTsType(
                parent,
                this._types.getDeclaredTypeOfSymbol(memberAlias),
                undefined,
                typeArguments
            );
            if (aliasType) {
                return {
                    nodeType: cs.SyntaxKind.TypeReference,
                    parent: parent,
                    reference: aliasType,
                    isNullable: true
                } as cs.TypeReference;
            }
        }

        let actualType: ts.Type | null = null;
        let fallbackToObject = false;
        for (let t of this._types.getConstituentTypes(tsType)) {
            if (this._types.isLiteralType(t)) {
                t = this._types.getBaseTypeOfLiteralType(t);
            }

            if ((t.flags & ts.TypeFlags.Null) !== 0) {
                // already accounted for in isNullable above
            } else if ((t.flags & ts.TypeFlags.Undefined) !== 0) {
                // already accounted for in isNullable above
            } else if (this._isSkippedForTarget(this._types.getSymbolOfType(t))) {
                // e.g. the `@target web` JSON declaration in `SettingsJson | Settings`
            } else if (actualType == null) {
                actualType = t;
            } else if (actualType != null && actualType.flags !== t.flags) {
                const isWritten = parent.tsNode !== undefined && ts.isTypeNode(parent.tsNode);
                if (isWritten && this.isNodeEmitted(parent) && !this._ctx.globals.isPromiseLike(t)) {
                    this._ctx.addWarning(
                        parent.tsNode,
                        'mixed-union',
                        'Union type covering multiple types detected, fallback to object'
                    );
                }
                fallbackToObject = true;
            } else if (actualType !== t) {
                if (this._ctx.globals.isPromiseLike(t)) {
                    this._ctx.addWarning(parent.tsNode, 'promise-union', 'Union type with promise detected, ignoring');
                } else {
                    actualType = t;
                }
            }
        }

        if (fallbackToObject) {
            return {
                nodeType: cs.SyntaxKind.PrimitiveTypeNode,
                parent: parent,
                type: cs.PrimitiveType.Object,
                isNullable: isNullable
            } as cs.PrimitiveTypeNode;
        }

        if (!actualType) {
            return null;
        }

        let type: cs.TypeNode | null;
        if (actualType === tsType) {
            type = {
                nodeType: cs.SyntaxKind.TypeReference,
                parent: parent,
                reference: this._types.getSymbolOfType(tsType).name,
                isNullable: isNullable
            } as cs.TypeReference;
        } else {
            type = this.getTypeFromTsType(parent, actualType, undefined, typeArguments);
        }

        return {
            nodeType: cs.SyntaxKind.TypeReference,
            parent: parent,
            reference: type,
            isNullable: isNullable
        } as cs.TypeReference;
    }

    /**
     * Whether every declaration of the type is excluded from the current target via `@target`.
     */
    private _isSkippedForTarget(symbol: ts.Symbol | undefined): boolean {
        const declarations = this._types.getDeclarations(symbol);
        return (
            declarations !== undefined &&
            declarations.length > 0 &&
            declarations.every(d => shouldSkip(d, false, this._ctx.targetTag))
        );
    }

    /**
     * The `@discriminated` type alias, declared in the source file of the first member, whose
     * union contains every non-nullable member of `tsType` (at least two), or undefined.
     */
    private _commonTypeAlias(tsType: ts.UnionType): ts.Symbol | undefined {
        const members = this._types
            .getConstituentTypes(tsType)
            .filter(t => (t.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) === 0);
        const declaration =
            members.length > 1 ? this._types.getDeclarations(this._types.getSymbolOfType(members[0]))?.[0] : undefined;
        if (!declaration) {
            return undefined;
        }
        for (const statement of declaration.getSourceFile().statements) {
            if (!ts.isTypeAliasDeclaration(statement) || !this._ctx.isDiscriminatedUnion(statement)) {
                continue;
            }
            const symbol = this._types.getSymbolAtLocation(statement.name);
            const aliasType = symbol ? this._types.getDeclaredTypeOfSymbol(symbol) : undefined;
            if (
                this._types.isUnionType(aliasType) &&
                members.every(m => this._types.getConstituentTypes(aliasType).includes(m))
            ) {
                return symbol;
            }
        }
        return undefined;
    }

    private resolveIntersectionType(
        parent: cs.Node,
        tsType: ts.Type,
        typeArguments?: cs.LazyTypeRef[]
    ): cs.TypeNode | null {
        if (!this._types.isIntersectionType(tsType)) {
            return null;
        }

        let isNonNullable = false;
        let actualType: ts.Type | null = null;
        let fallbackToObject = false;
        let multiOperandRefused = false;
        for (let t of this._types.getConstituentTypes(tsType)) {
            if (this._types.isLiteralType(t)) {
                t = this._types.getBaseTypeOfLiteralType(t);
            }

            // NonNullable (e.g. type Y = X & {})
            if (
                (t.flags & ts.TypeFlags.Object) !== 0 &&
                this._types.getPropertiesOfType(t as ts.ObjectType).length === 0
            ) {
                isNonNullable = true;
            } else if (actualType == null) {
                actualType = t;
            } else if (actualType != null && actualType.flags !== t.flags) {
                const isEmitted = this.isNodeEmitted(parent);
                if (isEmitted && !this._ctx.globals.isPromiseLike(t)) {
                    this._ctx.addNodeDiagnostics(
                        parent,
                        'Intersection type with multiple distinct operands (A & B) is not supported. See SYNTAX.md for the workaround.',
                        ts.DiagnosticCategory.Error
                    );
                    multiOperandRefused = true;
                }
                fallbackToObject = true;
            } else if (actualType !== t) {
                if (this._ctx.globals.isPromiseLike(t)) {
                    this._ctx.addWarning(
                        parent.tsNode,
                        'promise-union',
                        'Intersection type with promise detected, ignoring'
                    );
                } else {
                    if (this.isNodeEmitted(parent)) {
                        this._ctx.addNodeDiagnostics(
                            parent,
                            'Intersection type with multiple distinct operands (A & B) is not supported. See SYNTAX.md for the workaround.',
                            ts.DiagnosticCategory.Error
                        );
                        multiOperandRefused = true;
                    }
                    actualType = t;
                }
            }
        }

        if (fallbackToObject || multiOperandRefused) {
            return {
                nodeType: cs.SyntaxKind.PrimitiveTypeNode,
                parent: parent,
                type: cs.PrimitiveType.Object,
                isNullable: isNonNullable
            } as cs.PrimitiveTypeNode;
        }

        if (!actualType) {
            return null;
        }

        let type: cs.TypeNode | null;
        if (actualType === tsType) {
            type = {
                nodeType: cs.SyntaxKind.TypeReference,
                parent: parent,
                reference: this._types.getSymbolOfType(tsType).name,
                isNullable: isNonNullable
            } as cs.TypeReference;
        } else {
            type = this.getTypeFromTsType(parent, actualType, undefined, typeArguments);
        }

        return {
            nodeType: cs.SyntaxKind.TypeReference,
            parent: parent,
            reference: type,
            isNullable: isNonNullable
        } as cs.TypeReference;
    }

    private resolveUnknownTypeSymbol(
        node: cs.Node,
        tsType: ts.Type,
        tsSymbol?: ts.Symbol,
        typeArguments?: cs.LazyTypeRef[]
    ): cs.TypeNode | null {
        if (this._types.getAliasSymbol(tsType)) {
            tsSymbol = this._types.getAliasSymbol(tsType);
        } else if (!tsSymbol) {
            tsSymbol = this._types.getSymbolOfType(tsType);
        }

        if (!tsSymbol) {
            return null;
        }
        if (this._types.isTypeParameter(tsType)) {
            return {
                nodeType: cs.SyntaxKind.TypeReference,
                parent: node.parent,
                tsNode: node.tsNode,
                isAsync: false,
                reference: this._types.getSymbolOfType(tsType).name
            } as cs.TypeReference;
        }

        // some built in type handling
        let symbolName = tsSymbol.name;
        if (symbolName.endsWith('Constructor')) {
            symbolName = symbolName.substring(0, symbolName.length - 'Constructor'.length);
        }

        // Prefer symbol-identity via the cached global type for Promise.
        if (this._ctx.globals.isPromise(tsType)) {
            return this._resolvePromiseType(node, tsType, typeArguments);
        }

        switch (symbolName) {
            case TsBuiltin.Map:
                return this._resolveMapType(node, tsType, tsSymbol, typeArguments);
            case TsBuiltin.Iterable:
                return this._resolveIterableLikeType(node, tsType, typeArguments, this._ctx.makeIterableType());
            case TsBuiltin.Generator:
                return this._resolveIterableLikeType(node, tsType, typeArguments, this._ctx.makeGeneratorType());
            case TsBuiltin.Iterator:
                return this._resolveIterableLikeType(node, tsType, typeArguments, this._ctx.makeIteratorType());
            case TsBuiltin.Disposable:
                return {
                    nodeType: cs.SyntaxKind.TypeReference,
                    isAsync: false,
                    isNullable: false,
                    reference: TsBuiltin.Disposable
                } as cs.TypeReference;
            case TsBuiltin.Error:
                return {
                    nodeType: cs.SyntaxKind.TypeReference,
                    isAsync: false,
                    isNullable: false,
                    reference: this._ctx.makeExceptionType()
                } as cs.TypeReference;
            case TsBuiltin.Array:
            case 'ArrayLike':
            case 'ConcatArray':
                return this._resolveArrayType(node, tsType, tsSymbol, typeArguments);
            case ts.InternalSymbolName.Type:
                return this.resolveTypeFromInternalType(node, tsType);
            case ts.InternalSymbolName.Function:
                return this.resolveFunctionTypeFromTsType(node, tsType);
            default:
                return this._resolveExternalOrCoreType(node, tsType, tsSymbol, symbolName, typeArguments);
        }
    }

    private _resolvePromiseType(node: cs.Node, tsType: ts.Type, typeArguments?: cs.LazyTypeRef[]): cs.TypeReference {
        const promiseType = tsType as ts.TypeReference;
        const promiseTypeArguments = this._types.getReferenceTypeArguments(promiseType);

        let promiseReturnType: cs.TypeNode | null = null;
        if (typeArguments) {
            promiseReturnType = typeArguments[0];
        } else if (promiseTypeArguments) {
            promiseReturnType = this.getTypeFromTsType(node, promiseTypeArguments[0]);
        }

        if (
            promiseReturnType != null &&
            cs.isPrimitiveTypeNode(promiseReturnType) &&
            promiseReturnType.type === cs.PrimitiveType.Void
        ) {
            promiseReturnType = null;
        }

        return {
            nodeType: cs.SyntaxKind.TypeReference,
            parent: node.parent,
            tsNode: node.tsNode,
            isAsync: true,
            reference:
                promiseReturnType != null
                    ? promiseReturnType
                    : ({
                          nodeType: cs.SyntaxKind.PrimitiveTypeNode,
                          type: cs.PrimitiveType.Void
                      } as cs.PrimitiveTypeNode)
        } as cs.TypeReference;
    }

    private _resolveMapType(
        node: cs.Node,
        tsType: ts.Type,
        tsSymbol: ts.Symbol,
        typeArguments?: cs.LazyTypeRef[]
    ): cs.TypeNode {
        const mapType = tsType as ts.TypeReference;
        const mapAliasTypeArguments = this._types.getAliasTypeArguments(mapType);
        const mapTypeArguments = this._types.getReferenceTypeArguments(mapType);
        let mapKeyType: cs.TypeNode | null = null;
        let mapValueType: cs.TypeNode | null = null;
        if (typeArguments && typeArguments.length === 2) {
            mapKeyType = this._ctx.resolveLazyTypeRef(typeArguments[0]);
            mapValueType = this._ctx.resolveLazyTypeRef(typeArguments[1]);
        } else if (mapAliasTypeArguments && mapAliasTypeArguments.length === 2) {
            mapKeyType = this.getTypeFromTsType(node, mapAliasTypeArguments[0]);
            mapValueType = this.getTypeFromTsType(node, mapAliasTypeArguments[1]);
        } else if (mapTypeArguments && mapTypeArguments.length === 2) {
            mapKeyType = this.getTypeFromTsType(node, mapTypeArguments[0]);
            mapValueType = this.getTypeFromTsType(node, mapTypeArguments[1]);
        } else {
            const inferredType = this._types.getTypeAtLocation(node.parent!.tsNode!);
            const args = this._types.getReferenceTypeArguments(inferredType as ts.TypeReference);
            if (args?.length === 2) {
                mapKeyType = this.getTypeFromTsType(node, args[0]);
                mapValueType = this.getTypeFromTsType(node, args[1]);
            }
        }

        return this._ctx.createMapType(tsSymbol, node, mapKeyType, mapValueType);
    }

    /**
     * Resolves an iterable-like single-type-argument generic (Iterable,
     * Iterator, Generator) into a TypeReference with the target-specific
     * collection name. Historically Iterable required exactly one
     * typeArgument while Iterator/Generator accepted any non-empty
     * length; that asymmetry had no recorded explanation and the
     * snapshot net showed no observable case for it (S2.C6).
     */
    private _resolveIterableLikeType(
        node: cs.Node,
        tsType: ts.Type,
        typeArguments: cs.LazyTypeRef[] | undefined,
        reference: string
    ): cs.TypeReference {
        const refType = tsType as ts.TypeReference;
        const refTypeArguments = this._types.getReferenceTypeArguments(refType);
        let itemType: cs.TypeNode | null = null;
        if (typeArguments) {
            itemType = typeArguments[0];
        } else if (refTypeArguments) {
            itemType = this.getTypeFromTsType(node, refTypeArguments[0]);
        }
        return {
            nodeType: cs.SyntaxKind.TypeReference,
            parent: node.parent,
            tsNode: node.tsNode,
            reference: reference,
            typeArguments: [itemType]
        } as cs.TypeReference;
    }

    private _resolveArrayType(
        node: cs.Node,
        tsType: ts.Type,
        tsSymbol: ts.Symbol,
        typeArguments?: cs.LazyTypeRef[]
    ): cs.TypeNode {
        const arrayType = tsType as ts.TypeReference;
        const arrayTypeArguments = this._types.getReferenceTypeArguments(arrayType);
        let arrayElementType: cs.TypeNode | null = null;
        if (typeArguments && typeArguments.length > 0) {
            arrayElementType = this._ctx.resolveLazyTypeRef(typeArguments[0]);
        } else if (arrayTypeArguments && arrayTypeArguments.length > 0) {
            arrayElementType = this.getTypeFromTsType(node, arrayTypeArguments[0]);
        } else {
            this._ctx.addNodeDiagnostics(node, 'Could not resolve array type', ts.DiagnosticCategory.Error);
        }

        if (!arrayElementType) {
            arrayElementType = {
                nodeType: cs.SyntaxKind.PrimitiveTypeNode,
                parent: node.parent,
                tsNode: node.tsNode,
                type: cs.PrimitiveType.Object
            } as cs.PrimitiveTypeNode;
        }

        return this._ctx.createArrayListType(tsSymbol, node, arrayElementType);
    }

    private _resolveExternalOrCoreType(
        node: cs.Node,
        tsType: ts.Type,
        tsSymbol: ts.Symbol,
        symbolName: string,
        typeArguments?: cs.LazyTypeRef[]
    ): cs.TypeReference {
        let externalModule = this._ctx.resolveExternalModuleOfType(tsSymbol);
        if (!externalModule) {
            externalModule = this._ctx.buildCoreNamespace(tsSymbol);
        }

        const typeRef = {
            nodeType: cs.SyntaxKind.TypeReference,
            parent: node.parent,
            tsNode: node.tsNode,
            tsSymbol: tsSymbol,
            reference: externalModule + symbolName,
            typeArguments: typeArguments
        } as cs.TypeReference;

        // Typed arrays (Int8Array, ..., DataView) wrap an ArrayBuffer that
        // does not exist as a generic on the target type.
        if (TypeResolver._typedArraySymbolNames.has(symbolName)) {
            typeRef.typeArguments = [];
            typeRef.tsSymbol = undefined;
        }

        const aliasTypeArguments = this._types.getAliasTypeArguments(tsType);
        if (!typeRef.typeArguments && aliasTypeArguments) {
            typeRef.typeArguments = aliasTypeArguments.map(a => this.getTypeFromTsType(typeRef, a)!);
        }

        return typeRef;
    }

    private entityNameToString(e: ts.EntityName): string {
        if (ts.isIdentifier(e)) {
            return e.text;
        }
        if (ts.isQualifiedName(e)) {
            return `${this.entityNameToString(e.left)}.${e.right}`;
        }
        return '';
    }

    private resolveTypeFromInternalType(node: cs.Node, tsType: ts.Type): cs.TypeNode | null {
        const typeNode = this._types.typeToTypeNode(tsType, node.tsNode, undefined);
        if (typeNode) {
            switch (typeNode.kind) {
                case ts.SyntaxKind.FunctionType:
                    return this.resolveFunctionTypeFromTsType(node, tsType);
                case ts.SyntaxKind.TypeReference:
                    const reference = typeNode as ts.TypeReferenceNode;

                    const externalModule = this._ctx.buildCoreNamespace(this._types.getSymbolOfType(tsType));
                    const symbolName = this.entityNameToString(reference.typeName);

                    const ref = {
                        nodeType: cs.SyntaxKind.TypeReference,
                        parent: node.parent,
                        tsNode: node.tsNode,
                        reference: externalModule + symbolName
                    } as cs.TypeReference;

                    return ref;

                default:
                    this._ctx.addNodeDiagnostics(
                        node,
                        `Unsupported internal type of kind ${ts.SyntaxKind[typeNode.kind]}: ${this._types.typeToString(tsType)}`,
                        ts.DiagnosticCategory.Error
                    );
                    return null;
            }
        }

        this._ctx.addNodeDiagnostics(
            node,
            `Unsupported internal type ${this._types.typeToString(tsType)}`,
            ts.DiagnosticCategory.Error
        );

        return null;
    }

    private resolveFunctionTypeFromTsType(node: cs.Node, tsType: ts.Type): cs.TypeNode | null {
        // typescript compiler API somehow does not provide proper type symbols
        // for function types, we need to attempt resolving the types via the function type declaration

        if (!this._types.getSymbolOfType(tsType) || !this._types.getDeclarations(this._types.getSymbolOfType(tsType))) {
            return null;
        }

        const signatures = this._types.getSignaturesOfType(tsType, ts.SignatureKind.Call);
        if (signatures.length === 0) {
            return null;
        }

        const returnType = this.getTypeFromTsType(
            node,
            this._types.getReturnTypeOfSignature(signatures[0]),
            undefined,
            undefined,
            undefined,
            this._types.getSignatureDeclaration(signatures[0])?.type
        );
        if (!returnType) {
            this._ctx.addNodeDiagnostics(node, 'Could not resolve return type', ts.DiagnosticCategory.Error);
            return null;
        }

        const parameterTypes: cs.TypeNode[] = [];
        for (const p of this._types.getSignatureParameters(signatures[0])) {
            const pTsType = this._types.getTypeOfSymbol(p);
            if (!pTsType) {
                this._ctx.addTsNodeDiagnostics(
                    this._types.getDeclarations(p)![0],
                    'Could not resolve type for parameter',
                    ts.DiagnosticCategory.Error
                );
                return null;
            }

            const pDeclaration = this._types.getValueDeclaration(p);
            const pType = this.getTypeFromTsType(
                node,
                pTsType,
                undefined,
                undefined,
                undefined,
                pDeclaration && ts.isParameterDeclaration(pDeclaration) ? pDeclaration.type : undefined
            );
            if (!pType) {
                this._ctx.addTsNodeDiagnostics(
                    this._types.getDeclarations(p)![0],
                    'Could not map type for parameter',
                    ts.DiagnosticCategory.Error
                );
                return null;
            }

            if (
                !TypeResolver._typedArraySymbolNames.has(this._types.getSymbolOfType(pTsType)?.name ?? '') &&
                this._types.isTypeReference(pTsType) &&
                cs.isTypeReference(pType)
            ) {
                const args = this._types.getTypeArguments(pTsType);
                if (args.length > 0) {
                    pType.typeArguments = args.map(a => this.getTypeFromTsType(pType, a)!);
                }
            }

            parameterTypes.push(pType);
        }

        let typeParameters: cs.TypeNode[] | undefined = undefined;
        const signatureTypeParameters = this._types.getSignatureTypeParameters(signatures[0]);
        if (signatureTypeParameters) {
            typeParameters = [];
            for (const tp of signatureTypeParameters) {
                const tpTsType = this._types.getTypeOfSymbol(this._types.getSymbolOfType(tp));
                if (!tpTsType) {
                    this._ctx.addTsNodeDiagnostics(
                        this._types.getDeclarations(this._types.getSymbolOfType(tp))![0],
                        'Could not resolve type parameter',
                        ts.DiagnosticCategory.Error
                    );
                    return null;
                }

                const tpType = this.getTypeFromTsType(node, tpTsType);
                if (!tpType) {
                    this._ctx.addTsNodeDiagnostics(
                        this._types.getDeclarations(this._types.getSymbolOfType(tp))![0],
                        'Could not map type parameter',
                        ts.DiagnosticCategory.Error
                    );
                    return null;
                }

                typeParameters.push(tpType);
            }
        }

        return this._ctx.createBasicFunctionType(node, returnType, parameterTypes);
    }

    private isNodeEmitted(node: cs.Node): boolean {
        if ('skipEmit' in node && (node.skipEmit as boolean)) {
            return false;
        }

        if (node.parent) {
            return this.isNodeEmitted(node.parent);
        }
        return true;
    }
}
