import ts from '@typescript/typescript6';

/**
 * Global types the checker exposes through its internal `getGlobal*Type` accessors.
 */
export type GlobalTypeName = 'Promise' | 'PromiseLike' | 'Iterable' | 'Iterator' | 'Generator' | 'ArrayLike';

/**
 * Checker members that are not declared on the public `ts.TypeChecker`. Each is optional so a
 * checker without them yields `undefined` instead of a runtime error.
 */
interface InternalChecker {
    getGlobalPromiseType?(reportErrors: boolean): ts.Type | undefined;
    getGlobalPromiseLikeType?(reportErrors: boolean): ts.Type | undefined;
    getGlobalIterableType?(reportErrors: boolean): ts.Type | undefined;
    getGlobalIteratorType?(reportErrors: boolean): ts.Type | undefined;
    getGlobalGeneratorType?(reportErrors: boolean): ts.Type | undefined;
    getGlobalArrayLikeType?(reportErrors: boolean): ts.Type | undefined;
    resolveName?(
        name: string,
        location: ts.Node | undefined,
        meaning: ts.SymbolFlags,
        excludeGlobals: boolean
    ): ts.Symbol | undefined;
}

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

/**
 * The transpiler's only access to type information: checker queries and reads of type, symbol
 * and signature objects.
 *
 * Checker queries are memoized per instance, keyed by argument identity. The program is fully
 * checked before emitting, so a query answers the same for the same arguments. A repeated query
 * returns the identical object, also where the checker builds a fresh type per call (object and
 * array literals); queries that build new nodes (`typeToTypeNode`) are not memoized. Type, symbol and signature members other than
 * `flags`, `name` and `escapedName` are read through the methods here too, so callers never depend
 * on the object shape of a particular TypeScript backend. Method names follow the TypeScript 7
 * API (`Checker`, `Type`, `Symbol` and `Signature`), with the semantics of the TypeScript 6
 * members they replace.
 *
 * One instance lives as long as its emitter context: the transform, the IR passes and the
 * printers all query it.
 */
export default class TypeQueries {
    private readonly _checker: ts.TypeChecker;

    private readonly _typeAtLocation = new Map<ts.Node, ts.Type>();
    private readonly _symbolAtLocation = new Map<ts.Node, ts.Symbol | undefined>();
    private readonly _resolvedSignature = new Map<ts.CallLikeExpression, ts.Signature | undefined>();
    private readonly _nonNullableType = new Map<ts.Type, ts.Type>();
    private readonly _contextualType = new Map<ts.Expression, ts.Type | undefined>();
    private readonly _typeOfSymbolAtLocation = new Map<ts.Symbol, Map<ts.Node, ts.Type>>();
    private readonly _typeOfSymbol = new Map<ts.Symbol, ts.Type>();
    private readonly _declaredTypeOfSymbol = new Map<ts.Symbol, ts.Type>();
    private readonly _isTupleType = new Map<ts.Type, boolean>();
    private readonly _isArrayType = new Map<ts.Type, boolean>();
    private readonly _returnTypeOfSignature = new Map<ts.Signature, ts.Type>();
    private readonly _signatureFromDeclaration = new Map<ts.SignatureDeclaration, ts.Signature | undefined>();
    private readonly _aliasedSymbol = new Map<ts.Symbol, ts.Symbol>();
    private readonly _typeFromTypeNode = new Map<ts.TypeNode, ts.Type>();
    private readonly _baseTypeOfLiteralType = new Map<ts.Type, ts.Type>();
    private readonly _propertyOfType = new Map<ts.Type, Map<string, ts.Symbol | undefined>>();
    private readonly _propertiesOfType = new Map<ts.Type, ts.Symbol[]>();
    private readonly _signaturesOfType = new Map<ts.Type, Map<ts.SignatureKind, readonly ts.Signature[]>>();
    private readonly _typeArguments = new Map<ts.TypeReference, readonly ts.Type[]>();
    private readonly _isTypeAssignableTo = new Map<ts.Type, Map<ts.Type, boolean>>();

    private _booleanType: ts.Type | undefined;
    private _numberType: ts.Type | undefined;
    private _stringType: ts.Type | undefined;
    private _nullType: ts.Type | undefined;
    private _unknownType: ts.Type | undefined;

    public constructor(checker: ts.TypeChecker) {
        this._checker = checker;
    }

    /**
     * Called before the transform visits `sourceFile`; the place to fetch the file's type
     * information in bulk on backends where each query is a round trip.
     */
    public prepareFile(_sourceFile: ts.SourceFile): void {}

    // Checker queries

    public getTypeAtLocation(node: ts.Node): ts.Type {
        return memo(this._typeAtLocation, node, n => this._checker.getTypeAtLocation(n));
    }

    public getSymbolAtLocation(node: ts.Node): ts.Symbol | undefined {
        return memo(this._symbolAtLocation, node, n => this._checker.getSymbolAtLocation(n));
    }

