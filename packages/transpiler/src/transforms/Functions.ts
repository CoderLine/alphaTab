import type AstTransformer from '../AstTransformer';
import * as cs from '../ir/Ir';
import * as csf from '../ir/IrFactory';
import { createLazyTypeRef } from '../TransformerHelpers';
import { AlphaTabCore } from '../typeRegistry';
import * as ts from '../typescript';
import { makeMemberAccess } from './ExprHelpers';
import { makeParameter, visitTopLevelFunctionDeclaration } from './Members';

export function visitFunctionExpression(state: AstTransformer, parent: cs.Node, expression: ts.FunctionExpression) {
    if (expression.name) {
        state.context.addWarning(
            expression,
            'named-function',
            'Local functions with names have no matching kind in C#, name will be omitted'
        );
    }

    const lambdaExpression = {
        nodeType: cs.SyntaxKind.LambdaExpression,
        parent: parent,
        tsNode: expression,
        body: {} as cs.Expression,
        parameters: [],
        returnType: {} as cs.TypeNode
    } as cs.LambdaExpression;

    const signature = state.context.types.getSignatureFromDeclaration(expression);
    if (!signature) {
        state.context.addNodeDiagnostics(
            lambdaExpression,
            'Could not get signature for function',
            ts.DiagnosticCategory.Error
        );
        lambdaExpression.returnType = csf.primitiveType(lambdaExpression, cs.PrimitiveType.Void);
    } else {
        const returnType = state.context.types.getReturnTypeOfSignature(signature);
        lambdaExpression.returnType = createLazyTypeRef(
            state.context,
            lambdaExpression,
            expression.type ?? expression,
            returnType
        );
    }

    for (const p of expression.parameters) {
        lambdaExpression.parameters.push(makeParameter(state, lambdaExpression, p));
    }

    lambdaExpression.body = state.visitBlock(lambdaExpression, expression.body);

    return lambdaExpression;
}

export function visitArrowExpression(state: AstTransformer, parent: cs.Node, expression: ts.ArrowFunction) {
    const lambdaExpression = {
        nodeType: cs.SyntaxKind.LambdaExpression,
        parent: parent,
        tsNode: expression,
        body: {} as cs.Expression,
        parameters: [],
        returnType: {} as cs.TypeNode
    } as cs.LambdaExpression;

    for (const p of expression.parameters) {
        lambdaExpression.parameters.push(makeParameter(state, lambdaExpression, p));
    }
    _padOmittedParameters(state, lambdaExpression, expression);

    const signature = state.context.types.getSignatureFromDeclaration(expression);
    if (!signature) {
        state.context.addTsNodeDiagnostics(
            expression,
            'Could not find signature from arrow function',
            ts.DiagnosticCategory.Error
        );
        lambdaExpression.returnType = csf.primitiveType(lambdaExpression, cs.PrimitiveType.Void);
    } else if (_hasVoidContextualReturn(state, expression)) {
        // `() => list.push(x)` passed as a `() => void` callback discards its value
        lambdaExpression.returnType = csf.primitiveType(lambdaExpression, cs.PrimitiveType.Void);
    } else {
        const returnType = state.context.types.getReturnTypeOfSignature(signature!);
        lambdaExpression.returnType = createLazyTypeRef(
            state.context,
            lambdaExpression,
            expression.type ?? expression,
            returnType,
            undefined,
            state.context.numericKinds.writtenTypeNodeOf(expression)
        );
    }

    if (ts.isBlock(expression.body)) {
        lambdaExpression.body = state.visitBlock(lambdaExpression, expression.body);
    } else if (
        ts.isIdentifier(expression.body) &&
        expression.body.text === 'undefined' &&
        _hasVoidContext(state, expression)
    ) {
        // `() => undefined` passed as a void callback does nothing
        lambdaExpression.returnType = csf.primitiveType(lambdaExpression, cs.PrimitiveType.Void);
        lambdaExpression.body = csf.block(lambdaExpression, []);
    } else {
        lambdaExpression.body = state.visitExpression(lambdaExpression, expression.body)!;
        if (!lambdaExpression.body) {
            lambdaExpression.body = csf.block(lambdaExpression, []);
        }
    }

    return lambdaExpression;
}

function _hasVoidContext(state: AstTransformer, expression: ts.ArrowFunction): boolean {
    const types = state.context.types;
    const contextualType = types.getContextualType(expression);
    if (!contextualType) {
        return false;
    }
    const signatures = types.getSignaturesOfType(types.getNonNullableType(contextualType), ts.SignatureKind.Call);
    return signatures.length === 1 && (types.getReturnTypeOfSignature(signatures[0]).flags & ts.TypeFlags.Void) !== 0;
}

