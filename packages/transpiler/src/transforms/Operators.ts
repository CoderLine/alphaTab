import ts from 'typescript';
import type AstTransformer from '../AstTransformer';
import * as cs from '../ir/Ir';
import * as csf from '../ir/IrFactory';
import { createLazyTypeRef, tryCreateEnumAccess } from '../TransformerHelpers';
import { AlphaTabCore } from '../typeRegistry';
import {
    _bitwiseAssignmentOperators,
    makeDouble,
    makeInt,
    makeInt32,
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
        state.context.typeChecker.getTypeAtLocation(expression.right),
        state.context.typeChecker.getSymbolAtLocation(expression.right)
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
        const lhsType = state.context.typeChecker.getTypeAtLocation(expression.left);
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

    const leftType = state.context.typeChecker.getTypeAtLocation(expression.left);
    const rightType = state.context.typeChecker.getTypeAtLocation(expression.right);

    const isLeftEnum = leftType.flags & ts.TypeFlags.Enum || leftType.flags & ts.TypeFlags.EnumLiteral;
    const isRightEnum = rightType.flags & ts.TypeFlags.Enum || rightType.flags & ts.TypeFlags.EnumLiteral;

    if (!isLeftEnum || !isRightEnum) {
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
        if (bitOp.operator === '>>>' || !isLeftEnum) {
            // wrap like ToInt32/ToUint32 instead of saturating for values outside the int range
            toInt.expression = csf.castToPrimitive(toInt, cs.PrimitiveType.Long, toInt.expression);
        }

        const right = bitOp.right as cs.ParenthesizedExpression;
        right.expression = state.visitExpression(right, expression.right)!;

        if (!right.expression) {
            return null;
        }
        if (bitOp.operator === '<<' || bitOp.operator === '>>' || bitOp.operator === '>>>') {
            right.expression = makeInt(state, right.expression, false);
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

    assignment.right = makeDouble(state, assignment.right);
    return assignment;
}

function _visitDefaultBinaryOp(state: AstTransformer, parent: cs.Node, expression: ts.BinaryExpression) {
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

    const leftType = state.context.typeChecker.getTypeAtLocation(expression.left);
    const rightType = state.context.typeChecker.getTypeAtLocation(expression.right);

    const isLeftEnum = state.context.isEnum(leftType) && !state.context.isDeclaredAsNumber(expression.left);
    const isRightEnum = state.context.isEnum(rightType) && !state.context.isDeclaredAsNumber(expression.right);

    if (isLeftEnum && isRightEnum) {
        return binaryExpression;
    }

    switch (expression.operatorToken.kind) {
        case ts.SyntaxKind.PlusToken:
        case ts.SyntaxKind.PlusEqualsToken:
            _coerceStringOrNumericPlus(state, binaryExpression, leftType, rightType, isLeftEnum, isRightEnum);
            return binaryExpression;
        case ts.SyntaxKind.AmpersandToken:
        case ts.SyntaxKind.GreaterThanGreaterThanToken:
        case ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken:
        case ts.SyntaxKind.LessThanLessThanToken:
        case ts.SyntaxKind.BarToken:
        case ts.SyntaxKind.CaretToken:
            return _coerceIntegerBitOp(state, parent, binaryExpression, expression);
        case ts.SyntaxKind.SlashToken:
        case ts.SyntaxKind.AsteriskToken:
        case ts.SyntaxKind.MinusToken:
            _coerceRealArithmetic(state, binaryExpression, expression, isLeftEnum, isRightEnum);
            return binaryExpression;
    }

    return binaryExpression;
}

function _coerceStringOrNumericPlus(
    state: AstTransformer,
    bin: cs.BinaryExpression,
    leftType: ts.Type,
    rightType: ts.Type,
    isLeftEnum: boolean,
    isRightEnum: boolean
): void {
    if (leftType.flags & ts.TypeFlags.Number && rightType.flags & (ts.TypeFlags.String | ts.TypeFlags.StringLiteral)) {
        bin.left = toInvariantString(state, bin.left);
        return;
    }
    if (rightType.flags & ts.TypeFlags.Number && leftType.flags & (ts.TypeFlags.String | ts.TypeFlags.StringLiteral)) {
        bin.right = toInvariantString(state, bin.right);
        return;
    }
    // number arithmetics
    if (isLeftEnum) {
        bin.left = makeDouble(state, bin.left);
    }
    if (isRightEnum) {
        bin.right = makeDouble(state, bin.right);
    }
}

function _coerceIntegerBitOp(
    state: AstTransformer,
    parent: cs.Node,
    bin: cs.BinaryExpression,
    expression: ts.BinaryExpression
): cs.Expression {
    if (expression.operatorToken.kind === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken) {
        return _coerceUnsignedShift(state, parent, bin);
    }

    _wrapInt32Literal(bin.left);
    _wrapInt32Literal(bin.right);

    if (!_hasBinaryOperationMakeInt(state, bin.left)) {
        bin.left = makeInt32(state, bin.left, true);
    }

    if (!_hasBinaryOperationMakeInt(state, bin.right)) {
        let allowLongOnRight = false;
        switch (expression.operatorToken.kind) {
            case ts.SyntaxKind.AmpersandToken:
            case ts.SyntaxKind.BarToken:
            case ts.SyntaxKind.CaretToken:
                allowLongOnRight = true;
                break;
            default:
                allowLongOnRight = false;
                break;
        }
        bin.right = makeInt32(state, bin.right, allowLongOnRight);
    }

    let nextParent = parent;
    while (cs.isParenthesizedExpression(nextParent)) {
        nextParent = nextParent.parent!;
    }

    if (
        nextParent.nodeType !== cs.SyntaxKind.BinaryExpression ||
        _realArithmeticOperators.has((nextParent as cs.BinaryExpression).operator) ||
        _isComparedWithDouble(expression)
    ) {
        return makeDouble(state, bin);
    }
    return bin;
}

/** `(x & 0xff) === someDouble`: Kotlin has no `Int == Double`; literals and int results stay int. */
function _isComparedWithDouble(expression: ts.BinaryExpression): boolean {
    let node: ts.Node = expression;
    while (ts.isParenthesizedExpression(node.parent)) {
        node = node.parent;
    }
    const comparison = node.parent;
    if (!ts.isBinaryExpression(comparison) || !_comparisonOperators.has(comparison.operatorToken.kind)) {
        return false;
    }
    let other: ts.Expression = comparison.left === node ? comparison.right : comparison.left;
    while (ts.isParenthesizedExpression(other)) {
        other = other.expression;
    }
    if (ts.isNumericLiteral(other) || (ts.isPrefixUnaryExpression(other) && ts.isNumericLiteral(other.operand))) {
        return false;
    }
    return !(ts.isBinaryExpression(other) && _integerBitTokens.has(other.operatorToken.kind));
}

const _comparisonOperators = new Set<ts.SyntaxKind>([
    ts.SyntaxKind.EqualsEqualsToken,
    ts.SyntaxKind.EqualsEqualsEqualsToken,
    ts.SyntaxKind.ExclamationEqualsToken,
    ts.SyntaxKind.ExclamationEqualsEqualsToken,
    ts.SyntaxKind.LessThanToken,
    ts.SyntaxKind.LessThanEqualsToken,
    ts.SyntaxKind.GreaterThanToken,
    ts.SyntaxKind.GreaterThanEqualsToken
]);

const _integerBitTokens = new Set<ts.SyntaxKind>([
    ts.SyntaxKind.AmpersandToken,
    ts.SyntaxKind.BarToken,
    ts.SyntaxKind.CaretToken,
    ts.SyntaxKind.LessThanLessThanToken,
    ts.SyntaxKind.GreaterThanGreaterThanToken,
    ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken
]);

// int results feeding these become doubles: JS arithmetic on bit-op results is never
// integer division and `Int - Int` would otherwise stay `Int` in Kotlin
const _realArithmeticOperators = new Set<string>(['=', '+', '-', '*', '/', '%']);

/**
 * `a >>> n` (ECMAScript: ToUint32(a) shifted right by `n & 31` without sign extension).
 * The left operand is truncated through a 64-bit integer so values in [2^31, 2^32) wrap
 * like ToInt32 instead of saturating. The IR operator `>>>` stays int-typed on the left;
 * printers emit the unsigned shift (`(uint)(l) >> r` in C#, `l ushr r` in Kotlin).
 * Inside another bit operation the result is reinterpreted as a signed 32-bit int
 * (ToInt32, as JS applies to bit-op operands); everywhere else it becomes the
 * non-negative double JS produces.
 */
function _coerceUnsignedShift(state: AstTransformer, parent: cs.Node, bin: cs.BinaryExpression): cs.Expression {
    if (!_hasBinaryOperationMakeInt(state, bin.left) && !cs.isNumericLiteral(bin.left)) {
        bin.left = csf.castToPrimitive(
            bin,
            cs.PrimitiveType.Int,
            csf.castToPrimitive(null, cs.PrimitiveType.Long, bin.left)
        );
        bin.left.parent = bin;
    }
    if (!_hasBinaryOperationMakeInt(state, bin.right)) {
        bin.right = makeInt(state, bin.right, false);
    }

    let nextParent = parent;
    while (cs.isParenthesizedExpression(nextParent)) {
        nextParent = nextParent.parent!;
    }

    if (cs.isBinaryExpression(nextParent) && _integerBitOperators.has(nextParent.operator)) {
        return csf.castToPrimitive(parent, cs.PrimitiveType.Int, bin);
    }
    return makeDouble(state, bin);
}

/**
 * Bit operations apply ToInt32 to their operands: an integer literal outside the int range
 * (e.g. the mask `0x80000000`) is rewritten to its wrapped 32-bit value so both targets keep
 * the operation in `int` (C# would widen to `long`, Kotlin rejects the `Long` operand).
 */
function _wrapInt32Literal(expr: cs.Expression): void {
    if (!cs.isNumericLiteral(expr) || !/^(0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|[0-9]+)$/.test(expr.value)) {
        return;
    }
    const value = Number(expr.value);
    if (Number.isSafeInteger(value) && (value > 0x7fffffff || value < -0x80000000)) {
        expr.value = String(value | 0);
    }
}

const _integerBitOperators = new Set<string>(['&', '|', '^', '<<', '>>', '>>>']);

function _coerceRealArithmetic(
    state: AstTransformer,
    bin: cs.BinaryExpression,
    expression: ts.BinaryExpression,
    isLeftEnum: boolean,
    isRightEnum: boolean
): void {
    if (_isNumericLiteral(expression.left) || isLeftEnum) {
        bin.left = makeDouble(state, bin.left);
    }
    if (_isNumericLiteral(expression.right) || isRightEnum) {
        bin.right = makeDouble(state, bin.right);
    }
}

/** A numeric literal, optionally signed or parenthesized (`2`, `-2`, `(-2)`): an int literal in C#/Kotlin. */
function _isNumericLiteral(expression: ts.Expression): boolean {
    if (ts.isParenthesizedExpression(expression)) {
        return _isNumericLiteral(expression.expression);
    }
    if (
        ts.isPrefixUnaryExpression(expression) &&
        (expression.operator === ts.SyntaxKind.MinusToken || expression.operator === ts.SyntaxKind.PlusToken)
    ) {
        return _isNumericLiteral(expression.operand);
    }
    return expression.kind === ts.SyntaxKind.NumericLiteral;
}

function _hasBinaryOperationMakeInt(state: AstTransformer, left: cs.Expression): boolean {
    if (cs.isParenthesizedExpression(left)) {
        return _hasBinaryOperationMakeInt(state, left.expression);
    }

    if (
        cs.isCastExpression(left) &&
        cs.isPrimitiveTypeNode(left.type) &&
        left.type.type === cs.PrimitiveType.Int &&
        _hasBinaryOperationMakeInt(state, left.expression)
    ) {
        return true;
    }

    if (left.nodeType !== cs.SyntaxKind.BinaryExpression) {
        return false;
    }

    switch ((left as cs.BinaryExpression).operator) {
        case '&':
        case '>>':
        case '>>>':
        case '<<':
        case '^':
        case '|':
            return true;
    }

    return false;
}

export function visitPrefixUnaryExpression(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.PrefixUnaryExpression
) {
    // smartcast to enum
    if (ts.isNumericLiteral(expression.operand)) {
        const type = state.context.typeChecker.getContextualType(expression);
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

    if (csExpr.operator === '~') {
        csExpr.operand = makeInt32(state, csExpr.operand, true);
    }

    // ensure number literals assigned to any/unknown
    // are casted explicitly to double (to avoid ending up with ints later expected as doubles)
    if (state.context.smartCast.isUnknown(expression)) {
        return wrapIntoCastToTargetType(state, csExpr);
    }

    return csExpr;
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

    return _visitDefaultBinaryOp(state, parent, expression);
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
    const castedSymbol = state.context.typeChecker.getSymbolAtLocation(expression.expression);
    if (castedSymbol?.valueDeclaration) {
        const targetType = state.context.typeChecker.getTypeFromTypeNode(expression.type);
        const sourceType = state.context.typeChecker.getTypeAtLocation(castedSymbol.valueDeclaration);
        if (
            targetType === state.context.typeChecker.getNumberType() &&
            sourceType === state.context.typeChecker.getUnknownType()
        ) {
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

export function visitNonNullExpression(state: AstTransformer, parent: cs.Node, expression: ts.NonNullExpression) {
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
