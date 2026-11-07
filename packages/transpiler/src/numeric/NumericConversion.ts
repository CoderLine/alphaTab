import ts from 'typescript';
import type AstTransformer from '../AstTransformer';
import * as cs from '../ir/Ir';
import * as csf from '../ir/IrFactory';
import { NumericKind } from './NumericKind';
import { NumericKindAnalysis } from './NumericKindAnalysis';

/**
 * The conversion step: inserts the numeric casts at the kind boundaries that
 * `NumericKindAnalysis` decides. The transformer calls it right after it built
 * the IR of an operator or element access; whether a cast is needed comes from
 * the kinds of the TypeScript operands, never from the shape of the IR built so far.
 *
 * Two layers:
 * - builders (`toSlotNumber`, `toInteger`, `toInt32`, `implicitToDouble`, ...) emit one
 *   conversion of an IR expression; the target of the cast follows the kind of the
 *   node's TypeScript type (`bigint` converts to `long`, booleans are not converted);
 * - boundary rules (`convertBitOperation`, `convertUnsignedShift`, ...) decide which
 *   operands and results of an operator get converted.
 */
export class NumericConversion {
    private constructor() {}

    /** The kind of the TypeScript type behind an IR node, `None` for synthesized nodes. */
    private static _irTypeKind(state: AstTransformer, expression: cs.Expression): NumericKind {
        return expression.tsNode ? state.context.numericKinds.kindOfNodeType(expression.tsNode) : NumericKind.None;
    }

    /**
     * Widens `expression` to the representation of a TypeScript `number` slot:
     * `(double)(expr)`, or `(long)(expr)` for a `bigint`; booleans are returned unchanged.
     */
    public static toSlotNumber(state: AstTransformer, expression: cs.Expression): cs.Expression {
        switch (NumericConversion._irTypeKind(state, expression)) {
            case NumericKind.Boolean:
                return expression;
            case NumericKind.Int64:
                return csf.castToPrimitive(expression.parent, cs.PrimitiveType.Long, expression);
            default:
                return csf.castToPrimitive(expression.parent, cs.PrimitiveType.Double, expression);
        }
    }

    /**
     * Converts `expression` to an integer with a plain (saturating) cast: `(int)(expr)`.
     * An integer literal is already integer and returned as is (without an `L` suffix
     * unless `allowLong`). With `allowLong`, a `bigint` converts to `(long)` and a
     * boolean is returned unchanged.
     */
    public static toInteger(state: AstTransformer, expression: cs.Expression, allowLong: boolean): cs.Expression {
        if (cs.isNumericLiteral(expression) && expression.value.indexOf('.') === -1) {
            if (expression.value.includes('L') && !allowLong) {
                expression.value = expression.value.substring(0, expression.value.length - 1);
            }
            return expression;
        }

        let target = cs.PrimitiveType.Int;
        if (allowLong) {
            switch (NumericConversion._irTypeKind(state, expression)) {
                case NumericKind.Boolean:
                    return expression;
                case NumericKind.Int64:
                    target = cs.PrimitiveType.Long;
                    break;
            }
        }
        return csf.castToPrimitive(expression.parent, target, expression);
    }

    /**
     * Converts `expression` like ECMAScript ToInt32: a `number` is cast through `long`,
     * `(int)(long)(expr)`, so values outside the int range wrap modulo 2^32 (a direct
     * `(int)` cast saturates). Other kinds convert as in {@link toInteger}.
     */
    public static toInt32(state: AstTransformer, expression: cs.Expression, allowLong: boolean): cs.Expression {
        const converted = NumericConversion.toInteger(state, expression, allowLong);
        if (
            converted === expression ||
            !cs.isCastExpression(converted) ||
            !cs.isPrimitiveTypeNode(converted.type) ||
            converted.type.type !== cs.PrimitiveType.Int ||
            NumericConversion._irTypeKind(state, expression) !== NumericKind.Double
        ) {
            return converted;
        }
        converted.expression = csf.castToPrimitive(converted, cs.PrimitiveType.Long, expression);
        return converted;
    }

    /** ToInt32 that wraps every non-literal operand through `long`, whatever its type: `(int)(long)(expr)`. */
    private static _toInt32Wrapping(parent: cs.Node, expression: cs.Expression): cs.Expression {
        const converted = csf.castToPrimitive(
            parent,
            cs.PrimitiveType.Int,
            csf.castToPrimitive(null, cs.PrimitiveType.Long, expression)
        );
        converted.parent = parent;
        return converted;
    }

