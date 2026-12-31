import type AstTransformer from '../AstTransformer';
import * as cs from '../ir/Ir';
import * as csf from '../ir/IrFactory';
import { hasTag, JsDocTag } from '../jsDocTags';
import { NumericConversion } from '../numeric/NumericConversion';
import { NumericKind } from '../numeric/NumericKind';
import { NumericKindAnalysis } from '../numeric/NumericKindAnalysis';
import { NumericTypeNodes } from '../numeric/NumericTypeNodes';
import { createLazyTypeRef } from '../TransformerHelpers';
import { AlphaTabCore, NativeArrayType, TsBuiltin } from '../typeRegistry';
import * as ts from '../typescript';
import {
    buildNumberFromString,
    getDeclarationOrAssignmentType,
    isBind,
    isEnumFromOrToString,
    makeMemberAccess,
    makeTruthy,
    toInvariantString
} from './ExprHelpers';
import { visitTypedArrayRead } from './Operators';
import { warnBoxedResult } from './UnboxedResults';

export function visitCallExpression(state: AstTransformer, parent: cs.Node, expression: ts.CallExpression) {
    warnBoxedResult(state, expression);
    _warnSortWithoutComparison(state, expression);
    if (isBind(state, expression)) {
        return state.visitExpression(parent, (expression.expression as ts.PropertyAccessExpression).expression);
    }

    // String(x), BigInt(x), Number(x)
    if (ts.isIdentifier(expression.expression) && expression.arguments.length === 1) {
        switch (expression.expression.text) {
            case 'String': {
                const stringArgType = state.context.types.getTypeAtLocation(expression.arguments[0]);
                const tempParent = { parent: parent, nodeType: cs.SyntaxKind.ParenthesizedExpression } as cs.Node;
                const stringValue = state.visitExpression(tempParent, expression.arguments[0]);
                if (!stringValue) {
                    return null;
                }
                stringValue.parent = parent;
                if (
                    (stringArgType.flags &
                        (ts.TypeFlags.Number |
                            ts.TypeFlags.NumberLiteral |
                            ts.TypeFlags.Enum |
                            ts.TypeFlags.EnumLiteral)) !==
                    0
                ) {
                    return toInvariantString(state, stringValue);
                }
                // For other types, fall back to "" + x (string or unknown)
                const addWithString = csf.binaryExpression(parent, null!, '+', stringValue, expression);
                addWithString.left = csf.stringLiteral(addWithString, '');
                stringValue.parent = addWithString;
                return addWithString;
            }
            case 'BigInt':
                const bigIntCastExpression = csf.castExpression(
                    parent,
                    csf.primitiveType(null!, cs.PrimitiveType.Long),
                    null! as cs.Expression,
                    expression
                );

                const bigIntValue = state.visitExpression(bigIntCastExpression, expression.arguments[0])!;
                if (!bigIntValue) {
                    return null;
                }

                bigIntCastExpression.expression = bigIntValue;
                return bigIntCastExpression;
            case 'Number':
                const numberArgType = state.context.types.getTypeAtLocation(expression.arguments[0]);
                if ((numberArgType.flags & ts.TypeFlags.StringLike) !== 0) {
                    return buildNumberFromString(state, parent, expression);
                }

                const numebrCastExpression = csf.castExpression(
                    parent,
                    csf.primitiveType(null!, cs.PrimitiveType.Double),
                    null! as cs.Expression,
                    expression
                );

                const numberValue = state.visitExpression(numebrCastExpression, expression.arguments[0])!;
                if (!numberValue) {
                    return null;
                }

                numebrCastExpression.expression = numberValue;
                return numebrCastExpression;
        }
    }

    if (ts.isPropertyAccessExpression(expression.expression)) {
        const creation =
            _visitNativeArrayCreation(state, parent, expression, expression.expression) ??
            _visitConstructorCall(state, parent, expression, expression.expression);
        if (creation) {
            return creation;
        }
    }

    const callExpression = csf.invocation(parent, {} as cs.Expression, [], expression);
    callExpression.nullSafe = !!expression.questionDotToken;

    // chai
    if (ts.isIdentifier(expression.expression) && (expression.expression as ts.Identifier).text === 'expect') {
        callExpression.expression = csf.identifier(
            callExpression,
            `TestGlobals.${state.context.toMethodNameCase('expect')}`,
            expression.expression
        );
    } else if (
        ts.isPropertyAccessExpression(expression.expression) &&
        ts.isIdentifier(expression.expression.expression) &&
        expression.expression.expression.text === 'expect' &&
        expression.expression.name.text === 'fail'
    ) {
        callExpression.expression = csf.identifier(
            callExpression,
            `TestGlobals.${state.context.toMethodNameCase('fail')}`,
            expression.expression
        );
    } else if (state.context.numericKinds.isIntegerMinMax(expression)) {
        callExpression.expression = csf.identifier(
            callExpression,
            state.context.makeIntegerMinMaxFunction((expression.expression as ts.PropertyAccessExpression).name.text),
            expression.expression
        );
    } else {
        callExpression.expression = state.visitExpression(callExpression, expression.expression)!;
    }

    if (!callExpression.expression) {
        return null;
    }

    if (ts.isPropertyAccessExpression(expression.expression) && expression.expression.name.text === 'setPrototypeOf') {
        return null;
    }

    for (const a of expression.arguments) {
        const e = state.visitExpression(callExpression, a);
        if (e) {
            callExpression.arguments.push(e);
        }
    }

    if (expression.typeArguments) {
        callExpression.typeArguments = [];
        for (const a of expression.typeArguments) {
            callExpression.typeArguments!.push(createLazyTypeRef(state.context, callExpression, a));
        }
    }

    _useMethodWithoutResult(state, callExpression, expression);
    return makeTruthy(state, callExpression);
}

