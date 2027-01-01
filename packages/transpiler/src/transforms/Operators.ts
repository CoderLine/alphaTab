import type AstTransformer from '../AstTransformer';
import * as cs from '../ir/Ir';
import * as csf from '../ir/IrFactory';
import { NumericConversion } from '../numeric/NumericConversion';
import { NumericKind } from '../numeric/NumericKind';
import { NumericKindAnalysis } from '../numeric/NumericKindAnalysis';
import { createLazyTypeRef, tryCreateEnumAccess } from '../TransformerHelpers';
import { AlphaTabCore } from '../typeRegistry';
import * as ts from '../typescript';
import {
    _bitwiseAssignmentOperators,
    makeMemberAccess,
    mapOperator,
    toInvariantString,
    wrapIntoCastToTargetType
} from './ExprHelpers';

function _visitInBinaryOp(state: AstTransformer, parent: cs.Node, expression: ts.BinaryExpression) {
    // AlphaTab.Core.TypeHelper.In('Text', expr)
    const csExpr = csf.invocation(parent, {} as cs.Expression, [], expression);

    csExpr.expression = makeMemberAccess(
        state,
        csExpr,
        state.context.makeTypeName(AlphaTabCore.typeHelper),
        state.context.toMethodNameCase('in')
    );

    let e = state.visitExpression(csExpr, expression.left)!;
    if (e) {
        csExpr.arguments.push(e);
    }
    e = state.visitExpression(csExpr, expression.right)!;
    if (e) {
        csExpr.arguments.push(e);
    }

    return csExpr;
}

function _visitInstanceofBinaryOp(state: AstTransformer, parent: cs.Node, expression: ts.BinaryExpression) {
    const csExpr = {
        parent: parent,
        tsNode: expression,
        nodeType: cs.SyntaxKind.IsExpression,
        expression: null!,
        type: null!
    } as cs.IsExpression;

    csExpr.expression = state.visitExpression(csExpr, expression.left)!;
    csExpr.type = createLazyTypeRef(
        state.context,
        csExpr,
        expression.right,
        state.context.types.getTypeAtLocation(expression.right),
        state.context.types.getSymbolAtLocation(expression.right)
    );

    return csExpr;
}

function _visitExponentiationBinaryOp(state: AstTransformer, parent: cs.Node, expression: ts.BinaryExpression) {
    state.context.addTsNodeDiagnostics(
        expression,
        'Exponentiation expresssions are not yet supported',
        ts.DiagnosticCategory.Error
    );
    return csf.todoExpression(parent, expression);
}

function _visitExponentiationAssignmentBinaryOp(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.BinaryExpression
) {
    state.context.addTsNodeDiagnostics(
        expression,
        'Exponentiation assignment (**=) is not supported. See SYNTAX.md for the workaround.',
        ts.DiagnosticCategory.Error
    );
    return csf.todoExpression(parent, expression);
}