    /**
     * A conversion of an integer to `double` that C# applies implicitly. The C# printer
     * writes only the operand; Kotlin, which has no implicit numeric conversions, writes
     * `.toDouble()`.
     */
    public static implicitToDouble(expression: cs.Expression): cs.CastExpression {
        const cast: cs.CastExpression = {
            nodeType: cs.SyntaxKind.CastExpression,
            parent: expression.parent,
            tsNode: expression.tsNode,
            type: null!,
            expression,
            isImplicit: true
        };
        cast.type = csf.primitiveType(cast, cs.PrimitiveType.Double, expression.tsNode);
        expression.parent = cast;
        return cast;
    }

    /**
     * Bit operations apply ToInt32 to their operands: an integer literal outside the int
     * range (e.g. the mask `0x80000000`) is rewritten to its wrapped 32-bit value so both
     * targets keep the operation in `int` (C# would widen to `long`, Kotlin rejects the
     * `Long` operand).
     */
    private static _wrapInt32Literal(expression: cs.Expression): void {
        if (
            !cs.isNumericLiteral(expression) ||
            !/^(0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|[0-9]+)$/.test(expression.value)
        ) {
            return;
        }
        const value = Number(expression.value);
        if (Number.isSafeInteger(value) && (value > 0x7fffffff || value < -0x80000000)) {
            expression.value = String(value | 0);
        }
    }

    /**
     * `a & b`, `a | b`, `a ^ b`, `a << b`, `a >> b`: operands that are not already the
     * integer result of another bit operation get ToInt32 (shift counts a plain integer
     * cast); the result is widened to the slot type unless its consumer keeps it integer
     * (`NumericKindAnalysis.bitResultStaysInteger`).
     */
    public static convertBitOperation(
        state: AstTransformer,
        bin: cs.BinaryExpression,
        expression: ts.BinaryExpression
    ): cs.Expression {
        const kinds = state.context.numericKinds;

        NumericConversion._wrapInt32Literal(bin.left);
        NumericConversion._wrapInt32Literal(bin.right);

        if (!kinds.isIntegerOperationResult(expression.left)) {
            bin.left = NumericConversion.toInt32(state, bin.left, true);
        }
        if (!kinds.isIntegerOperationResult(expression.right)) {
            const isShift =
                expression.operatorToken.kind === ts.SyntaxKind.LessThanLessThanToken ||
                expression.operatorToken.kind === ts.SyntaxKind.GreaterThanGreaterThanToken;
            bin.right = NumericConversion.toInt32(state, bin.right, !isShift);
        }

        if (!kinds.bitResultStaysInteger(expression)) {
            return NumericConversion.toSlotNumber(state, bin);
        }
        return bin;
    }

    /**
     * `a >>> n` (ECMAScript: ToUint32(a) shifted right by `n & 31` without sign extension).
     * The left operand is truncated through a 64-bit integer so values in [2^31, 2^32) wrap
     * like ToInt32 instead of saturating. The IR operator `>>>` stays int-typed on the left;
     * printers emit the unsigned shift (`(uint)(l) >> r` in C#, `l ushr r` in Kotlin).
     * Inside another bit operation the result is reinterpreted as a signed 32-bit int
     * (ToInt32, as JS applies to bit-op operands); everywhere else it becomes the
     * non-negative double JS produces.
     */
    public static convertUnsignedShift(
        state: AstTransformer,
        parent: cs.Node,
        bin: cs.BinaryExpression,
        expression: ts.BinaryExpression
    ): cs.Expression {
        const kinds = state.context.numericKinds;
        if (!kinds.isIntegerOperationResult(expression.left) && !cs.isNumericLiteral(bin.left)) {
            bin.left = NumericConversion._toInt32Wrapping(bin, bin.left);
        }
        if (!kinds.isIntegerOperationResult(expression.right)) {
            bin.right = NumericConversion.toInteger(state, bin.right, false);
        }

        if (kinds.unsignedShiftStaysInteger(expression)) {
            return csf.castToPrimitive(parent, cs.PrimitiveType.Int, bin);
        }
        return NumericConversion.toSlotNumber(state, bin);
    }

