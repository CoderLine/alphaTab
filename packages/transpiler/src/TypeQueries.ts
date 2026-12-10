import type { API, Checker } from 'typescript/sync';
import * as ts from './typescript';

/**
 * Looks up `key` in `cache`, computing and storing the value on a miss. `undefined` results are
 * cached as well.
 */
function memo<K, V>(cache: Map<K, V>, key: K, compute: (key: K) => V): V {
    const hit = cache.get(key);
    if (hit !== undefined || cache.has(key)) {
        return hit as V;
    }
    const value = compute(key);
    cache.set(key, value);
    return value;
}

function nestedMap<K1, K2, V>(cache: Map<K1, Map<K2, V>>, key: K1): Map<K2, V> {
    let inner = cache.get(key);
    if (!inner) {
        inner = new Map();
        cache.set(key, inner);
    }
    return inner;
}

/** Requests per `api.batch` call; keeps the argument list of one batch bounded. */
const batchSize = 4096;

/*
 * The kinds below are the expression and declaration kinds whose answers the transform asks for in
 * most cases (measured on alphaTab): a prefetched answer costs 3-10 µs, a query on demand ~25 µs,
 * so a kind is prefetched where most of its nodes are queried. Type nodes are not visited; names of
 * declarations and property accesses are prefetched only for their symbol.
 */

/** Expression and declaration kinds whose type is prefetched. */
const typeAtLocationKinds = new Set<ts.SyntaxKind>([
    ts.SyntaxKind.Identifier,
    ts.SyntaxKind.PropertyAccessExpression,
    ts.SyntaxKind.VariableDeclaration,
    ts.SyntaxKind.BinaryExpression,
    ts.SyntaxKind.Parameter,
    ts.SyntaxKind.ArrayLiteralExpression,
    ts.SyntaxKind.NewExpression,
    ts.SyntaxKind.PropertyDeclaration,
    ts.SyntaxKind.PrefixUnaryExpression,
    ts.SyntaxKind.ParenthesizedExpression,
    ts.SyntaxKind.NonNullExpression,
    ts.SyntaxKind.EnumMember,
    ts.SyntaxKind.PropertySignature,
    ts.SyntaxKind.ClassDeclaration
]);

/** Node kinds whose symbol is prefetched, also as names. */
const symbolAtLocationKinds = new Set<ts.SyntaxKind>([
    ts.SyntaxKind.Identifier,
    ts.SyntaxKind.PropertyAccessExpression,
    ts.SyntaxKind.NumericLiteral,
    ts.SyntaxKind.MethodDeclaration,
    ts.SyntaxKind.PropertyDeclaration,
    ts.SyntaxKind.PrefixUnaryExpression,
    ts.SyntaxKind.EnumMember,
    ts.SyntaxKind.ClassDeclaration,
    ts.SyntaxKind.PropertySignature,
    ts.SyntaxKind.GetAccessor
]);

/** Expression kinds whose contextual type is prefetched. */
const contextualTypeKinds = new Set<ts.SyntaxKind>([
    ts.SyntaxKind.Identifier,
    ts.SyntaxKind.PropertyAccessExpression,
    ts.SyntaxKind.NumericLiteral,
    ts.SyntaxKind.ArrayLiteralExpression,
    ts.SyntaxKind.PrefixUnaryExpression,
    ts.SyntaxKind.ObjectLiteralExpression
]);

/** Expression kinds at which the type of the expression's symbol is prefetched. */
const typeOfSymbolAtLocationKinds = new Set<ts.SyntaxKind>([
    ts.SyntaxKind.Identifier,
    ts.SyntaxKind.PropertyAccessExpression
]);

/** Declaration kinds whose signature the transform queries, prefetched per file. */
const signatureDeclarationKinds = new Set<ts.SyntaxKind>([
    ts.SyntaxKind.ArrowFunction,
    ts.SyntaxKind.MethodDeclaration,
    ts.SyntaxKind.GetAccessor,
    ts.SyntaxKind.SetAccessor,
    ts.SyntaxKind.FunctionExpression,
    ts.SyntaxKind.FunctionDeclaration,
    ts.SyntaxKind.Constructor
]);

/**
 * The transpiler's only access to type information: checker queries and reads of type, symbol
 * and signature objects of the TypeScript 7 API.
 *
 * Checker queries are memoized per instance, keyed by argument identity. The program is fully
 * checked before emitting, so a query answers the same for the same arguments. Every checker
 * query is a round trip to the compiler process; {@link prepareFile} fetches the answers the
 * transform asks for in bulk, a few round trips per file instead of one per query.
 *
 * Union members of type aliases are returned in written order, see {@link getConstituentTypes}.
 *
 * One instance lives as long as its emitter context: the transform, the IR passes and the
 * printers all query it.
 */
