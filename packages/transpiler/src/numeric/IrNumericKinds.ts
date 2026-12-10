import type ts from '@typescript/typescript6';
import type EmitterContextBase from '../EmitterContextBase';
import * as cs from '../ir/Ir';
import { isInt32Family, kindOfPrimitiveType, NumericKind } from './NumericKind';

/**
 * Numeric kinds read off the finished IR, for the passes that run after the
 * conversion step: `DoubleSuffixPass` (Kotlin literal typing) and
 * `NumericInvariantPass`. The kinds follow the emitted shape: a `(int)` cast is
 * `Int32`, a bit operation is `Int32`, an integer literal is `Int32`, and any other
 * leaf takes the kind of its TypeScript type.
 */
export class IrNumericKinds {
    private constructor() {}

    /** The kind the emitted `expression` has on the targets. */
    public static kindOf(context: EmitterContextBase, expression: cs.Expression): NumericKind {
        switch (expression.nodeType) {
            case cs.SyntaxKind.ParenthesizedExpression:
                return IrNumericKinds.kindOf(context, (expression as cs.ParenthesizedExpression).expression);
            case cs.SyntaxKind.CastExpression: {
                const cast = expression as cs.CastExpression;
                return cs.isPrimitiveTypeNode(cast.type) ? kindOfPrimitiveType(cast.type.type) : NumericKind.None;
            }
            case cs.SyntaxKind.NumericLiteral:
                return IrNumericKinds._literalKind(expression as cs.NumericLiteral);
            case cs.SyntaxKind.PrefixUnaryExpression: {
                const unary = expression as cs.PrefixUnaryExpression;
                switch (unary.operator) {
                    case '~':
                        return NumericKind.Int32;
                    case '!':
                        return NumericKind.Boolean;
                    default:
                        return IrNumericKinds.kindOf(context, unary.operand);
                }
            }
            case cs.SyntaxKind.PostfixUnaryExpression:
                return IrNumericKinds.kindOf(context, (expression as cs.PostfixUnaryExpression).operand);
            case cs.SyntaxKind.BinaryExpression:
                return IrNumericKinds._binaryKind(context, expression as cs.BinaryExpression);
            case cs.SyntaxKind.ConditionalExpression: {
                const conditional = expression as cs.ConditionalExpression;
                const whenTrue = IrNumericKinds.kindOf(context, conditional.whenTrue);
                return whenTrue === IrNumericKinds.kindOf(context, conditional.whenFalse) ? whenTrue : NumericKind.None;
            }
        }
        return IrNumericKinds._leafKind(context, expression);
    }

    /** The kind of a leaf: its family kind (a family slot, a `GetAt` read), else the kind of its TypeScript type. */
    private static _leafKind(context: EmitterContextBase, expression: cs.Expression): NumericKind {
        if (!expression.tsNode) {
            return NumericKind.None;
        }
        const family = context.numericKinds.familyKindOf(expression.tsNode as ts.Expression);
        if (family !== NumericKind.None) {
            return family;
        }
        return context.numericKinds.kindOfNodeType(expression.tsNode);
    }

    /**
     * Whether `expression` is built from integer literals only (`5`, `-1`, `2 * 3`,
     * `flag ? 1 : 0`).
     * Such a constant converts to `double` without loss: implicitly in C#, by a `.0`
     * literal suffix in Kotlin (`DoubleSuffixPass`).
     */
    public static isIntegerConstant(expression: cs.Expression): boolean {
        switch (expression.nodeType) {
            case cs.SyntaxKind.NumericLiteral:
                return IrNumericKinds._literalKind(expression as cs.NumericLiteral) === NumericKind.Int32;
            case cs.SyntaxKind.ParenthesizedExpression:
                return IrNumericKinds.isIntegerConstant((expression as cs.ParenthesizedExpression).expression);
            case cs.SyntaxKind.PrefixUnaryExpression: {
                const unary = expression as cs.PrefixUnaryExpression;
                return (
                    (unary.operator === '-' || unary.operator === '+') &&
                    IrNumericKinds.isIntegerConstant(unary.operand)
                );
            }
            case cs.SyntaxKind.ConditionalExpression: {
                const conditional = expression as cs.ConditionalExpression;
                return (
                    IrNumericKinds.isIntegerConstant(conditional.whenTrue) &&
                    IrNumericKinds.isIntegerConstant(conditional.whenFalse)
                );
            }
            case cs.SyntaxKind.BinaryExpression: {
                const bin = expression as cs.BinaryExpression;
                return (
                    (bin.operator === '+' || bin.operator === '-' || bin.operator === '*') &&
                    IrNumericKinds.isIntegerConstant(bin.left) &&
                    IrNumericKinds.isIntegerConstant(bin.right)
                );
            }
        }
        return false;
    }