function _visitBitwiseAssignmentBinaryOp(state: AstTransformer, parent: cs.Node, expression: ts.BinaryExpression) {
    if (
        expression.operatorToken.kind === ts.SyntaxKind.BarBarEqualsToken ||
        expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandEqualsToken
    ) {
        const lhsType = state.context.types.getTypeAtLocation(expression.left);
        const isBool =
            (lhsType.flags & ts.TypeFlags.Boolean) !== 0 || (lhsType.flags & ts.TypeFlags.BooleanLiteral) !== 0;
        if (!isBool) {
            state.context.addTsNodeDiagnostics(
                expression,
                'Logical compound assignment (||=, &&=) is not supported. See SYNTAX.md for the workaround.',
                ts.DiagnosticCategory.Error
            );
            return csf.todoExpression(parent, expression);
        }
        // bool ||= / bool &&= : emit f = f || rhs / f = f && rhs
        const op = expression.operatorToken.kind === ts.SyntaxKind.BarBarEqualsToken ? '||' : '&&';
        const assignment = csf.binaryExpression(parent, {} as cs.Expression, '=', {} as cs.Expression, expression);
        assignment.left = state.visitExpression(assignment, expression.left)!;
        const logicalOp = csf.binaryExpression(
            assignment,
            state.visitExpression(assignment, expression.left)!,
            op,
            state.visitExpression(assignment, expression.right)!,
            expression
        );
        assignment.right = logicalOp;
        return assignment;
    }

    const assignment = csf.binaryExpression(parent, {} as cs.Expression, '=', {} as cs.Expression, expression);
    assignment.left = state.visitExpression(assignment, expression.left)!;
    if (!assignment.left) {
        return null;
    }

    const bitOp = csf.binaryExpression(
        assignment,
        csf.parenthesized(null!, {} as cs.Expression, expression),
        _bitwiseAssignmentOperators.get(expression.operatorToken.kind)!,
        csf.parenthesized(null!, {} as cs.Expression, expression),
        expression
    );

    assignment.right = bitOp;
    bitOp.right.parent = bitOp;

    if (NumericConversion.compoundBitAssignmentConverts(state, expression)) {
        const toInt = csf.castExpression(
            bitOp,
            csf.primitiveType(null!, cs.PrimitiveType.Int, expression),
            {} as cs.Expression,
            expression
        );
        (bitOp.left as cs.ParenthesizedExpression).expression = toInt;
        toInt.expression = state.visitExpression(assignment, expression.left)!;
        if (!toInt.expression) {
            return null;
        }
        toInt.expression = NumericConversion.compoundBitTarget(state, toInt, toInt.expression, expression);

        const right = bitOp.right as cs.ParenthesizedExpression;
        right.expression = state.visitExpression(right, expression.right)!;

        if (!right.expression) {
            return null;
        }
        const value = NumericConversion.compoundBitValue(state, right.expression, expression);
        if (value !== right.expression) {
            right.expression = value;
            right.expression.parent = right;
        }
    } else {
        (bitOp.left as cs.ParenthesizedExpression).expression = state.visitExpression(assignment, expression.left)!;

        if (!(bitOp.right as cs.ParenthesizedExpression).expression) {
            return null;
        }

        (bitOp.right as cs.ParenthesizedExpression).expression = state.visitExpression(bitOp.right, expression.right)!;

        if (!(bitOp.right as cs.ParenthesizedExpression).expression) {
            return null;
        }
    }

    assignment.right = NumericConversion.toSlotNumber(state, assignment.right);
    return assignment;
}

/**
 * C#: `list[i] = value` grows the list if `i` is behind its end, which the index of `IList<T>` does not:
 * `list.SetAt(i, value)`. An assignment whose value is used keeps the index, and so do lists of `uint8` and the like.
 */
function _toListStore(
    state: AstTransformer,
    parent: cs.Node,
    assignment: cs.Expression | null,
    expression: ts.BinaryExpression
): cs.Expression | null {
    const { context } = state;
    if (
        context.targetTag !== 'csharp' ||
        !assignment ||
        !cs.isBinaryExpression(assignment) ||
        expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !ts.isExpressionStatement(expression.parent) ||
        !ts.isElementAccessExpression(expression.left) ||
        !cs.isElementAccessExpression(assignment.left)
    ) {
        return assignment;
    }
    const list = context.types.getNonNullableType(context.types.getTypeAtLocation(expression.left.expression));
    const element = context.types.getTypeAtLocation(expression.left);
    const kind = context.numericKinds.familyKindOf(expression.left);
    if (
        !context.types.isArrayType(list) ||
        element.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown) ||
        // C# cannot infer the type argument from an `int` for a list of a smaller type
        (kind !== NumericKind.None && kind !== NumericKind.Int32)
    ) {
        return assignment;
    }
    const { expression: receiver, argumentExpression: index } = assignment.left;
    const call = csf.invocation(parent, null!, [index, assignment.right], expression);
    call.expression = csf.memberAccess(call, receiver, 'SetAt', expression);
    return call;
}