/** `list.splice(...);`: calls the `spliceWithoutResult` of the shared runtime, if the method has such a variant. */
function _useMethodWithoutResult(
    state: AstTransformer,
    call: cs.InvocationExpression,
    expression: ts.CallExpression
): void {
    const access = call.expression;
    if (!ts.isExpressionStatement(expression.parent) || !cs.isMemberAccessExpression(access) || !access.tsSymbol) {
        return;
    }
    const owner = state.context.types.getParentOfSymbol(access.tsSymbol)?.name;
    const name = `${access.tsSymbol.name}WithoutResult`;
    if (owner && state.context.getRuntimeMember(owner, name)) {
        access.member = state.context.toMethodNameCase(name);
        access.runtimeClass = owner;
        access.tsSymbol = undefined;
    }
}

function isNativeArraysMethod(method: ts.Expression, name: string): boolean {
    return (
        ts.isPropertyAccessExpression(method) &&
        ts.isIdentifier(method.expression) &&
        method.expression.text === NativeArrayType.factory &&
        method.name.text === name
    );
}

/** `NativeArrays.has(array, index)` */
export function isRangeCheck(call: ts.CallExpression): boolean {
    return isNativeArraysMethod(call.expression, 'has');
}

/** `NativeArrays.create<int16>(n)`: `new short[n]`, `ShortArray(n)`. */
function _visitNativeArrayCreation(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.CallExpression,
    method: ts.PropertyAccessExpression
): cs.Expression | undefined {
    if (!isNativeArraysMethod(method, 'create')) {
        return undefined;
    }
    if (!expression.typeArguments) {
        state.context.addTsNodeDiagnostics(
            expression,
            `${NativeArrayType.factory}.create needs the type of the elements: create<int32>(...)`,
            ts.DiagnosticCategory.Error
        );
        return csf.todoExpression(parent, expression);
    }
    const creation: cs.ArrayCreationExpression = {
        nodeType: cs.SyntaxKind.ArrayCreationExpression,
        parent,
        tsNode: expression
    };
    const type: cs.ArrayTypeNode = {
        nodeType: cs.SyntaxKind.ArrayTypeNode,
        parent: creation,
        isNative: true,
        elementType: createLazyTypeRef(state.context, creation, expression.typeArguments[0])
    };
    creation.type = type;
    creation.sizeExpression = state.visitExpression(creation, expression.arguments[0])!;
    return creation;
}

/** A call of a static method `@constructs`: `Point.of(1)` is `new Point(1)`. */
function _visitConstructorCall(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.CallExpression,
    method: ts.PropertyAccessExpression
): cs.Expression | undefined {
    const types = state.context.types;
    const declaration = types.getValueDeclaration(types.getSymbolAtLocation(method));
    if (!declaration || !ts.isMethodDeclaration(declaration) || !hasTag(declaration, JsDocTag.constructs)) {
        return undefined;
    }
    const creation = csf.newExpression(parent, createLazyTypeRef(state.context, null, expression), [], expression);
    creation.type.parent = creation;
    creation.arguments = expression.arguments.map(a => state.visitExpression(creation, a)!);
    return creation;
}

/**
 * Element types of an `array.filter(predicate)` call whose predicate narrows the element
 * type (explicit `x is S` or an inferred type predicate): TS types the result as `S[]`
 * while the runtime `filter` returns the receiver's element type. `undefined` for any
 * other call.
 */