function _hasVoidContextualReturn(state: AstTransformer, expression: ts.ArrowFunction): boolean {
    if (ts.isBlock(expression.body)) {
        return false;
    }
    const types = state.context.types;
    const contextualType = types.getContextualType(expression);
    if (!contextualType) {
        return false;
    }
    const signatures = types.getSignaturesOfType(types.getNonNullableType(contextualType), ts.SignatureKind.Call);
    if (signatures.length !== 1) {
        return false;
    }
    const contextualReturn = types.getReturnTypeOfSignature(signatures[0]);
    if ((contextualReturn.flags & ts.TypeFlags.Void) === 0) {
        return false;
    }
    const ownSignature = types.getSignatureFromDeclaration(expression);
    const ownReturn = ownSignature ? types.getReturnTypeOfSignature(ownSignature) : undefined;
    return !!ownReturn && (ownReturn.flags & (ts.TypeFlags.Void | ts.TypeFlags.Undefined)) === 0;
}

/**
 * TS accepts `() => x` where a function type of the program declares more parameters
 * (`(a: number, b: number) => void`); C# delegates and Kotlin function types need the full
 * arity, so the omitted trailing parameters are added as unused ones. Function types from
 * libraries (`Array.map`, test frameworks) keep the written arity, matching their runtime overloads.
 * The collections of the shared runtime are an exception, see {@link _padsCollectionCallback}.
 */
function _padOmittedParameters(state: AstTransformer, lambda: cs.LambdaExpression, expression: ts.Expression): void {
    const types = state.context.types;
    if (lambda.parameters.some(p => p.params)) {
        return;
    }
    const contextualType = types.getContextualType(expression);
    if (!contextualType) {
        return;
    }
    const signatures = types.getSignaturesOfType(types.getNonNullableType(contextualType), ts.SignatureKind.Call);
    if (signatures.length !== 1) {
        return;
    }
    const target = signatures[0];
    const declaration = types.getSignatureDeclaration(target) as ts.SignatureDeclaration | undefined;
    if (
        !declaration ||
        (declaration.getSourceFile().isDeclarationFile &&
            !_padsCollectionCallback(state, target, declaration, lambda.parameters.length)) ||
        declaration.parameters.some(p => p.dotDotDotToken)
    ) {
        return;
    }
    const targetParameters = types.getSignatureParameters(target);
    for (let i = lambda.parameters.length; i < targetParameters.length; i++) {
        const parameterType = types.getTypeOfSymbolAtLocation(targetParameters[i], expression);
        const parameter: cs.ParameterDeclaration = {
            nodeType: cs.SyntaxKind.ParameterDeclaration,
            name: `__unused${i}`,
            parent: lambda,
            type: createLazyTypeRef(state.context, null, expression, parameterType),
            tsNode: expression,
            params: false,
            isOptional: false
        };
        const item = lambda.parameters[i - 2]?.type;
        if (item && i === targetParameters.length - 1 && types.isArrayType(parameterType)) {
            // the library writes `T[]` for a list of `int32` too, the callback knows its elements; a list of `unknown`
            // is an `IList` without a type argument everywhere else in C#
            const list = csf.typeReference(parameter, 'System.Collections.Generic.IList');
            list.typeArguments = [item];
            parameter.type =
                state.context.targetTag === 'csharp'
                    ? list
                    : ({ nodeType: cs.SyntaxKind.ArrayTypeNode, elementType: item } as cs.ArrayTypeNode);
        }
        parameter.type!.parent = parameter;
        lambda.parameters.push(parameter);
    }
}

/**
 * Whether a callback of a list, typed array or set gets all parameters. The overload for a callback without index
 * and collection costs nothing in Kotlin, where it is inlined, and a second call per element in C#.
 */
function _padsCollectionCallback(
    state: AstTransformer,
    callback: ts.Signature,
    declaration: ts.SignatureDeclaration,
    parameterCount: number
): boolean {
    const owner = declaration.parent?.parent?.parent;
    return (
        !!owner &&
        ts.isInterfaceDeclaration(owner) &&
        /^(Set|\w*Array)$/.test(owner.name.text) &&
        (state.context.targetTag === 'csharp' ||
            parameterCount !== state.context.types.getSignatureParameters(callback).length - 2)
    );
}