    /**
     * The operand of `~` gets ToInt32; the result is widened implicitly
     * ({@link implicitToDouble}) unless its consumer keeps it integer.
     */
    public static convertBitNot(
        state: AstTransformer,
        unary: cs.PrefixUnaryExpression,
        expression: ts.PrefixUnaryExpression
    ): cs.Expression {
        unary.operand = NumericConversion.toInt32(state, unary.operand, true);
        if (state.context.numericKinds.bitNotStaysInteger(expression)) {
            return unary;
        }
        return NumericConversion.implicitToDouble(unary);
    }

    /**
     * Whether the operands of the compound bit assignment `expression` (`x op= value`) are
     * converted: not when both sides are enums, which stay an enum operation.
     */
    public static compoundBitAssignmentConverts(state: AstTransformer, expression: ts.BinaryExpression): boolean {
        const kinds = state.context.numericKinds;
        return (
            kinds.kindOfNodeType(expression.left) !== NumericKind.Enum ||
            kinds.kindOfNodeType(expression.right) !== NumericKind.Enum
        );
    }

    /**
     * The target of a compound bit assignment as the left operand of the emitted
     * `x = (double)((int)(long)x op value)`: ToInt32 for a `number` target and for `>>>=`,
     * a plain `(int)` for an enum target.
     */
    public static compoundBitTarget(
        state: AstTransformer,
        toInt: cs.CastExpression,
        target: cs.Expression,
        expression: ts.BinaryExpression
    ): cs.Expression {
        const isEnumTarget = state.context.numericKinds.kindOfNodeType(expression.left) === NumericKind.Enum;
        if (
            expression.operatorToken.kind === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken ||
            !isEnumTarget
        ) {
            return csf.castToPrimitive(toInt, cs.PrimitiveType.Long, target);
        }
        return target;
    }

    /** The value of a compound bit assignment: a shift count gets a plain integer cast, other values stay. */
    public static compoundBitValue(
        state: AstTransformer,
        value: cs.Expression,
        expression: ts.BinaryExpression
    ): cs.Expression {
        if (NumericKindAnalysis.isShiftAssignment(expression.operatorToken.kind)) {
            return NumericConversion.toInteger(state, value, false);
        }
        return value;
    }

    /**
     * Operands of `+`, `-`, `*`, `/`: an enum operand is widened to `double`. For `-`, `*`
     * and `/` a literal operand is too, so that `/` is never an integer division and
     * literal arithmetic is never integer arithmetic.
     */
    public static convertArithmeticOperands(
        state: AstTransformer,
        bin: cs.BinaryExpression,
        expression: ts.BinaryExpression,
        isLeftEnum: boolean,
        isRightEnum: boolean
    ): void {
        const literalsToDouble =
            expression.operatorToken.kind !== ts.SyntaxKind.PlusToken &&
            expression.operatorToken.kind !== ts.SyntaxKind.PlusEqualsToken;
        if (isLeftEnum || (literalsToDouble && NumericKindAnalysis.isSignedNumericLiteral(expression.left))) {
            bin.left = NumericConversion.toSlotNumber(state, bin.left);
        }
        if (isRightEnum || (literalsToDouble && NumericKindAnalysis.isSignedNumericLiteral(expression.right))) {
            bin.right = NumericConversion.toSlotNumber(state, bin.right);
        }
    }

    /** Widens an enum value used where a `number` is expected (e.g. a `case` label on a numeric switch). */
    public static enumToNumber(state: AstTransformer, expression: cs.Expression): cs.Expression {
        return NumericConversion.toSlotNumber(state, expression);
    }

    /**
     * The index of an array or typed-array access: `(int)(index)`. The cast is emitted for
     * every index, as every index is a `double` on the targets.
     */
    public static toArrayIndex(parent: cs.Node, index: cs.Expression, tsIndex: ts.Expression): cs.Expression {
        const cast = csf.castExpression(
            parent,
            csf.primitiveType(null!, cs.PrimitiveType.Int),
            {} as cs.Expression,
            tsIndex
        );
        const par = csf.parenthesized(cast, index);
        index.parent = par;
        cast.expression = par;
        return cast;
    }

    /** The length argument of `new Array(n)`: an integer on both targets. */
    public static toArrayLength(state: AstTransformer, length: cs.Expression): cs.Expression {
        return NumericConversion.toInteger(state, length, false);
    }
}