export function getNarrowingFilterTypes(
    state: AstTransformer,
    expression: ts.CallExpression
): { source: ts.Type; narrowed: ts.Type } | undefined {
    if (
        expression.typeArguments ||
        expression.arguments.length !== 1 ||
        !ts.isPropertyAccessExpression(expression.expression) ||
        expression.expression.name.text !== 'filter'
    ) {
        return undefined;
    }
    const types = state.context.types;
    const receiverType = types.getNonNullableType(types.getTypeAtLocation(expression.expression.expression));
    if (!types.isArrayType(receiverType)) {
        return undefined;
    }
    const signature = types.getResolvedSignature(expression);
    if (!signature) {
        return undefined;
    }
    const resultType = types.getReturnTypeOfSignature(signature);
    if (!types.isArrayType(resultType)) {
        return undefined;
    }
    const source = types.getTypeArguments(receiverType as ts.TypeReference)[0];
    const narrowed = types.getTypeArguments(resultType as ts.TypeReference)[0];
    // nullability-only narrowing (`x => x !== null`) needs no cast
    if (!source || !narrowed || source === narrowed || types.getNonNullableType(source) === narrowed) {
        return undefined;
    }
    // a wider target (`const all: Base[] = xs.filter(isDerived)`) keeps the source element type
    const contextualType = types.getContextualType(expression);
    if (contextualType) {
        const target = types.getNonNullableType(contextualType);
        if (!types.isArrayType(target) || types.getTypeArguments(target as ts.TypeReference)[0] !== narrowed) {
            return undefined;
        }
    }
    return { source, narrowed };
}

/**
 * The source and result element types of `array.map(callback)` whose callback has a written return
 * type naming a numeric family type (`(x: int32): int32 => …`), as type nodes: C#'s `Map` overload for
 * an `int`-returning callback yields a `double` list (a JS `number[]`), so the call names its type
 * arguments. `undefined` for any other call.
 */
export function getFamilyMapTypes(
    state: AstTransformer,
    expression: ts.CallExpression
): { source: cs.LazyTypeRef; result: cs.LazyTypeRef } | undefined {
    const callback = expression.arguments[0];
    if (
        expression.typeArguments ||
        expression.arguments.length !== 1 ||
        !ts.isPropertyAccessExpression(expression.expression) ||
        expression.expression.name.text !== 'map' ||
        !callback ||
        !(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) ||
        !callback.type ||
        callback.parameters.length === 0
    ) {
        return undefined;
    }
    const types = state.context.types;
    const receiverType = types.getNonNullableType(types.getTypeAtLocation(expression.expression.expression));
    if (!types.isArrayType(receiverType) || !NumericTypeNodes.containsFamilyType(types, callback.type)) {
        return undefined;
    }
    const parameter = callback.parameters[0];
    const signature = types.getSignatureFromDeclaration(callback);
    if (!signature) {
        return undefined;
    }
    return {
        source: createLazyTypeRef(
            state.context,
            null,
            parameter,
            types.getTypeAtLocation(parameter),
            undefined,
            state.context.numericKinds.writtenTypeNodeOf(parameter)
        ),
        result: createLazyTypeRef(state.context, null, callback.type, types.getReturnTypeOfSignature(signature))
    };
}

/**
 * The value type `T` of a `Promise.reject(reason)` call without explicit type arguments, as TS
 * inferred it from the expected `Promise<T>`; `undefined` for other calls or `Promise<never>`.
 */
export function getPromiseRejectResultType(state: AstTransformer, expression: ts.CallExpression): ts.Type | undefined {
    if (
        expression.typeArguments ||
        !ts.isPropertyAccessExpression(expression.expression) ||
        expression.expression.name.text !== 'reject' ||
        !state.context.globals.isPromise(state.context.types.getTypeAtLocation(expression))
    ) {
        return undefined;
    }
    const types = state.context.types;
    const receiver = types.getSymbolAtLocation(expression.expression.expression);
    if (receiver?.name !== 'Promise') {
        return undefined;
    }
    const resultType = types.getTypeAtLocation(expression) as ts.TypeReference;
    const valueType = types.getTypeArguments(resultType)[0];
    if (!valueType || valueType.flags & (ts.TypeFlags.Never | ts.TypeFlags.Any | ts.TypeFlags.Unknown)) {
        return undefined;
    }
    return valueType;
}