export default class TypeQueries {
    private readonly _api: API;
    private readonly _checker: Checker;

    private readonly _typeAtLocation = new Map<ts.Node, ts.Type>();
    private readonly _symbolAtLocation = new Map<ts.Node, ts.Symbol | undefined>();
    private readonly _resolvedSignature = new Map<ts.Node, ts.Signature | undefined>();
    private readonly _nonNullableType = new Map<ts.Type, ts.Type>();
    private readonly _contextualType = new Map<ts.Expression, ts.Type | undefined>();
    private readonly _typeOfSymbolAtLocation = new Map<ts.Symbol, Map<ts.Node, ts.Type>>();
    private readonly _typeOfSymbol = new Map<ts.Symbol, ts.Type>();
    private readonly _declaredTypeOfSymbol = new Map<ts.Symbol, ts.Type>();
    private readonly _isTupleType = new Map<ts.Type, boolean>();
    private readonly _isArrayType = new Map<ts.Type, boolean>();
    private readonly _returnTypeOfSignature = new Map<ts.Signature, ts.Type>();
    private readonly _signatureFromDeclaration = new Map<ts.Node, ts.Signature | undefined>();
    private readonly _aliasedSymbol = new Map<ts.Symbol, ts.Symbol>();
    private readonly _typeFromTypeNode = new Map<ts.TypeNode, ts.Type>();
    private readonly _baseTypeOfLiteralType = new Map<ts.Type, ts.Type>();
    private readonly _propertyOfType = new Map<ts.Type, Map<string, ts.Symbol | undefined>>();
    private readonly _propertiesOfType = new Map<ts.Type, ts.Symbol[]>();
    private readonly _signaturesOfType = new Map<ts.Type, Map<ts.SignatureKind, readonly ts.Signature[]>>();
    private readonly _typeArguments = new Map<ts.TypeReference, readonly ts.Type[]>();
    private readonly _isTypeAssignableTo = new Map<ts.Type, Map<ts.Type, boolean>>();
    private readonly _symbolOfType = new Map<ts.Type, ts.Symbol | undefined>();
    private readonly _aliasSymbol = new Map<ts.Type, ts.Symbol | undefined>();
    private readonly _aliasTypeArguments = new Map<ts.Type, readonly ts.Type[] | undefined>();
    private readonly _constituentTypes = new Map<ts.Type, ts.Type[]>();
    private readonly _targetOfReference = new Map<ts.Type, ts.GenericType>();
    private readonly _declarations = new Map<ts.Symbol, ts.Declaration[] | undefined>();
    private readonly _valueDeclaration = new Map<ts.Symbol, ts.Declaration | undefined>();
    private readonly _parentOfSymbol = new Map<ts.Symbol, ts.Symbol | undefined>();
    private readonly _membersOfSymbol = new Map<ts.Symbol, ReadonlyMap<ts.__String, ts.Symbol>>();
    private readonly _signatureDeclaration = new Map<ts.Signature, ts.SignatureDeclaration | undefined>();
    private readonly _signatureParameters = new Map<ts.Signature, readonly ts.Symbol[]>();
    private readonly _signatureTypeParameters = new Map<ts.Signature, readonly ts.TypeParameter[]>();

    private _booleanType: ts.Type | undefined;
    private _numberType: ts.Type | undefined;
    private _stringType: ts.Type | undefined;
    private _nullType: ts.Type | undefined;
    private _unknownType: ts.Type | undefined;

    public constructor(api: API, checker: Checker) {
        this._api = api;
        this._checker = checker;
    }