function _visitDefaultBinaryOp(state: AstTransformer, parent: cs.Node, expression: ts.BinaryExpression) {
    const typedArrayStore = visitTypedArrayStore(state, parent, expression);
    if (typedArrayStore) {
        return typedArrayStore;
    }
    const familyCompound = _visitFamilyCompoundAssignment(state, parent, expression);
    if (familyCompound) {
        return familyCompound;
    }

    const binaryExpression = csf.binaryExpression(
        parent,
        {} as cs.Expression,
        mapOperator(expression.operatorToken.kind),
        {} as cs.Expression,
        expression
    );

    binaryExpression.left = state.visitExpression(binaryExpression, expression.left)!;
    if (!binaryExpression.left) {
        return null;
    }

    binaryExpression.right = state.visitExpression(binaryExpression, expression.right)!;
    if (!binaryExpression.right) {
        return null;
    }

    const leftType = state.context.types.getTypeAtLocation(expression.left);
    const rightType = state.context.types.getTypeAtLocation(expression.right);

    const isLeftEnum = state.context.numericKinds.isEnumValue(expression.left);
    const isRightEnum = state.context.numericKinds.isEnumValue(expression.right);

    if (isLeftEnum && isRightEnum) {
        return binaryExpression;
    }

    if (NumericConversion.isFamilyBinary(state, expression)) {
        return NumericConversion.convertFamilyBinary(state, binaryExpression, expression);
    }

    switch (expression.operatorToken.kind) {
        case ts.SyntaxKind.PlusToken:
        case ts.SyntaxKind.PlusEqualsToken:
            _coerceStringOrNumericPlus(
                state,
                binaryExpression,
                expression,
                leftType,
                rightType,
                isLeftEnum,
                isRightEnum
            );
            return binaryExpression;
        case ts.SyntaxKind.AmpersandToken:
        case ts.SyntaxKind.GreaterThanGreaterThanToken:
        case ts.SyntaxKind.LessThanLessThanToken:
        case ts.SyntaxKind.BarToken:
        case ts.SyntaxKind.CaretToken:
            return NumericConversion.convertBitOperation(state, binaryExpression, expression);
        case ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken:
            return NumericConversion.convertUnsignedShift(state, parent, binaryExpression, expression);
        case ts.SyntaxKind.SlashToken:
        case ts.SyntaxKind.AsteriskToken:
        case ts.SyntaxKind.MinusToken:
            NumericConversion.convertArithmeticOperands(state, binaryExpression, expression, isLeftEnum, isRightEnum);
            return binaryExpression;
    }

    return binaryExpression;
}

function _coerceStringOrNumericPlus(
    state: AstTransformer,
    bin: cs.BinaryExpression,
    expression: ts.BinaryExpression,
    leftType: ts.Type,
    rightType: ts.Type,
    isLeftEnum: boolean,
    isRightEnum: boolean
): void {
    if (leftType.flags & ts.TypeFlags.Number && rightType.flags & (ts.TypeFlags.String | ts.TypeFlags.StringLiteral)) {
        bin.left = toInvariantString(state, NumericConversion.familyToStringOperand(state, bin.left, expression.left));
        return;
    }
    if (rightType.flags & ts.TypeFlags.Number && leftType.flags & (ts.TypeFlags.String | ts.TypeFlags.StringLiteral)) {
        bin.right = toInvariantString(
            state,
            NumericConversion.familyToStringOperand(state, bin.right, expression.right)
        );
        return;
    }
    NumericConversion.convertArithmeticOperands(state, bin, expression, isLeftEnum, isRightEnum);
}