export function visitNewExpression(state: AstTransformer, parent: cs.Node, expression: ts.NewExpression) {
    const symbol = state.context.types.getSymbolAtLocation(expression.expression);
    let type: ts.Type | undefined = undefined;
    if (symbol) {
        type = state.context.types.getTypeOfSymbolAtLocation(symbol, expression.expression) ?? null;
    }

    if (state.context.types.getSymbolOfType(type)?.name === 'PromiseConstructor') {
        const invocation = csf.invocation(parent, {} as cs.Identifier, [], expression);

        invocation.expression = makeMemberAccess(
            state,
            invocation,
            state.context.makeTypeName(AlphaTabCore.typeHelper),
            state.context.toMethodNameCase('createPromise')
        );

        const e = state.visitExpression(invocation, expression.arguments![0]);
        if (e) {
            invocation.arguments.push(e);
        }

        const isVoidPromise =
            !expression.typeArguments || expression.typeArguments[0].kind === ts.SyntaxKind.VoidKeyword;

        if (!isVoidPromise) {
            invocation.typeArguments = [];
            for (const a of expression.typeArguments!) {
                invocation.typeArguments!.push(createLazyTypeRef(state.context, invocation, a));
            }
        } else if (e && cs.isLambdaExpression(e)) {
            e.parameters[0].type = {
                nodeType: cs.SyntaxKind.FunctionTypeNode,
                parameterTypes: [],
                parent: e,
                returnType: {
                    nodeType: cs.SyntaxKind.PrimitiveTypeNode,
                    parent: e,
                    type: cs.PrimitiveType.Void
                } as cs.PrimitiveTypeNode
            } as cs.FunctionTypeNode;
        }
        return invocation;
    }

    const csType = createLazyTypeRef(state.context, null, expression.expression, type, symbol);
    const newExpression = csf.newExpression(parent, csType, [], expression);

    newExpression.type.parent = newExpression;

    if (expression.typeArguments) {
        csType.typeArguments = [];
        for (const a of expression.typeArguments) {
            csType.typeArguments!.push(createLazyTypeRef(state.context, newExpression, a));
        }
    } else {
        const typeAtLocation = state.context.types.getTypeAtLocation(expression) as ts.TypeReference;
        const typeArgumentsAtLocation = state.context.types.getReferenceTypeArguments(typeAtLocation);
        if (typeArgumentsAtLocation && typeArgumentsAtLocation.length > 0) {
            const declarationOrAssignmentType = getDeclarationOrAssignmentType(state);
            const actualTypeArguments = state.context.types.getReferenceTypeArguments(
                declarationOrAssignmentType as ts.TypeReference
            );
            // we have some inferred type arguments here
            if (actualTypeArguments && actualTypeArguments.length === typeArgumentsAtLocation.length) {
                csType.typeArguments = [];
                for (const a of actualTypeArguments) {
                    csType.typeArguments!.push(
                        createLazyTypeRef(state.context, newExpression, expression.expression, a)
                    );
                }
            } else {
                csType.typeArguments = [];

                // ignore and hope for the best in the target language (e.g. new Uint8Array is nowadays a Uint8Array<ArrayBuffer>)
                // state._context.addTsNodeDiagnostics(
                //     expression,
                //     'Cannot infer type arguments on generic object creation',
                //     ts.DiagnosticCategory.Error
                // );
            }
        }
    }

    if (expression.arguments) {
        for (const a of expression.arguments) {
            const e = state.visitExpression(newExpression, a);
            if (e) {
                newExpression.arguments.push(e);
            }
        }
    }

    if (
        type &&
        state.context.types.getSymbolOfType(type) &&
        state.context.types.getSymbolOfType(type).name === 'ArrayConstructor' &&
        newExpression.arguments.length === 1
    ) {
        newExpression.arguments[0] = NumericConversion.toArrayLength(state, newExpression.arguments[0]);
    }

    return newExpression;
}