    /**
     * Fetches, in bulk, the types, symbols, contextual types and resolved signatures of the nodes
     * of `sourceFile` the transform queries. Called before the transform visits the file.
     */
    public prepareFile(sourceFile: ts.SourceFile): void {
        const typeNodes: ts.Node[] = [];
        const symbolNodes: ts.Node[] = [];
        const contextualNodes: ts.Expression[] = [];
        const callNodes: ts.Node[] = [];
        const declarationNodes: ts.SignatureDeclaration[] = [];
        const namedValueDeclarations: (ts.VariableDeclaration | ts.ParameterDeclaration)[] = [];
        const visit = (node: ts.Node): void => {
            if (ts.isTypeNode(node)) {
                return;
            }
            const kind = node.kind;
            const isName = (node.parent as ts.NamedDeclaration | undefined)?.name === node;
            if (symbolAtLocationKinds.has(kind) && !this._symbolAtLocation.has(node)) {
                symbolNodes.push(node);
            }
            if (!isName && typeAtLocationKinds.has(kind) && !this._typeAtLocation.has(node)) {
                typeNodes.push(node);
            }
            if (!isName && contextualTypeKinds.has(kind) && !this._contextualType.has(node as ts.Expression)) {
                contextualNodes.push(node as ts.Expression);
            }
            if (
                (kind === ts.SyntaxKind.CallExpression || kind === ts.SyntaxKind.NewExpression) &&
                !this._resolvedSignature.has(node)
            ) {
                callNodes.push(node);
            }
            if (signatureDeclarationKinds.has(kind) && !this._signatureFromDeclaration.has(node)) {
                declarationNodes.push(node as ts.SignatureDeclaration);
            }
            if ((ts.isVariableDeclaration(node) || ts.isParameterDeclaration(node)) && ts.isIdentifier(node.name)) {
                namedValueDeclarations.push(node);
            }
            node.forEachChild(visit);
        };
        sourceFile.forEachChild(visit);

        if (typeNodes.length > 0) {
            const types = this._checker.getTypeAtLocation(typeNodes);
            for (let i = 0; i < typeNodes.length; i++) {
                this._typeAtLocation.set(typeNodes[i], types[i]);
            }
        }
        if (symbolNodes.length > 0) {
            const symbols = this._checker.getSymbolAtLocation(symbolNodes);
            for (let i = 0; i < symbolNodes.length; i++) {
                this._symbolAtLocation.set(symbolNodes[i], symbols[i]);
            }
        }
        this._batch(
            contextualNodes,
            n => this._checker.getContextualType.gen(n),
            (n, t) => this._contextualType.set(n, t)
        );
        this._batch(
            callNodes,
            n => this._checker.getResolvedSignature.gen(n),
            (n, s) => this._resolvedSignature.set(n, s)
        );
        this._batch(
            declarationNodes,
            n => this._checker.getSignatureFromDeclaration.gen(n),
            (n, s) => this._signatureFromDeclaration.set(n, s)
        );

        const signatures = new Set<ts.Signature>();
        for (const n of callNodes) {
            const signature = this._resolvedSignature.get(n);
            if (signature && !this._returnTypeOfSignature.has(signature)) {
                signatures.add(signature);
            }
        }
        for (const n of declarationNodes) {
            const signature = this._signatureFromDeclaration.get(n);
            if (signature && !this._returnTypeOfSignature.has(signature)) {
                signatures.add(signature);
            }
        }
        this._batch(
            [...signatures],
            s => this._checker.getReturnTypeOfSignature.gen(s),
            (s, t) => this._returnTypeOfSignature.set(s, t)
        );

        const symbols = new Set<ts.Symbol>();
        const symbolLocations: [ts.Symbol, ts.Node][] = [];
        for (const node of symbolNodes) {
            const symbol = this._symbolAtLocation.get(node);
            if (!symbol) {
                continue;
            }
            if (!this._typeOfSymbol.has(symbol)) {
                symbols.add(symbol);
            }
            if (
                typeOfSymbolAtLocationKinds.has(node.kind) &&
                (node.parent as ts.NamedDeclaration | undefined)?.name !== node &&
                !this._typeOfSymbolAtLocation.get(symbol)?.has(node)
            ) {
                symbolLocations.push([symbol, node]);
            }
        }
        for (const declaration of namedValueDeclarations) {
            const symbol = this._symbolAtLocation.get(declaration.name);
            if (symbol && !this._typeOfSymbolAtLocation.get(symbol)?.has(declaration)) {
                symbolLocations.push([symbol, declaration]);
            }
        }
        if (symbols.size > 0) {
            const symbolList = [...symbols];
            const types = this._checker.getTypeOfSymbol(symbolList);
            for (let i = 0; i < symbolList.length; i++) {
                this._typeOfSymbol.set(symbolList[i], types[i]);
            }
        }
        this._batch(
            symbolLocations,
            ([symbol, node]) => this._checker.getTypeOfSymbolAtLocation.gen(symbol, node),
            ([symbol, node], t) => nestedMap(this._typeOfSymbolAtLocation, symbol).set(node, t)
        );
    }