export function visitPrefixUnaryExpression(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.PrefixUnaryExpression
) {
    // smartcast to enum
    if (ts.isNumericLiteral(expression.operand)) {
        const type = state.context.types.getContextualType(expression);
        if (type && state.context.isEnum(type)) {
            const enumAccess = tryCreateEnumAccess(state.context, parent, type, expression);
            if (enumAccess) {
                return enumAccess;
            }
        }
    }

    const csExpr = csf.prefixUnary(parent, mapOperator(expression.operator), {} as cs.Expression, expression);

    csExpr.operand = state.visitExpression(csExpr, expression.operand)!;
    if (!csExpr.operand) {
        return null;
    }
    if (csExpr.operator === '-' && cs.isNumericLiteral(csExpr.operand) && csExpr.operand.value === '0') {
        // the whole number 0 has no sign
        csExpr.operand.value = '0.0';
    }

    let result: cs.Expression = csExpr;
    if (state.context.numericKinds.isFamily(expression.operand)) {
        result = NumericConversion.convertFamilyUnary(state, csExpr, expression);
    } else if (csExpr.operator === '~') {
        result = NumericConversion.convertBitNot(state, csExpr, expression);
    }

    // ensure number literals assigned to any/unknown
    // are casted explicitly to double (to avoid ending up with ints later expected as doubles)
    if (state.context.smartCast.isUnknown(expression)) {
        return wrapIntoCastToTargetType(state, result);
    }

    return result;
}

export function visitPostfixUnaryExpression(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.PostfixUnaryExpression
) {
    const csExpr = csf.postfixUnary(parent, mapOperator(expression.operator), {} as cs.Expression, expression);

    csExpr.operand = state.visitExpression(csExpr, expression.operand)!;
    if (!csExpr.operand) {
        return null;
    }

    return csExpr;
}

export function visitBinaryExpression(state: AstTransformer, parent: cs.Node, expression: ts.BinaryExpression) {
    switch (expression.operatorToken.kind) {
        case ts.SyntaxKind.InKeyword:
            return _visitInBinaryOp(state, parent, expression);
        case ts.SyntaxKind.InstanceOfKeyword:
            return _visitInstanceofBinaryOp(state, parent, expression);
        case ts.SyntaxKind.AsteriskAsteriskToken:
            return _visitExponentiationBinaryOp(state, parent, expression);
        case ts.SyntaxKind.AsteriskAsteriskEqualsToken:
            return _visitExponentiationAssignmentBinaryOp(state, parent, expression);
    }

    if (_bitwiseAssignmentOperators.has(expression.operatorToken.kind)) {
        return _visitBitwiseAssignmentBinaryOp(state, parent, expression);
    }

    return _toListStore(state, parent, _visitDefaultBinaryOp(state, parent, expression), expression);
}

export function visitConditionalExpression(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.ConditionalExpression
) {
    const conditionalExpression = {
        parent: parent,
        nodeType: cs.SyntaxKind.ConditionalExpression,
        tsNode: expression,
        condition: {} as cs.Expression,
        whenTrue: {} as cs.Expression,
        whenFalse: {} as cs.Expression
    } as cs.ConditionalExpression;

    conditionalExpression.condition = state.visitExpression(conditionalExpression, expression.condition)!;
    if (!conditionalExpression.condition) {
        return null;
    }

    conditionalExpression.whenTrue = state.visitExpression(conditionalExpression, expression.whenTrue)!;
    if (!conditionalExpression.whenTrue) {
        return null;
    }

    conditionalExpression.whenFalse = state.visitExpression(conditionalExpression, expression.whenFalse)!;
    if (!conditionalExpression.whenFalse) {
        return null;
    }

    return conditionalExpression;
}

export function visitTypeAssertionExpression(state: AstTransformer, parent: cs.Node, expression: ts.TypeAssertion) {
    const csExpr = {
        parent: parent,
        tsNode: expression,
        nodeType: cs.SyntaxKind.IsExpression,
        type: createLazyTypeRef(state.context, null, expression.type),
        expression: {} as cs.Expression
    } as cs.IsExpression;

    csExpr.expression = state.visitExpression(csExpr, expression.expression)!;
    if (!csExpr.expression) {
        return csExpr.expression;
    }

    return csExpr;
}