export function visitPropertyAccessExpression(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.PropertyAccessExpression
) {
    const tsSymbol = state.context.types.getSymbolAtLocation(expression);

    // check if member is delegated
    const delegation = state.context.getDelegatedName(tsSymbol);
    if (delegation != null) {
        return csf.identifier(parent, delegation);
    }

    const memberAccess = csf.memberAccess(
        parent,
        {} as cs.Expression,
        state.context.toPropertyNameCase(expression.name.text),
        expression
    );
    memberAccess.tsSymbol = tsSymbol;

    let convertToInvocation = false;

    if (memberAccess.tsSymbol) {
        if (state.context.isMethodSymbol(memberAccess.tsSymbol)) {
            memberAccess.member = state.context.buildMethodName(expression.name);
        } else if (state.context.isPropertySymbol(memberAccess.tsSymbol)) {
            memberAccess.member = state.context.toPropertyNameCase(expression.name.text);
        } else if (memberAccess.tsSymbol.flags & ts.SymbolFlags.EnumMember) {
            memberAccess.member = expression.name.text;
        }
        memberAccess.member =
            state.context.getTargetName(state.context.types.getValueDeclaration(memberAccess.tsSymbol)) ??
            memberAccess.member;
    }

    if (
        memberAccess.tsSymbol &&
        expression.parent.kind === ts.SyntaxKind.CaseClause &&
        (expression.parent as ts.CaseClause).expression === expression
    ) {
        state.context.symbols.markConst(memberAccess.tsSymbol);
    }

    if (memberAccess.tsSymbol) {
        let parentSymbol = state.context.types.getParentOfSymbol(memberAccess.tsSymbol);
        if (!parentSymbol) {
            const propertyDeclaration = state.context.types
                .getDeclarations(memberAccess.tsSymbol)
                ?.find(d => ts.isPropertyDeclaration(d) || ts.isPropertySignatureDeclaration(d));
            if (propertyDeclaration) {
                parentSymbol =
                    propertyDeclaration.parent &&
                    (ts.isClassLike(propertyDeclaration.parent) ||
                        ts.isInterfaceDeclaration(propertyDeclaration.parent))
                        ? state.context.types.getSymbolAtLocation(propertyDeclaration.parent.name!)
                        : undefined;
            }
        }
        if (parentSymbol) {
            const renamed = getSymbolName(state, parentSymbol, memberAccess.tsSymbol!);
            const isSharedPush = renamed === 'Add' && !isSinglePush(expression);
            if (renamed && !isSharedPush) {
                memberAccess.member = renamed;
            }

            convertToInvocation = convertPropertyToInvocation(state, parentSymbol, memberAccess.tsSymbol!);
        }
    }

    if (expression.questionDotToken) {
        memberAccess.nullSafe = true;
    }

    memberAccess.expression = state.visitExpression(memberAccess, expression.expression)!;
    if (!memberAccess.expression) {
        return null;
    }

    if (state.context.numericKinds.isTypedArrayIntLength(expression)) {
        memberAccess.member = state.context.toPropertyNameCase('intLength');
    }

    if (convertToInvocation && !ts.isCallExpression(expression.parent)) {
        const invocation: cs.InvocationExpression = {
            nodeType: cs.SyntaxKind.InvocationExpression,
            expression: memberAccess,
            arguments: [],
            tsNode: memberAccess.tsNode,
            tsSymbol: memberAccess.tsSymbol,
            parent: memberAccess.parent,
            skipEmit: memberAccess.skipEmit
        };

        memberAccess.parent = invocation;

        return state.smartCastLowering.wrapToSmartCast(parent, invocation, expression);
    }
    return state.smartCastLowering.wrapToSmartCast(parent, memberAccess, expression);
}