    private _batch<T, R>(
        items: readonly T[],
        request: (item: T) => Generator<unknown, R, unknown>,
        store: (item: T, result: R) => void
    ): void {
        for (let start = 0; start < items.length; start += batchSize) {
            const chunk = items.slice(start, start + batchSize);
            const results = this._api.batch(...(chunk.map(request) as never[])) as unknown as R[];
            for (let i = 0; i < chunk.length; i++) {
                store(chunk[i], results[i]);
            }
        }
    }

    // Checker queries

    public getTypeAtLocation(node: ts.Node): ts.Type {
        return memo(this._typeAtLocation, node, n => this._checker.getTypeAtLocation(n));
    }

    public getSymbolAtLocation(node: ts.Node): ts.Symbol | undefined {
        return memo(this._symbolAtLocation, node, n => this._checker.getSymbolAtLocation(n));
    }

    public getResolvedSignature(node: ts.Node): ts.Signature | undefined {
        return memo(this._resolvedSignature, node, n => this._checker.getResolvedSignature(n));
    }

    public getNonNullableType(type: ts.Type): ts.Type {
        return memo(this._nonNullableType, type, t => this._checker.getNonNullableType(t));
    }

    public getContextualType(node: ts.Expression): ts.Type | undefined {
        return memo(this._contextualType, node, n => this._checker.getContextualType(n));
    }

    public getTypeOfSymbolAtLocation(symbol: ts.Symbol, node: ts.Node): ts.Type {
        return memo(nestedMap(this._typeOfSymbolAtLocation, symbol), node, n =>
            this._checker.getTypeOfSymbolAtLocation(symbol, n)
        );
    }

    public getTypeOfSymbol(symbol: ts.Symbol): ts.Type {
        return memo(this._typeOfSymbol, symbol, s => this._checker.getTypeOfSymbol(s));
    }

    public getDeclaredTypeOfSymbol(symbol: ts.Symbol): ts.Type {
        return memo(this._declaredTypeOfSymbol, symbol, s => this._checker.getDeclaredTypeOfSymbol(s));
    }

    public isTupleType(type: ts.Type): boolean {
        return memo(this._isTupleType, type, t => this._checker.isTupleType(t));
    }

    public isArrayType(type: ts.Type): boolean {
        return memo(this._isArrayType, type, t => this._checker.isArrayType(t));
    }

    public getReturnTypeOfSignature(signature: ts.Signature): ts.Type {
        return memo(this._returnTypeOfSignature, signature, s => this._checker.getReturnTypeOfSignature(s));
    }

    public getSignatureFromDeclaration(
        declaration: ts.SignatureDeclaration | ts.JSDocSignature
    ): ts.Signature | undefined {
        return memo(this._signatureFromDeclaration, declaration, d => this._checker.getSignatureFromDeclaration(d));
    }

    public getAliasedSymbol(symbol: ts.Symbol): ts.Symbol {
        return memo(this._aliasedSymbol, symbol, s => this._checker.getAliasedSymbol(s));
    }

    public getTypeFromTypeNode(node: ts.TypeNode): ts.Type {
        return memo(this._typeFromTypeNode, node, n => this._checker.getTypeFromTypeNode(n));
    }

    public getBaseTypeOfLiteralType(type: ts.Type): ts.Type {
        return memo(this._baseTypeOfLiteralType, type, t => this._checker.getBaseTypeOfLiteralType(t));
    }

    public getPropertyOfType(type: ts.Type, propertyName: string): ts.Symbol | undefined {
        return memo(nestedMap(this._propertyOfType, type), propertyName, p => this._checker.getPropertyOfType(type, p));
    }

    public getPropertiesOfType(type: ts.Type): ts.Symbol[] {
        return memo(this._propertiesOfType, type, t => [...this._checker.getPropertiesOfType(t)]);
    }

    public getSignaturesOfType(type: ts.Type, kind: ts.SignatureKind): readonly ts.Signature[] {
        return memo(nestedMap(this._signaturesOfType, type), kind, k => this._checker.getSignaturesOfType(type, k));
    }

    /** The type arguments of a type reference; empty for any other type. */
    public getTypeArguments(type: ts.TypeReference): readonly ts.Type[] {
        return memo(this._typeArguments, type, t => (this.isTypeReference(t) ? this._checker.getTypeArguments(t) : []));
    }

    /**
     * The type arguments of a type reference; `undefined` for any other type.
     */
    public getReferenceTypeArguments(type: ts.Type | undefined): readonly ts.Type[] | undefined {
        return this.isTypeReference(type) ? this.getTypeArguments(type) : undefined;
    }