export function visitAsExpression(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.AsExpression
): cs.Expression | null {
    if (_isCastOfUndefined(state, expression)) {
        const type = createLazyTypeRef(state.context, null, expression.type);
        const defaultValue: cs.DefaultExpression = {
            nodeType: cs.SyntaxKind.DefaultExpression,
            parent,
            tsNode: expression,
            type
        };
        type.parent = defaultValue;
        return defaultValue;
    }
    const familyTarget = NumericConversion.familyCastTarget(state, expression);
    if (familyTarget !== NumericKind.None) {
        const operand = state.visitExpression(parent, expression.expression);
        return operand ? NumericConversion.convertFamilyCast(state, operand, expression, familyTarget) : null;
    }
    if (
        state.context.types.getTypeFromTypeNode(expression.type) === state.context.types.getNumberType() &&
        state.context.numericKinds.isFamily(expression.expression)
    ) {
        const operand = state.visitExpression(parent, expression.expression);
        return operand ? csf.castToPrimitive(parent, cs.PrimitiveType.Double, operand, expression) : null;
    }
    const castedSymbol = state.context.types.getSymbolAtLocation(expression.expression);
    const castedDeclaration = state.context.types.getValueDeclaration(castedSymbol);
    if (castedDeclaration) {
        const targetType = state.context.types.getTypeFromTypeNode(expression.type);
        const sourceType = state.context.types.getTypeAtLocation(castedDeclaration);
        if (targetType === state.context.types.getNumberType() && sourceType === state.context.types.getUnknownType()) {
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
                state.context.toMethodNameCase('unknownToNumber')
            );
            const e = state.visitExpression(csExpr, expression.expression);
            if (e) {
                csExpr.arguments.push(e);
            }
            return csExpr;
        }
    }

    const castExpression = {
        type: createLazyTypeRef(state.context, null, expression.type),
        expression: {} as cs.Expression,
        parent: parent,
        tsNode: expression,
        nodeType: cs.SyntaxKind.CastExpression
    } as cs.CastExpression;

    castExpression.type.parent = castExpression;
    castExpression.expression = state.visitExpression(castExpression, expression.expression)!;
    if (!castExpression.expression) {
        return null;
    }

    return castExpression;
}

/** `undefined as T` and `undefined as unknown as T` with a `T` that has no `null`: the default value of `T`. */
function _isCastOfUndefined(state: AstTransformer, expression: ts.AsExpression): boolean {
    const inner = expression.expression;
    const value =
        ts.isAsExpression(inner) && inner.type.kind === ts.SyntaxKind.UnknownKeyword ? inner.expression : inner;
    if (!ts.isIdentifier(value) || value.text !== 'undefined') {
        return false;
    }
    const types = state.context.types;
    const type = types.getTypeFromTypeNode(expression.type);
    return (type.flags & ts.TypeFlags.TypeParameter) !== 0 || types.getNonNullableType(type) === type;
}

/**
 * Whether the expression reads an element of a value-type array through a runtime helper
 * which returns the plain element type (`IList<T>.Pop()`), not a nullable one. `Shift()` of a
 * `double` list returns `double?` and keeps its `.Value`.
 */
function _isArrayElementRemoval(state: AstTransformer, expression: ts.Expression): boolean {
    if (!ts.isCallExpression(expression) || !ts.isPropertyAccessExpression(expression.expression)) {
        return false;
    }
    if (expression.expression.name.text !== 'pop') {
        return false;
    }
    const receiverType = state.context.types.getTypeAtLocation(expression.expression.expression);
    return state.context.types.isArrayType(receiverType);
}