    /** Whether `expression` is an integer bit operation (`<< >> >>> & | ^`), through parentheses. */
    public static isIntegerOperation(expression: cs.Expression): boolean {
        if (cs.isInvocationExpression(expression)) {
            return IrNumericKinds.isIntegerOperation(expression.expression);
        }
        if (cs.isBinaryExpression(expression)) {
            return IrNumericKinds._integerOperators.has(expression.operator);
        }
        if (cs.isParenthesizedExpression(expression)) {
            return IrNumericKinds.isIntegerOperation(expression.expression);
        }
        return false;
    }

    /**
     * The kind the consumer of `expression` expects in Kotlin, which has no implicit
     * numeric conversions:
     * - `Int32`: the consumer takes an `Int`: `~`, the bit and shift operators, relational
     *   comparisons (Kotlin compares a `Double` with an `Int`) and `==`/`!=` against an
     *   integer operation;
     * - `Double`: `==`/`!=` against anything else;
     * - `None`: no expectation of its own (slots, arithmetic, arguments): an integer
     *   literal there stands for a `number`, i.e. a `Double`.
     *
     * Parentheses are looked through one level: the consumer of `(x)` is the consumer of
     * the parenthesized expression's parent, and only a `Double` expectation carries over.
     */
    public static expectedKindOf(expression: cs.Expression): NumericKind {
        const parent = expression.parent;
        if (!parent) {
            return NumericKind.None;
        }
        switch (parent.nodeType) {
            case cs.SyntaxKind.ParenthesizedExpression: {
                const outer = parent.parent;
                return outer && IrNumericKinds.expectedKindOf(outer as cs.Expression) === NumericKind.Double
                    ? NumericKind.Double
                    : NumericKind.None;
            }
            case cs.SyntaxKind.PrefixUnaryExpression:
                return (parent as cs.PrefixUnaryExpression).operator === '~' ? NumericKind.Int32 : NumericKind.None;
            case cs.SyntaxKind.BinaryExpression: {
                const bin = parent as cs.BinaryExpression;
                if (IrNumericKinds._intOperandOperators.has(bin.operator)) {
                    return NumericKind.Int32;
                }
                if (bin.operator === '==' || bin.operator === '!=') {
                    const other = bin.left === expression ? bin.right : bin.left;
                    return IrNumericKinds.isIntegerOperation(other) ? NumericKind.Int32 : NumericKind.Double;
                }
                return NumericKind.None;
            }
        }
        return NumericKind.None;
    }

    private static _binaryKind(context: EmitterContextBase, bin: cs.BinaryExpression): NumericKind {
        switch (bin.operator) {
            case '&':
            case '|':
            case '^':
            case '<<':
            case '>>': {
                const left = IrNumericKinds.kindOf(context, bin.left);
                if (left === NumericKind.Int64) {
                    return NumericKind.Int64;
                }
                // enum flag combinations stay enum operations
                return left === NumericKind.Enum && IrNumericKinds.kindOf(context, bin.right) === NumericKind.Enum
                    ? NumericKind.Enum
                    : NumericKind.Int32;
            }
            case '>>>':
                return NumericKind.Uint32;
            case '+':
            case '-':
            case '*':
            case '/':
            case '%': {
                const left = IrNumericKinds.kindOf(context, bin.left);
                const right = IrNumericKinds.kindOf(context, bin.right);
                if (isInt32Family(left) && isInt32Family(right)) {
                    return NumericKind.Int32;
                }
                if (left === NumericKind.Int64 && right === NumericKind.Int64) {
                    return NumericKind.Int64;
                }
                return left === NumericKind.Double || right === NumericKind.Double
                    ? NumericKind.Double
                    : NumericKind.None;
            }
            case '=':
                return IrNumericKinds.kindOf(context, bin.left);
        }
        return IrNumericKinds._leafKind(context, bin);
    }

    private static _literalKind(literal: cs.NumericLiteral): NumericKind {
        if (literal.value.endsWith('L')) {
            return NumericKind.Int64;
        }
        return /^-?(0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|[0-9]+)$/.test(literal.value)
            ? NumericKind.Int32
            : NumericKind.Double;
    }

    private static readonly _integerOperators = new Set<string>(['<<', '>>', '>>>', '&', '|', '^']);

    private static readonly _intOperandOperators = new Set<string>([
        '<<',
        '>>',
        '>>>',
        '<',
        '>',
        '<=',
        '>=',
        '|',
        '^',
        '&',
        '|=',
        '^=',
        '&='
    ]);
}