export function visitFunctionDeclaration(state: AstTransformer, parent: cs.Node, expression: ts.FunctionDeclaration) {
    // top-level functions are emitted as static methods of the per-file <FileName>Globals wrapper
    if (cs.isClassDeclaration(parent)) {
        return visitTopLevelFunctionDeclaration(state, parent, expression);
    }

    const localFunction: cs.LocalFunctionDeclaration = {
        name: (expression.name as ts.Identifier)?.text,
        nodeType: cs.SyntaxKind.LocalFunction,
        parent: parent,
        tsNode: expression,
        body: {} as cs.Block,
        parameters: [],
        returnType: {} as cs.TypeNode
    };

    for (const p of expression.parameters) {
        localFunction.parameters.push(makeParameter(state, localFunction, p));
    }

    const signature = state.context.types.getSignatureFromDeclaration(expression);
    if (!signature) {
        state.context.addNodeDiagnostics(
            localFunction,
            'Could not get signature for function',
            ts.DiagnosticCategory.Error
        );
        localFunction.returnType = csf.primitiveType(localFunction, cs.PrimitiveType.Void);
    } else {
        const returnType = state.context.types.getReturnTypeOfSignature(signature);
        localFunction.returnType = createLazyTypeRef(
            state.context,
            localFunction,
            expression.type ?? expression,
            returnType
        );
    }

    if (expression.body) {
        localFunction.body = state.visitBlock(localFunction, expression.body);
    } else {
        localFunction.body = csf.block(localFunction, []);
    }

    return localFunction;
}

export function visitYieldExpression(state: AstTransformer, parent: cs.Node, expression: ts.YieldExpression) {
    const yieldExpression = {
        expression: {} as cs.Expression,
        member: 'Value',
        parent: parent,
        tsNode: expression,
        nodeType: cs.SyntaxKind.YieldExpression
    } as cs.YieldExpression;

    yieldExpression.expression = expression.expression
        ? state.visitExpression(yieldExpression, expression.expression)
        : null;

    if (expression.expression && !yieldExpression.expression) {
        return null;
    }

    return yieldExpression;
}

export function visitAwaitExpression(state: AstTransformer, parent: cs.Node, expression: ts.AwaitExpression) {
    const awaitExpression = {
        parent: parent,
        nodeType: cs.SyntaxKind.AwaitExpression,
        tsNode: expression,
        expression: {} as cs.Expression
    } as cs.AwaitExpression;

    awaitExpression.expression = state.visitExpression(awaitExpression, expression.expression)!;
    if (!awaitExpression.expression) {
        return null;
    }

    return awaitExpression;
}

export function visitTypeOfExpression(state: AstTransformer, parent: cs.Node, expression: ts.TypeOfExpression) {
    // AlphaTab.Core.TypeHelper.TypeOf(expr)
    const csExpr = {
        parent: parent,
        tsNode: expression,
        nodeType: cs.SyntaxKind.InvocationExpression,
        arguments: [],
        expression: {} as cs.Expression
    } as cs.InvocationExpression;

    csExpr.expression = makeMemberAccess(
        state,
        csExpr,
        state.context.makeTypeName(AlphaTabCore.typeHelper),
        state.context.toMethodNameCase('typeOf')
    );
    const e = state.visitExpression(csExpr, expression.expression);
    if (e) {
        csExpr.arguments.push(e);
    }

    return csExpr;
}

export function visitSuperLiteralExpression(_state: AstTransformer, parent: cs.Node, expression: ts.SuperExpression) {
    const csExpr = {
        parent: parent,
        tsNode: expression,
        nodeType: cs.SyntaxKind.BaseLiteralExpression
    } as cs.BaseLiteralExpression;

    return csExpr;
}

export function visitThisExpression(state: AstTransformer, parent: cs.Node, expression: ts.ThisExpression) {
    if (cs.isMemberAccessExpression(parent) && parent.tsSymbol && state.context.isStaticSymbol(parent.tsSymbol)) {
        const identifier = {
            parent: parent,
            tsNode: expression,
            tsSymbol: state.context.types.getSymbolAtLocation(expression),
            nodeType: cs.SyntaxKind.Identifier,
            text: parent.tsSymbol.name
        } as cs.Identifier;

        return identifier;
    }
    const csExpr = {
        parent: parent,
        tsNode: expression,
        nodeType: cs.SyntaxKind.ThisLiteral
    } as cs.ThisLiteral;

    return csExpr;
}

export function visitParenthesizedExpression(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.ParenthesizedExpression
) {
    const csExpr = {
        parent: parent,
        tsNode: expression,
        nodeType: cs.SyntaxKind.ParenthesizedExpression,
        expression: {} as cs.Expression
    } as cs.ParenthesizedExpression;

    csExpr.expression = state.visitExpression(csExpr, expression.expression)!;
    if (!csExpr.expression) {
        return null;
    }

    return csExpr;
}