export function visitNonNullExpression(state: AstTransformer, parent: cs.Node, expression: ts.NonNullExpression) {
    if (state.context.isValueTypeExpression(expression) && _isArrayElementRemoval(state, expression.expression)) {
        return state.visitExpression(parent, expression.expression);
    }
    if (state.context.isValueTypeExpression(expression)) {
        const valueAccessExpression = {
            expression: {} as cs.Expression,
            member: 'Value',
            parent: parent,
            tsNode: expression,
            nodeType: cs.SyntaxKind.MemberAccessExpression
        } as cs.MemberAccessExpression;

        valueAccessExpression.expression = state.visitExpression(valueAccessExpression, expression.expression)!;
        if (!valueAccessExpression.expression) {
            return null;
        }

        return valueAccessExpression;
    }
    const nonNullExpression = {
        expression: {} as cs.Expression,
        parent: parent,
        tsNode: expression,
        nodeType: cs.SyntaxKind.NonNullExpression
    } as cs.NonNullExpression;

    nonNullExpression.expression = state.visitExpression(nonNullExpression, expression.expression)!;
    if (!nonNullExpression.expression) {
        return null;
    }

    return nonNullExpression;
}

/**
 * `arr[k] = v` and `arr[k] op= v` on a typed array with a family-integer index (§9.7), where the
 * value of the assignment is not used: `arr.SetAt(k, v)` with the store converting `v` as JS's
 * typed arrays do. A compound assignment reads the element with `GetAt` and evaluates receiver and
 * index twice, so it is used only when both are free of side effects; otherwise (and for the
 * bit-operation compounds) the assignment keeps the indexer.
 */
export function visitTypedArrayStore(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.BinaryExpression
): cs.Expression | null {
    const target = NumericKindAnalysis.skipParentheses(expression.left);
    if (!ts.isElementAccessExpression(target) || !ts.isExpressionStatement(expression.parent)) {
        return null;
    }
    const kinds = state.context.numericKinds;
    const elementKind = kinds.typedArrayElementKind(target.expression);
    if (elementKind === NumericKind.None || !kinds.isIntIndex(target.argumentExpression)) {
        return null;
    }
    const op = expression.operatorToken.kind;
    const arithmetic = _compoundArithmeticOperators.get(op);
    if (
        op !== ts.SyntaxKind.EqualsToken &&
        (arithmetic === undefined ||
            !_isSideEffectFree(target.expression) ||
            !_isSideEffectFree(target.argumentExpression))
    ) {
        return null;
    }

    const call = csf.invocation(parent, {} as cs.Expression, [], expression);
    call.expression = csf.memberAccess(call, {} as cs.Expression, state.context.toMethodNameCase('setAt'), expression);
    const receiver = state.visitExpression(call.expression, target.expression);
    if (!receiver) {
        return null;
    }
    (call.expression as cs.MemberAccessExpression).expression = receiver;
    const index = state.visitExpression(call, target.argumentExpression);
    if (!index) {
        return null;
    }
    call.arguments.push(index);

    let value: cs.Expression | null;
    let valueKind: NumericKind;
    let tsValue: ts.Expression | null = expression.right;
    if (arithmetic === undefined) {
        value = state.visitExpression(call, expression.right);
        valueKind = kinds.operandKind(expression.right);
    } else {
        const read = visitTypedArrayRead(state, call, target);
        const right = state.visitExpression(call, expression.right);
        if (!read || !right) {
            return null;
        }
        const bin = csf.binaryExpression(call, read, arithmetic, right, expression);
        read.parent = bin;
        right.parent = bin;
        valueKind = _compoundKind(state, elementKind, expression, arithmetic);
        bin.left = _compoundOperand(state, read, elementKind, valueKind, arithmetic === '/' || arithmetic === '%');
        bin.right = _compoundValue(state, right, expression.right, valueKind);
        value = bin;
        tsValue = null;
    }
    if (!value) {
        return null;
    }
    value.parent = call;
    call.arguments.push(NumericConversion.toTypedArrayStore(value, valueKind, tsValue, elementKind));
    return call;
}