    public isTypeAssignableTo(source: ts.Type, target: ts.Type): boolean {
        return memo(nestedMap(this._isTypeAssignableTo, source), target, t =>
            this._checker.isTypeAssignableTo(source, t)
        );
    }

    public getShorthandAssignmentValueSymbol(location: ts.Node | undefined): ts.Symbol | undefined {
        return location ? this._checker.getShorthandAssignmentValueSymbol(location) : undefined;
    }

    public typeToTypeNode(
        type: ts.Type,
        enclosingDeclaration: ts.Node | undefined,
        flags: ts.NodeBuilderFlags | undefined
    ): ts.TypeNode | undefined {
        return this._checker.typeToTypeNode(type, enclosingDeclaration, flags);
    }

    public typeToString(type: ts.Type): string {
        return this._checker.typeToString(type);
    }

    public resolveName(
        name: string,
        location: ts.Node | undefined,
        meaning: ts.SymbolFlags,
        excludeGlobals: boolean
    ): ts.Symbol | undefined {
        return this._checker.resolveName(name, meaning, location, excludeGlobals);
    }

    public getBooleanType(): ts.Type {
        this._booleanType ??= this._checker.getBooleanType();
        return this._booleanType;
    }

    public getNumberType(): ts.Type {
        this._numberType ??= this._checker.getNumberType();
        return this._numberType;
    }

    public getStringType(): ts.Type {
        this._stringType ??= this._checker.getStringType();
        return this._stringType;
    }

    public getNullType(): ts.Type {
        this._nullType ??= this._checker.getNullType();
        return this._nullType;
    }

    public getUnknownType(): ts.Type {
        this._unknownType ??= this._checker.getUnknownType();
        return this._unknownType;
    }

    // Types

    public getSymbolOfType(type: ts.Type): ts.Symbol;
    public getSymbolOfType(type: ts.Type | undefined): ts.Symbol | undefined;
    public getSymbolOfType(type: ts.Type | undefined): ts.Symbol | undefined {
        return type ? memo(this._symbolOfType, type, t => t.getSymbol()) : undefined;
    }

    public getAliasSymbol(type: ts.Type | undefined): ts.Symbol | undefined {
        return type ? memo(this._aliasSymbol, type, t => t.getAliasSymbol()) : undefined;
    }

    public getAliasTypeArguments(type: ts.Type | undefined): readonly ts.Type[] | undefined {
        if (!type) {
            return undefined;
        }
        return memo(this._aliasTypeArguments, type, t => {
            const args = t.getAliasTypeArguments();
            return args.length > 0 ? args : undefined;
        });
    }

    /**
     * The members of a union or intersection. The members of a union declared by a type alias
     * (`type A = B | C`) are in written order, members of nested unions at the place of the nested
     * union; all other members follow in the checker's order, which is an implementation detail of
     * the checker (literals sorted by value, object types by internal id).
     */
    public getConstituentTypes(type: ts.UnionOrIntersectionType): ts.Type[] {
        return memo(this._constituentTypes, type, t =>
            this._inWrittenOrder(t, [...(t as ts.UnionOrIntersectionType).getTypes()])
        );
    }

    private _inWrittenOrder(type: ts.Type, members: ts.Type[]): ts.Type[] {
        if (!this.isUnionType(type)) {
            return members;
        }
        const declaration = this.getDeclarations(this.getAliasSymbol(type))?.find(ts.isTypeAliasDeclaration);
        if (!declaration || !ts.isUnionTypeNode(declaration.type)) {
            return members;
        }
        const positions = new Map<ts.Type, number>();
        for (const element of declaration.type.types) {
            const elementType = this.getTypeFromTypeNode(element);
            for (const member of this.isUnionType(elementType)
                ? this.getConstituentTypes(elementType)
                : [elementType]) {
                if (!positions.has(member)) {
                    positions.set(member, positions.size);
                }
            }
        }
        const position = (t: ts.Type) => positions.get(t) ?? Number.MAX_SAFE_INTEGER;
        return members
            .map((t, i) => ({ t, i }))
            .sort((a, b) => position(a.t) - position(b.t) || a.i - b.i)
            .map(e => e.t);
    }

    public getTargetOfReference(type: ts.TypeReference): ts.GenericType {
        return memo(this._targetOfReference, type, t => (t as ts.TypeReference).getTarget());
    }