export function visitElementAccessExpression(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.ElementAccessExpression
) {
    // Enum[enumValue] => value.toString()
    // Enum[string] => TypeHelper.parseEnum<Type>(value, Type)
    if (isEnumFromOrToString(state, expression)) {
        const elementType = state.context.types.getTypeAtLocation(expression);

        if (elementType === state.context.types.getStringType()) {
            const callExpr = csf.invocation(parent, {} as cs.Expression, [], expression);

            const memberAccess = csf.memberAccess(
                callExpr,
                {} as cs.Expression,
                state.context.toMethodNameCase('toString'),
                expression
            );
            callExpr.expression = memberAccess;

            memberAccess.expression = state.visitExpression(memberAccess, expression.argumentExpression)!;
            if (!memberAccess.expression) {
                return null;
            }

            return callExpr;
        }

        const callExpr = csf.invocation(parent, {} as cs.Expression, [], expression);

        callExpr.expression = makeMemberAccess(
            state,
            callExpr,
            state.context.makeTypeName(AlphaTabCore.typeHelper),
            state.context.toMethodNameCase('parseEnum')
        );

        const enumType = state.context.types.getTypeAtLocation(expression.expression);
        callExpr.typeArguments = [
            createLazyTypeRef(
                state.context,
                callExpr,
                expression.argumentExpression,
                enumType,
                state.context.types.getSymbolOfType(enumType)
            )
        ];

        const typeOf: cs.TypeOfExpression = {
            nodeType: cs.SyntaxKind.TypeOfExpression,
            parent: callExpr
        };
        typeOf.type = createLazyTypeRef(
            state.context,
            typeOf,
            expression.argumentExpression,
            enumType,
            state.context.types.getSymbolOfType(enumType)
        );

        callExpr.arguments = [state.visitExpression(callExpr, expression.argumentExpression)!, typeOf];

        return callExpr;
    }

    const argumentSymbol = state.context.types.getSymbolAtLocation(expression.argumentExpression);
    const elementAccessMethod = argumentSymbol ? state.context.getNameFromSymbol(argumentSymbol) : '';
    if (elementAccessMethod) {
        const memberAccess = csf.memberAccess(
            parent,
            {} as cs.Expression,
            state.context.toMethodNameCase(elementAccessMethod),
            expression
        );
        memberAccess.nullSafe = !!expression.questionDotToken;

        memberAccess.expression = state.visitExpression(memberAccess, expression.expression)!;
        if (!memberAccess.expression) {
            return null;
        }

        return memberAccess;
    }

    _checkMissingIndex(state, expression);

    if (_isTypedArrayIntRead(state, expression)) {
        return visitTypedArrayRead(state, parent, expression);
    }

    const elementAccess = {
        expression: {} as cs.Expression,
        argumentExpression: {} as cs.Expression,
        parent: parent,
        tsNode: expression,
        nodeType: cs.SyntaxKind.ElementAccessExpression,
        nullSafe: !!expression.questionDotToken
    } as cs.ElementAccessExpression;

    elementAccess.expression = state.visitExpression(elementAccess, expression.expression)!;
    if (!elementAccess.expression) {
        return null;
    }

    const argumentExpression = state.visitExpression(elementAccess, expression.argumentExpression)!;
    if (!argumentExpression) {
        return null;
    }

    const symbol = state.context.types.getSymbolAtLocation(expression.expression);
    const isArrayTupleAccessor = state.context.isSymbolArrayTupleInstance(expression.expression);
    let type = symbol
        ? state.context.types.getTypeOfSymbolAtLocation(symbol!, expression.expression)
        : state.context.types.getTypeAtLocation(expression.expression);
    if (type) {
        type = state.context.types.getNonNullableType(type);
    }
    const typeSymbol = type && state.context.types.getSymbolOfType(type);
    const isArrayAccessor =
        (!isArrayTupleAccessor && !symbol) ||
        (typeSymbol &&
            (typeSymbol.name === NativeArrayType.name ||
                !!state.context.types.getMembersOfSymbol(typeSymbol)?.has(ts.escapeLeadingUnderscores('slice'))));

    const forceCast = false;
    if (type && isArrayAccessor && _canHaveFraction(state, type, expression.argumentExpression)) {
        const position = csf.invocation(elementAccess, null!, [argumentExpression], expression.argumentExpression);
        position.expression = makeMemberAccess(
            state,
            position,
            state.context.makeTypeName(AlphaTabCore.positions),
            state.context.toMethodNameCase('index')
        );
        elementAccess.argumentExpression = position;
    } else if (isArrayAccessor) {
        elementAccess.argumentExpression = NumericConversion.toArrayIndex(
            state,
            parent,
            argumentExpression,
            expression.argumentExpression
        );
    } else if (isArrayTupleAccessor) {
        let index = expression.argumentExpression;
        while (ts.isParenthesizedExpression(index)) {
            index = index.expression;
        }

        // x[0] -> x.V1
        if (ts.isNumericLiteral(index)) {
            const memberAccess = csf.memberAccess(
                parent,
                elementAccess.expression,
                state.context.toPropertyNameCase(`v${index.text}`),
                expression
            );
            memberAccess.nullSafe = !!expression.questionDotToken;
            return memberAccess;
        }
        // x[expr] -> x[expr] as Type
        state.context.addTsNodeDiagnostics(
            expression,
            'Dynamic expressions on tuple types are not supported',
            ts.DiagnosticCategory.Error
        );
    } else {
        elementAccess.argumentExpression = argumentExpression;
        argumentExpression.parent = elementAccess;
    }

    return state.smartCastLowering.wrapToSmartCast(parent, elementAccess, expression, forceCast);
}