/** `arr.GetAt(k)` for the typed-array element access `expression` with a family-integer index. */
export function visitTypedArrayRead(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.ElementAccessExpression
): cs.Expression | null {
    const call = csf.invocation(parent, {} as cs.Expression, [], expression);
    call.expression = csf.memberAccess(call, {} as cs.Expression, state.context.toMethodNameCase('getAt'), expression);
    const receiver = state.visitExpression(call.expression, expression.expression);
    if (!receiver) {
        return null;
    }
    (call.expression as cs.MemberAccessExpression).expression = receiver;
    const index = state.visitExpression(call, expression.argumentExpression);
    if (!index) {
        return null;
    }
    call.arguments.push(index);
    return call;
}

const _compoundArithmeticOperators = new Map<ts.SyntaxKind, string>([
    [ts.SyntaxKind.PlusEqualsToken, '+'],
    [ts.SyntaxKind.MinusEqualsToken, '-'],
    [ts.SyntaxKind.AsteriskEqualsToken, '*'],
    [ts.SyntaxKind.SlashEqualsToken, '/'],
    [ts.SyntaxKind.PercentEqualsToken, '%']
]);

/** The kind `target op value` computes in, for a target of `targetKind` (C#'s promotion, §9.4). */
function _compoundKind(
    state: AstTransformer,
    targetKind: NumericKind,
    expression: ts.BinaryExpression,
    op: string
): NumericKind {
    const kinds = state.context.numericKinds;
    const valueKind = kinds.operandKind(expression.right);
    if (op === '/') {
        return NumericKind.Double;
    }
    if (
        targetKind === NumericKind.Double ||
        targetKind === NumericKind.Float32 ||
        valueKind === NumericKind.Double ||
        valueKind === NumericKind.Float32
    ) {
        return NumericKind.Double;
    }
    if (op === '%' && !NumericKindAnalysis.isIntegerLiteral(expression.right)) {
        return NumericKind.Double;
    }
    if (targetKind === NumericKind.Uint32 || valueKind === NumericKind.Uint32) {
        const other = targetKind === NumericKind.Uint32 ? valueKind : targetKind;
        return other === NumericKind.Uint32 ||
            other === NumericKind.Uint8 ||
            other === NumericKind.Uint16 ||
            (other === NumericKind.Int32 && NumericKindAnalysis.isNonNegativeIntegerLiteral(expression.right))
            ? NumericKind.Uint32
            : NumericKind.Int64;
    }
    return NumericKind.Int32;
}

function _compoundOperand(
    _state: AstTransformer,
    operand: cs.Expression,
    kind: NumericKind,
    computeKind: NumericKind,
    explicitDouble: boolean
): cs.Expression {
    if (
        computeKind === NumericKind.Double &&
        (kind === NumericKind.Float32 || (explicitDouble && kind !== NumericKind.Double))
    ) {
        return NumericConversion.familyCast(operand, NumericKind.Double, false);
    }
    return NumericConversion.widen(operand, kind, computeKind);
}

function _compoundValue(
    state: AstTransformer,
    value: cs.Expression,
    tsValue: ts.Expression,
    computeKind: NumericKind
): cs.Expression {
    if (
        NumericKindAnalysis.isIntegerLiteral(tsValue) ||
        (computeKind === NumericKind.Uint32 && NumericKindAnalysis.isNonNegativeIntegerLiteral(tsValue))
    ) {
        NumericConversion.markLiteral(value, computeKind);
        return value;
    }
    const kind = state.context.numericKinds.operandKind(tsValue);
    if (computeKind === NumericKind.Double && kind === NumericKind.Float32) {
        return NumericConversion.familyCast(value, NumericKind.Double, false);
    }
    return NumericConversion.widen(value, kind, computeKind);
}