    /**
     * The object flags of an object type; `0` for any other type.
     */
    public getObjectFlags(type: ts.Type): ts.ObjectFlags {
        return type.flags & ts.TypeFlags.Object ? (type as ts.ObjectType).objectFlags : 0;
    }

    public getLiteralValue(type: ts.StringLiteralType): string;
    public getLiteralValue(type: ts.NumberLiteralType): number;
    public getLiteralValue(type: ts.LiteralType): string | number | boolean | bigint;
    public getLiteralValue(type: ts.LiteralType): string | number | boolean | bigint {
        return type.value;
    }

    /**
     * The intrinsic name (`object`, `number`, ...) of an intrinsic type; `undefined` for any other
     * type.
     */
    public getIntrinsicName(type: ts.Type): string | undefined {
        return type.isIntrinsicType() ? type.intrinsicName : undefined;
    }

    public isUnionType(type: ts.Type | undefined): type is ts.UnionType {
        return !!type && (type.flags & ts.TypeFlags.Union) !== 0;
    }

    public isIntersectionType(type: ts.Type | undefined): type is ts.IntersectionType {
        return !!type && (type.flags & ts.TypeFlags.Intersection) !== 0;
    }

    /**
     * Whether `type` is a string, number or bigint literal type (not a boolean literal).
     */
    public isLiteralType(type: ts.Type | undefined): type is ts.LiteralType {
        return (
            !!type &&
            (type.flags & (ts.TypeFlags.StringLiteral | ts.TypeFlags.NumberLiteral | ts.TypeFlags.BigIntLiteral)) !== 0
        );
    }

    public isStringLiteralType(type: ts.Type | undefined): type is ts.StringLiteralType {
        return !!type && (type.flags & ts.TypeFlags.StringLiteral) !== 0;
    }

    public isTypeParameter(type: ts.Type | undefined): type is ts.TypeParameter {
        return !!type && (type.flags & ts.TypeFlags.TypeParameter) !== 0;
    }

    public isClassOrInterface(type: ts.Type | undefined): type is ts.InterfaceType {
        return !!type && (this.getObjectFlags(type) & ts.ObjectFlags.ClassOrInterface) !== 0;
    }

    public isTypeReference(type: ts.Type | undefined): type is ts.TypeReference {
        return !!type && (this.getObjectFlags(type) & ts.ObjectFlags.Reference) !== 0;
    }

    // Symbols

    public getDeclarations(symbol: ts.Symbol | undefined): ts.Declaration[] | undefined {
        if (!symbol) {
            return undefined;
        }
        return memo(this._declarations, symbol, s =>
            s.declarations.length === 0
                ? undefined
                : s.declarations.map(d => d.resolve()).filter((d): d is ts.Declaration => d !== undefined)
        );
    }

    public getValueDeclaration(symbol: ts.Symbol | undefined): ts.Declaration | undefined {
        return symbol ? memo(this._valueDeclaration, symbol, s => s.valueDeclaration?.resolve()) : undefined;
    }

    public getMembersOfSymbol(symbol: ts.Symbol | undefined): ReadonlyMap<ts.__String, ts.Symbol> | undefined {
        return symbol ? memo(this._membersOfSymbol, symbol, s => s.getMembers()) : undefined;
    }

    /**
     * The symbol that declares `symbol` as a member or export, as the checker links them.
     */
    public getParentOfSymbol(symbol: ts.Symbol | undefined): ts.Symbol | undefined {
        return symbol ? memo(this._parentOfSymbol, symbol, s => s.getParent()) : undefined;
    }

    // Signatures

    public getSignatureDeclaration(signature: ts.Signature | undefined): ts.SignatureDeclaration | undefined {
        if (!signature) {
            return undefined;
        }
        return memo(
            this._signatureDeclaration,
            signature,
            s => s.declaration?.resolve() as ts.SignatureDeclaration | undefined
        );
    }

    public getSignatureParameters(signature: ts.Signature): readonly ts.Symbol[];
    public getSignatureParameters(signature: ts.Signature | undefined): readonly ts.Symbol[] | undefined;
    public getSignatureParameters(signature: ts.Signature | undefined): readonly ts.Symbol[] | undefined {
        return signature ? memo(this._signatureParameters, signature, s => s.getParameters()) : undefined;
    }

    public getSignatureTypeParameters(signature: ts.Signature | undefined): readonly ts.TypeParameter[] | undefined {
        return signature ? memo(this._signatureTypeParameters, signature, s => s.getTypeParameters()) : undefined;
    }
}