    public getResolvedSignature(node: ts.CallLikeExpression): ts.Signature | undefined {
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

    public getSignatureFromDeclaration(declaration: ts.SignatureDeclaration): ts.Signature | undefined {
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
        return memo(this._propertiesOfType, type, t => this._checker.getPropertiesOfType(t));
    }

    public getSignaturesOfType(type: ts.Type, kind: ts.SignatureKind): readonly ts.Signature[] {
        return memo(nestedMap(this._signaturesOfType, type), kind, k => this._checker.getSignaturesOfType(type, k));
    }

    public getTypeArguments(type: ts.TypeReference): readonly ts.Type[] {
        return memo(this._typeArguments, type, t => this._checker.getTypeArguments(t));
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
        return this._checker.getShorthandAssignmentValueSymbol(location);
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
        return (this._checker as unknown as InternalChecker).resolveName?.(name, location, meaning, excludeGlobals);
    }

    /**
     * The global type from the checker's internal `getGlobal*Type` accessor; `undefined` when the
     * accessor is missing or the global is not declared. Reports no diagnostic.
     */
    public getGlobalType(name: GlobalTypeName): ts.Type | undefined {
        const internal = this._checker as unknown as InternalChecker;
        switch (name) {
            case 'Promise':
                return internal.getGlobalPromiseType?.(false);
            case 'PromiseLike':
                return internal.getGlobalPromiseLikeType?.(false);
            case 'Iterable':
                return internal.getGlobalIterableType?.(false);
            case 'Iterator':
                return internal.getGlobalIteratorType?.(false);
            case 'Generator':
                return internal.getGlobalGeneratorType?.(false);
            case 'ArrayLike':
                return internal.getGlobalArrayLikeType?.(false);
        }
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

    /**
     * The documentation comment of `symbol`, as `ts.Symbol.getDocumentationComment` returns it.
     */
    public getDocumentationComment(symbol: ts.Symbol): ts.SymbolDisplayPart[] {
        return symbol.getDocumentationComment(this._checker);
    }

    // Types

    public getSymbolOfType(type: ts.Type): ts.Symbol;
    public getSymbolOfType(type: ts.Type | undefined): ts.Symbol | undefined;
    public getSymbolOfType(type: ts.Type | undefined): ts.Symbol | undefined {
        return type?.symbol;
    }

    public getAliasSymbol(type: ts.Type | undefined): ts.Symbol | undefined {
        return type?.aliasSymbol;
    }

    public getAliasTypeArguments(type: ts.Type | undefined): readonly ts.Type[] | undefined {
        return type?.aliasTypeArguments;
    }

    /**
     * The members of a union or intersection, in the checker's order.
     */
    public getConstituentTypes(type: ts.UnionOrIntersectionType): ts.Type[] {
        return type.types;
    }

    public getTargetOfReference(type: ts.TypeReference): ts.GenericType {
        return type.target;
    }

    /**
     * The object flags of an object type; `0` for any other type.
     */
    public getObjectFlags(type: ts.Type): ts.ObjectFlags {
        return type.flags & ts.TypeFlags.Object ? (type as ts.ObjectType).objectFlags : 0;
    }

    public getLiteralValue(type: ts.StringLiteralType): string;
    public getLiteralValue(type: ts.NumberLiteralType): number;
    public getLiteralValue(type: ts.LiteralType): string | number | ts.PseudoBigInt;
    public getLiteralValue(type: ts.LiteralType): string | number | ts.PseudoBigInt {
        return type.value;
    }

    /**
     * The intrinsic name (`object`, `number`, ...) of an intrinsic type; `undefined` for any other
     * type.
     */
    public getIntrinsicName(type: ts.Type): string | undefined {
        return 'intrinsicName' in type ? (type.intrinsicName as string) : undefined;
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
        return symbol?.declarations;
    }

    public getValueDeclaration(symbol: ts.Symbol | undefined): ts.Declaration | undefined {
        return symbol?.valueDeclaration;
    }

    public getMembersOfSymbol(symbol: ts.Symbol | undefined): ts.SymbolTable | undefined {
        return symbol?.members;
    }

    /**
     * The symbol that declares `symbol` as a member or export, as the checker links them.
     */
    public getParentOfSymbol(symbol: ts.Symbol | undefined): ts.Symbol | undefined {
        return (symbol as { parent?: ts.Symbol } | undefined)?.parent;
    }

    // Signatures

    public getSignatureDeclaration(
        signature: ts.Signature | undefined
    ): ts.SignatureDeclaration | ts.JSDocSignature | undefined {
        return signature?.declaration;
    }

    public getSignatureParameters(signature: ts.Signature): readonly ts.Symbol[];
    public getSignatureParameters(signature: ts.Signature | undefined): readonly ts.Symbol[] | undefined;
    public getSignatureParameters(signature: ts.Signature | undefined): readonly ts.Symbol[] | undefined {
        return signature?.parameters;
    }

    public getSignatureTypeParameters(signature: ts.Signature | undefined): readonly ts.TypeParameter[] | undefined {
        return signature?.typeParameters;
    }
}