/**
 * `x op= v` on a family-typed target (§9.4): the value gets the conversions of `x op v`. A narrow
 * or `float32` target, a `/=` and a `%=` by a non-literal are lowered to `x = x op v` with C#'s
 * conversion back to the target: an explicit (checked) cast for a narrow target, none otherwise,
 * so a `double` result stored into an integer is rejected by the C#/Kotlin compilers as in C#
 * code. The lowering evaluates `x` twice and is used only for side-effect-free targets.
 */
function _visitFamilyCompoundAssignment(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.BinaryExpression
): cs.Expression | null {
    const op = _compoundArithmeticOperators.get(expression.operatorToken.kind);
    if (op === undefined) {
        return null;
    }
    const kinds = state.context.numericKinds;
    const targetKind = kinds.familyKindOf(expression.left);
    if (targetKind === NumericKind.None) {
        return null;
    }
    if (op === '+' && kinds.operandKind(expression.right) === NumericKind.None) {
        return null;
    }
    const computeKind = _compoundKind(state, targetKind, expression, op);
    const lower =
        isNarrowTarget(targetKind) ||
        targetKind === NumericKind.Float32 ||
        op === '/' ||
        (op === '%' && computeKind === NumericKind.Double);
    if (lower && !_isSideEffectFree(expression.left)) {
        return null;
    }

    if (!lower) {
        const assignment = csf.binaryExpression(
            parent,
            {} as cs.Expression,
            mapOperator(expression.operatorToken.kind),
            {} as cs.Expression,
            expression
        );
        assignment.left = state.visitExpression(assignment, expression.left)!;
        const right = state.visitExpression(assignment, expression.right);
        if (!assignment.left || !right) {
            return null;
        }
        assignment.right = _compoundValue(
            state,
            right,
            expression.right,
            computeKind === NumericKind.Int64 ? targetKind : computeKind
        );
        return assignment;
    }

    const assignment = csf.binaryExpression(parent, {} as cs.Expression, '=', {} as cs.Expression, expression);
    assignment.left = state.visitExpression(assignment, expression.left)!;
    const read = state.visitExpression(assignment, expression.left);
    const right = state.visitExpression(assignment, expression.right);
    if (!assignment.left || !read || !right) {
        return null;
    }
    const bin = csf.binaryExpression(assignment, read, op, right, expression);
    read.parent = bin;
    right.parent = bin;
    bin.left = _compoundOperand(state, read, targetKind, computeKind, op === '/' || op === '%');
    bin.right = _compoundValue(state, right, expression.right, computeKind);
    assignment.right = isNarrowTarget(targetKind)
        ? NumericConversion.explicitIntegerCast(bin, computeKind, targetKind, false)
        : bin;
    assignment.right.parent = assignment;
    return assignment;
}

function isNarrowTarget(kind: NumericKind): boolean {
    return (
        kind === NumericKind.Int8 ||
        kind === NumericKind.Uint8 ||
        kind === NumericKind.Int16 ||
        kind === NumericKind.Uint16
    );
}

/** A local, parameter, `this`, literal, property chain of those, or arithmetic on them. */
function _isSideEffectFree(expression: ts.Expression): boolean {
    const inner = NumericKindAnalysis.skipParentheses(expression);
    if (ts.isIdentifier(inner) || ts.isNumericLiteral(inner) || inner.kind === ts.SyntaxKind.ThisKeyword) {
        return true;
    }
    if (ts.isPropertyAccessExpression(inner)) {
        return _isSideEffectFree(inner.expression);
    }
    if (ts.isPrefixUnaryExpression(inner)) {
        return inner.operator === ts.SyntaxKind.MinusToken && _isSideEffectFree(inner.operand);
    }
    if (ts.isBinaryExpression(inner)) {
        const op = inner.operatorToken.kind;
        return (
            (NumericKindAnalysis.isArithmeticOperator(op) || NumericKindAnalysis.isBitOperator(op)) &&
            _isSideEffectFree(inner.left) &&
            _isSideEffectFree(inner.right)
        );
    }
    return false;
}
