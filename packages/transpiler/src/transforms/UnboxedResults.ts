import type AstTransformer from '../AstTransformer';
import { optionalResultOf, type VariantSuffix } from '../ClassExpansion';
import * as cs from '../ir/Ir';
import { KotlinCollectionNames } from '../kotlin/KotlinCollectionNames';
import { primitiveTypeOfKind } from '../numeric/NumericKind';
import { runtimeClassOf, TsBuiltin } from '../typeRegistry';
import * as ts from '../typescript';

/**
 * `expression` without parentheses, if it calls a method of the shared runtime whose result is a number or `undefined`,
 * such as `map.get(key)`. Kotlin has such a result only as an object, but the method has variants without it.
 */
function getCallWithVariants(state: AstTransformer, expression: ts.Expression): ts.CallExpression | undefined {
    let call = expression;
    while (ts.isParenthesizedExpression(call)) {
        call = call.expression;
    }
    if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) {
        return undefined;
    }
    const { types } = state.context;
    const owner = types.getParentOfSymbol(types.getSymbolAtLocation(call.expression))?.name;
    const member = owner && state.context.getRuntimeMember(owner, call.expression.name.text);
    if (!member || !optionalResultOf(member)) {
        return undefined;
    }
    // a list of `number | null` holds objects anyway, its class has no variants; typed arrays have no type argument
    const receiver = types.getNonNullableType(types.getTypeAtLocation(call.expression.expression));
    const element = types.getTypeArguments(receiver as ts.TypeReference).slice(-1)[0];
    return isNumber(element ?? types.getNonNullableType(types.getTypeAtLocation(call))) ? call : undefined;
}

/** `call!` and `call ?? default` of a call with variants, as the variant and the default to pass to it. */
export function getUnboxedResult(
    state: AstTransformer,
    expression: ts.Node
): { call: ts.CallExpression; suffix: VariantSuffix; defaultValue?: ts.Expression } | undefined {
    let suffix: VariantSuffix;
    let left: ts.Expression;
    let defaultValue: ts.Expression | undefined;
    if (ts.isNonNullExpression(expression)) {
        suffix = 'OrThrow';
        left = expression.expression;
    } else if (
        ts.isBinaryExpression(expression) &&
        expression.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
    ) {
        suffix = 'OrDefault';
        left = expression.left;
        defaultValue = expression.right;
    } else {
        return undefined;
    }
    const call = getCallWithVariants(state, left);
    const canUseVariant = call && !ts.isOptionalChain(call) && (!defaultValue || isPlainNumber(state, defaultValue));
    return canUseVariant ? { call, suffix, defaultValue } : undefined;
}

/** The variant in place of `expression`, if there is one. */
export function visitUnboxedResult(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.Expression
): cs.Expression | undefined {
    const unboxed = getUnboxedResult(state, expression);
    if (!unboxed) {
        return undefined;
    }
    const { call, suffix, defaultValue } = unboxed;
    const visited = state.visit(parent, call) as cs.InvocationExpression;
    const access = visited.expression as cs.MemberAccessExpression;
    access.member = `${(call.expression as ts.PropertyAccessExpression).name.text}${suffix}`;
    access.runtimeClass = getNumberClass(state, call, state.context.types.getParentOfSymbol(access.tsSymbol)!.name);
    access.tsSymbol = undefined;
    // the type of the whole expression, which is not nullable
    visited.tsNode = expression;
    if (defaultValue) {
        visited.arguments.push(state.visitExpression(visited, defaultValue)!);
    }
    return visited;
}

/** The end of the names of the classes for `owner` with these numbers: `DoubleList`, `DoubleMap`. */
function getNumberClass(state: AstTransformer, call: ts.CallExpression, owner: string): string {
    const name = runtimeClassOf(owner);
    if (name !== 'List' && name !== TsBuiltin.Map) {
        return name;
    }
    const kind = primitiveTypeOfKind(state.context.numericKinds.familyKindOf(call)) ?? cs.PrimitiveType.Double;
    return `${KotlinCollectionNames.containerTypeNames.get(kind)}${name}`;
}

export function warnBoxedResult(state: AstTransformer, expression: ts.CallExpression): void {
    if (
        state.context.layout.isTest(expression.getSourceFile().fileName) ||
        !getCallWithVariants(state, expression) ||
        // the result of another method of the runtime, which has variants itself
        (expression.expression as ts.PropertyAccessExpression).expression.kind === ts.SyntaxKind.ThisKeyword
    ) {
        return;
    }
    let parent = expression.parent;
    while (ts.isParenthesizedExpression(parent)) {
        parent = parent.parent;
    }
    if (!ts.isExpressionStatement(parent) && !getUnboxedResult(state, parent)) {
        const method = (expression.expression as ts.PropertyAccessExpression).name.text;
        state.context.addWarning(
            expression,
            'boxed-number',
            `\`${method}\` creates an object for its number in Kotlin. Write \`${method}(…)!\` if there always is one, or \`${method}(…) ?? d\` with a literal, a constant, a parameter or a local variable as \`d\`. A call with \`?.\` always creates the object`
        );
    }
}

function isNumber(type: ts.Type): boolean {
    return (type.flags & ts.TypeFlags.NumberLike) !== 0 && (type.flags & ts.TypeFlags.EnumLike) === 0;
}

/** A literal, a constant, a parameter or a local variable: it can be read before the call. */
function isPlainNumber(state: AstTransformer, expression: ts.Expression): boolean {
    if (ts.isPrefixUnaryExpression(expression)) {
        const isSign = [ts.SyntaxKind.MinusToken, ts.SyntaxKind.PlusToken].includes(expression.operator);
        return isSign && isPlainNumber(state, expression.operand);
    }
    if (ts.isNumericLiteral(expression)) {
        return true;
    }
    const { types } = state.context;
    if (ts.isPropertyAccessExpression(expression)) {
        const declaration = types.getValueDeclaration(types.getSymbolAtLocation(expression));
        const modifiers = declaration && ts.isPropertyDeclaration(declaration) ? declaration.getModifiers() : undefined;
        const isConstant = [ts.SyntaxKind.StaticKeyword, ts.SyntaxKind.ReadonlyKeyword].every(kind =>
            modifiers?.some(m => m.kind === kind)
        );
        return isConstant && isNumber(types.getTypeAtLocation(expression));
    }
    return ts.isIdentifier(expression) && isNumber(types.getTypeAtLocation(expression));
}