export function visitIdentifier(state: AstTransformer, parent: cs.Node, expression: ts.Identifier) {
    if (expression.text === 'undefined') {
        return csf.nullLiteral(parent, expression);
    }

    const identifier = csf.identifier(parent, '', expression);
    identifier.tsSymbol = state.context.types.getSymbolAtLocation(expression);

    identifier.text = expression.text;

    if (identifier.tsSymbol) {
        if (identifier.tsSymbol === state.constructedLocal) {
            return csf.thisLiteral(parent, expression);
        }
        if (identifier.tsSymbol) {
            if (state.context.isMethodSymbol(identifier.tsSymbol)) {
                identifier.text = state.context.toMethodNameCase(identifier.text);
            } else if (state.context.isPropertySymbol(identifier.tsSymbol)) {
                identifier.text = state.context.toPropertyNameCase(identifier.text);
            }
        }

        if (_isBuiltinClassPassedAsValue(state, expression, identifier.tsSymbol)) {
            return {
                parent: parent,
                nodeType: cs.SyntaxKind.TypeOfExpression,
                tsNode: expression,
                expression: identifier
            } as cs.TypeOfExpression;
        }

        switch (expression.parent.kind) {
            case ts.SyntaxKind.PropertyAccessExpression:
            case ts.SyntaxKind.BinaryExpression:
                break;
            default:
                switch (identifier.tsSymbol.flags) {
                    case ts.SymbolFlags.Alias:
                        // imported identifiers: only type-shaped symbols (e.g. enums passed as value)
                        // become a typeof, imported variables and functions stay values.
                        if (!_isTypeShapedAlias(state, identifier.tsSymbol)) {
                            break;
                        }
                        return {
                            parent: parent,
                            nodeType: cs.SyntaxKind.TypeOfExpression,
                            tsNode: expression,
                            expression: identifier
                        } as cs.TypeOfExpression;
                    case ts.SymbolFlags.RegularEnum:
                        return {
                            parent: parent,
                            nodeType: cs.SyntaxKind.TypeOfExpression,
                            tsNode: expression,
                            expression: identifier
                        } as cs.TypeOfExpression;
                }
                break;
        }
    }

    return state.smartCastLowering.wrapToSmartCast(parent, identifier, expression);
}

/**
 * A lib class such as `Int16Array` or `RangeError` (an interface plus a `var` holding its
 * constructor) passed as a call argument, e.g. `expect(x).toBeInstanceOf(Int16Array)`.
 * The targets have no constructor values, so it becomes a type reference.
 */
function _isBuiltinClassPassedAsValue(state: AstTransformer, expression: ts.Identifier, symbol: ts.Symbol): boolean {
    if (!ts.isCallExpression(expression.parent) || !expression.parent.arguments.includes(expression)) {
        return false;
    }
    if ((symbol.flags & ts.SymbolFlags.Interface) === 0 || (symbol.flags & ts.SymbolFlags.Variable) === 0) {
        return false;
    }
    return !!state.context.types.getDeclarations(symbol)?.every(d => state.context.isDeclaredInDefaultLibrary(d));
}

function _isTypeShapedAlias(state: AstTransformer, symbol: ts.Symbol): boolean {
    const aliased = state.context.types.getAliasedSymbol(symbol);
    return (
        (aliased.flags &
            (ts.SymbolFlags.Class | ts.SymbolFlags.Enum | ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias)) !==
        0
    );
}

export function getSymbolName(_state: AstTransformer, parentSymbol: ts.Symbol, symbol: ts.Symbol): string | null {
    switch (parentSymbol.name) {
        case TsBuiltin.Array:
            switch (symbol.name) {
                case 'length':
                    return 'Count';
                case 'push':
                    return 'Add';
                case 'indexOf':
                    // `IList<T>.IndexOf` finds `NaN` and compares objects with `Equals`
                    return 'IndexOfItem';
            }
            break;
        case 'String':
            switch (symbol.name) {
                case 'includes':
                    return 'Contains';
                case 'trimRight':
                    return 'TrimEnd';
                case 'trimLeft':
                    return 'TrimStart';
                case 'substring':
                    return 'SubstringIndex';
                case 'split':
                    // `string.Split` gives an array
                    return 'SplitBy';
            }
            break;
        case 'Number':
            switch (symbol.name) {
                case 'toString':
                    return 'ToInvariantString';
            }
            break;
    }
    return null;
}

/** `list.push(x);`, which adds one element without an array for the arguments and without a result. */
export function isSinglePush(callee: ts.PropertyAccessExpression): boolean {
    const call = callee.parent;
    return (
        callee.name.text === 'push' &&
        ts.isCallExpression(call) &&
        ts.isExpressionStatement(call.parent) &&
        call.arguments.length === 1 &&
        !ts.isSpreadElement(call.arguments[0])
    );
}

export function convertPropertyToInvocation(
    _state: AstTransformer,
    parentSymbol: ts.Symbol,
    symbol: ts.Symbol
): boolean {
    switch (parentSymbol.name) {
        case TsBuiltin.Error:
            switch (symbol.name) {
                case 'stack':
                case 'cause':
                    return true;
            }
            break;
        // chai assertions
        case 'Assertion':
            return true;
    }
    return false;
}

/**
 * Reports `list[i] ?? x`, `list[i]?.y` and `list[i] === undefined` on arrays and typed arrays whose
 * elements are never `null` or `undefined`: they ask for an element that does not exist, which is
 * `undefined` in JavaScript and an exception in C# and Kotlin.
 */
function _checkMissingIndex(state: AstTransformer, expression: ts.ElementAccessExpression): void {
    const { types, numericKinds } = state.context;
    if (!_asksForMissing(expression)) {
        return;
    }
    const list = types.getNonNullableType(types.getTypeAtLocation(expression.expression));
    const element = types.getTypeAtLocation(expression);
    if (
        (types.isArrayType(list) || numericKinds.typedArrayElementKind(expression.expression) !== NumericKind.None) &&
        types.getNonNullableType(element) === element &&
        (element.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter)) === 0
    ) {
        state.context.addTsNodeDiagnostics(
            expression,
            'Reading an index that does not exist is an error in C# and Kotlin: compare the index with the length first',
            ts.DiagnosticCategory.Error
        );
    }
}

/**
 * Whether `index` of a list or typed array of the shared runtime may be no whole number. No element has such an
 * index, so `Positions.index` checks it instead of a cast.
 */
function _canHaveFraction(state: AstTransformer, type: ts.Type, index: ts.Expression): boolean {
    return (
        (type.flags & ts.TypeFlags.StringLike) === 0 &&
        state.context.types.getSymbolOfType(type)?.name !== NativeArrayType.name &&
        state.context.numericKinds.operandKind(index) === NumericKind.Double &&
        !state.context.numericKinds.isEnumValue(index) &&
        !NumericKindAnalysis.isIntegerLiteral(index)
    );
}

/** Whether the parent of `expression` handles `null` or `undefined`. */
function _asksForMissing(expression: ts.Expression): boolean {
    let node: ts.Node = expression;
    while (ts.isParenthesizedExpression(node.parent) || ts.isAsExpression(node.parent)) {
        node = node.parent;
    }
    const parent = node.parent;
    if (ts.isBinaryExpression(parent)) {
        const other = parent.left === node ? parent.right : parent.left;
        switch (parent.operatorToken.kind) {
            case ts.SyntaxKind.QuestionQuestionToken:
            case ts.SyntaxKind.QuestionQuestionEqualsToken:
                return parent.left === node;
            case ts.SyntaxKind.EqualsEqualsToken:
            case ts.SyntaxKind.EqualsEqualsEqualsToken:
            case ts.SyntaxKind.ExclamationEqualsToken:
            case ts.SyntaxKind.ExclamationEqualsEqualsToken:
                return (
                    other.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(other) && other.text === 'undefined')
                );
            default:
                return false;
        }
    }
    return (
        (ts.isPropertyAccessExpression(parent) ||
            ts.isElementAccessExpression(parent) ||
            ts.isCallExpression(parent)) &&
        parent.expression === node &&
        !!parent.questionDotToken
    );
}

function _warnSortWithoutComparison(state: AstTransformer, expression: ts.CallExpression): void {
    const method = expression.expression;
    if (expression.arguments.length > 0 || !ts.isPropertyAccessExpression(method) || method.name.text !== 'sort') {
        return;
    }
    const { types } = state.context;
    const owner = types.getParentOfSymbol(types.getSymbolAtLocation(method))?.name;
    if (owner && state.context.getRuntimeMember(owner, 'sort')) {
        state.context.addWarning(
            expression,
            'sort-without-comparison',
            '`sort` without a comparison orders a list by text, also numbers: 10 comes before 9, and a typed array by value. Write `sort((a, b) => a - b)` for numbers or `sort((a, b) => a.localeCompare(b))` for texts'
        );
    }
}

/**
 * A typed-array read with a family-integer index (§9.7), emitted as `GetAt(k)`: not an assignment
 * or increment target (stores go through `SetAt` or keep the indexer) and not optional (`a?.[k]`).
 */
function _isTypedArrayIntRead(state: AstTransformer, expression: ts.ElementAccessExpression): boolean {
    const kinds = state.context.numericKinds;
    if (
        expression.questionDotToken ||
        kinds.typedArrayElementKind(expression.expression) === NumericKind.None ||
        !kinds.isIntIndex(expression.argumentExpression)
    ) {
        return false;
    }
    const node = NumericKindAnalysis.outermostParenthesized(expression);
    const parent = node.parent;
    if (
        ts.isBinaryExpression(parent) &&
        parent.left === node &&
        NumericKindAnalysis.isAssignmentOperator(parent.operatorToken.kind)
    ) {
        return false;
    }
    return !(
        (ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) &&
        (parent.operator === ts.SyntaxKind.PlusPlusToken || parent.operator === ts.SyntaxKind.MinusMinusToken)
    );
}
