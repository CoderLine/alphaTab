import ts from '@typescript/typescript6';
import type AstTransformer from '../AstTransformer';
import * as cs from '../ir/Ir';
import * as csf from '../ir/IrFactory';
import {
    integerWidth,
    isInt32Family,
    isNarrowInteger,
    isUnsignedInteger,
    NumericKind,
    primitiveTypeOfKind
} from './NumericKind';
import { NumericConsumer, NumericKindAnalysis } from './NumericKindAnalysis';
import { NumericTypeNodes } from './NumericTypeNodes';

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
     * `unchecked((int)(long)(expr))`, so values outside the int range wrap modulo 2^32 (a direct
     * `(int)` cast saturates) also in the checked C# test run. Other kinds convert as in
     * {@link toInteger}.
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
        converted.isUnchecked = true;
        return converted;
    }

    /** ToInt32 that wraps every non-literal operand through `long`, whatever its type: `unchecked((int)(long)(expr))`. */
    private static _toInt32Wrapping(parent: cs.Node, expression: cs.Expression): cs.Expression {
        const converted = csf.castToPrimitive(
            parent,
            cs.PrimitiveType.Int,
            csf.castToPrimitive(null, cs.PrimitiveType.Long, expression)
        );
        converted.parent = parent;
        converted.isUnchecked = true;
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
            // reinterprets results of 2^31 and above as negative, as ToInt32 does
            const reinterpreted = csf.castToPrimitive(parent, cs.PrimitiveType.Int, bin);
            reinterpreted.isUnchecked = true;
            return reinterpreted;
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
     * `x = (double)(unchecked((int)(long)x) op value)`: ToInt32 for a `number` target and for
     * `>>>=` (marking `toInt` unchecked), a plain `(int)` for an enum target.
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
            toInt.isUnchecked = true;
            return csf.castToPrimitive(toInt, cs.PrimitiveType.Long, target);
        }
        return target;
    }

    /**
     * The value of a compound bit assignment: a shift count gets a plain integer cast, other
     * values ToInt32 unless they are the integer result of another bit operation.
     */
    public static compoundBitValue(
        state: AstTransformer,
        value: cs.Expression,
        expression: ts.BinaryExpression
    ): cs.Expression {
        if (NumericKindAnalysis.isShiftAssignment(expression.operatorToken.kind)) {
            return NumericConversion.toInteger(state, value, false);
        }
        if (state.context.numericKinds.isIntegerOperationResult(expression.right)) {
            return value;
        }
        return NumericConversion.toInt32(state, value, true);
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
     * The index of an array or typed-array access: `(int)(index)`, as a `number` index is a
     * `double` on the targets; an `int32` index stays as it is.
     */
    public static toArrayIndex(
        state: AstTransformer,
        parent: cs.Node,
        index: cs.Expression,
        tsIndex: ts.Expression
    ): cs.Expression {
        if (state.context.numericKinds.familyKindOf(tsIndex) === NumericKind.Int32) {
            return index;
        }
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

    // ── Numeric family types (§9.4, §9.5, §9.7) ──────────────────────────────────
    // Code without family types never reaches these rules: every one of them starts from a
    // family kind of `NumericKindAnalysis.familyKindOf` or a family slot.

    /**
     * A conversion of `expression` to the family type of `kind`: implicit (a lossless widening C#
     * applies by itself; the C# printer writes only the operand, Kotlin the conversion function)
     * or explicit (`(short)x` / `x.toShort()`), optionally `unchecked` in C#.
     */
    public static familyCast(
        expression: cs.Expression,
        kind: NumericKind,
        implicit: boolean,
        unchecked: boolean = false
    ): cs.CastExpression {
        const cast: cs.CastExpression = {
            nodeType: cs.SyntaxKind.CastExpression,
            parent: expression.parent,
            tsNode: expression.tsNode,
            type: null!,
            expression
        };
        if (implicit) {
            cast.isImplicit = true;
        }
        if (unchecked) {
            cast.isUnchecked = true;
        }
        cast.type = csf.primitiveType(cast, primitiveTypeOfKind(kind)!, expression.tsNode);
        if (NumericConversion._needsParentheses(expression)) {
            cast.expression = csf.parenthesized(cast, expression, expression.tsNode);
            expression.parent = cast.expression;
        } else {
            expression.parent = cast;
        }
        return cast;
    }

    /**
     * An explicit conversion to an integer family type from any numeric kind. A `number` or
     * `float32` converts through `int` (`(short)(int)x` / `x.toInt().toShort()`): Kotlin has no
     * direct conversion from a floating-point value to the 8- and 16-bit types.
     */
    public static explicitIntegerCast(
        expression: cs.Expression,
        from: NumericKind,
        to: NumericKind,
        unchecked: boolean
    ): cs.CastExpression {
        const isFloatingPoint = from === NumericKind.Double || from === NumericKind.Float32;
        if (isFloatingPoint && integerWidth(to) < 32) {
            const viaInt = NumericConversion.familyCast(expression, NumericKind.Int32, false, unchecked);
            return NumericConversion.familyCast(viaInt, to, false, unchecked);
        }
        return NumericConversion.familyCast(expression, to, false, unchecked);
    }

    /**
     * Whether C# converts a value of `from` to `to` implicitly and without loss (§9.4 a): integers to
     * `double`, `float32` to `double`, the 8- and 16-bit types to wider integers and to `float32`.
     * C#'s lossy implicit `int`/`uint` to `float` is not one: Kotlin keeps rejecting it.
     */
    public static isImplicitWidening(from: NumericKind, to: NumericKind): boolean {
        if (from === to) {
            return false;
        }
        switch (to) {
            case NumericKind.Double:
                return isInt32Family(from) || from === NumericKind.Float32 || from === NumericKind.Int64;
            case NumericKind.Float32:
                return isNarrowInteger(from);
            case NumericKind.Int64:
                return isInt32Family(from);
            case NumericKind.Int32:
                return isNarrowInteger(from);
            case NumericKind.Uint32:
                return from === NumericKind.Uint8 || from === NumericKind.Uint16;
            case NumericKind.Int16:
                return from === NumericKind.Int8 || from === NumericKind.Uint8;
            case NumericKind.Uint16:
                return from === NumericKind.Uint8;
            default:
                return false;
        }
    }

    /** `expression` with the implicit widening from `from` to `to`, or unchanged if there is none. */
    public static widen(expression: cs.Expression, from: NumericKind, to: NumericKind): cs.Expression {
        if (NumericConversion.isImplicitWidening(from, to) && !NumericConversion._isWidenedTo(expression, to)) {
            return NumericConversion.familyCast(expression, to, true);
        }
        return expression;
    }

    /**
     * Types the integer literal `expression` (`5`, `-1`, `(2)`) as the family type of `kind`, which
     * Kotlin writes with its suffix (`5u`, `5f`); returns `false` if `expression` is no literal.
     */
    public static markLiteral(expression: cs.Expression, kind: NumericKind): boolean {
        let inner = expression;
        while (cs.isParenthesizedExpression(inner)) {
            inner = inner.expression;
        }
        if (cs.isPrefixUnaryExpression(inner) && inner.operator === '-') {
            inner = inner.operand;
        }
        if (!cs.isNumericLiteral(inner) || !/^(0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|[0-9]+)$/.test(inner.value)) {
            return false;
        }
        const type = primitiveTypeOfKind(kind);
        if (type === null || kind === NumericKind.Double) {
            return false;
        }
        inner.literalType = type;
        return true;
    }

    /** Types every integer literal of the constant arithmetic `expression` (`346 + 5`) as `kind`. */
    private static _markConstantLiterals(expression: cs.Expression, kind: NumericKind): void {
        if (cs.isBinaryExpression(expression)) {
            NumericConversion._markConstantLiterals(expression.left, kind);
            NumericConversion._markConstantLiterals(expression.right, kind);
        } else if (cs.isParenthesizedExpression(expression)) {
            NumericConversion._markConstantLiterals(expression.expression, kind);
        } else {
            NumericConversion.markLiteral(expression, kind);
        }
    }

    /**
     * The conversion at a family slot boundary (§9.4 a): the value of `tsExpression` is stored into
     * the slot of its consumer (`NumericKindAnalysis.slotKindOfConsumer`). An integer literal
     * stored into a family slot is typed as that slot's type; a family value gets the implicit
     * widening to the slot. Narrowing is left to the C#/Kotlin compilers (§9.10 A), which reject
     * it without an explicit `as` cast.
     */
    public static convertToSlot(
        state: AstTransformer,
        expression: cs.Expression,
        tsExpression: ts.Expression
    ): cs.Expression {
        if (!cs.isNode(expression)) {
            return expression;
        }
        const kinds = state.context.numericKinds;
        const slot = kinds.slotKindOfConsumer(tsExpression);
        if (slot === NumericKind.None || slot === NumericKind.Boolean || slot === NumericKind.Enum) {
            return expression;
        }
        if (
            (isInt32Family(slot) || slot === NumericKind.Float32) &&
            (NumericKindAnalysis.isIntegerLiteral(tsExpression) ||
                (isUnsignedInteger(slot) && NumericKindAnalysis.isNonNegativeIntegerLiteral(tsExpression)))
        ) {
            NumericConversion.markLiteral(expression, slot);
            return expression;
        }
        if (
            (slot === NumericKind.Int32 || slot === NumericKind.Uint32 || slot === NumericKind.Float32) &&
            NumericKindAnalysis.isIntegerConstantArithmetic(tsExpression, slot === NumericKind.Uint32)
        ) {
            // `346 + 5` is an `int` constant in C#; Kotlin types it like a single literal only with suffixed literals
            NumericConversion._markConstantLiterals(expression, slot);
            return expression;
        }
        const value = kinds.familyKindOf(tsExpression);
        if (value === NumericKind.None || value === slot) {
            return expression;
        }
        if (slot === NumericKind.Double && kinds.isUntypedNumberArgument(tsExpression)) {
            return NumericConversion.familyCast(expression, NumericKind.Double, false);
        }
        return NumericConversion.widen(expression, value, slot);
    }

    /**
     * Whether the binary `expression` is emitted by the family rules ({@link convertFamilyBinary}):
     * an arithmetic or comparison with a family operand, a bit operation with a family operand, and
     * `>>>` whose result is consumed as a family integer (`const u: uint32 = x >>> 0`).
     */
    public static isFamilyBinary(state: AstTransformer, expression: ts.BinaryExpression): boolean {
        const kinds = state.context.numericKinds;
        const op = expression.operatorToken.kind;
        if (op === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken) {
            return kinds.integerInFamilyContext(expression);
        }
        if (NumericKindAnalysis.isBitOperator(op) || NumericKindAnalysis.isArithmeticOperator(op)) {
            return kinds.familyKindOf(expression) !== NumericKind.None;
        }
        if (NumericKindAnalysis.isComparisonOperator(op)) {
            return kinds.isFamily(expression.left) || kinds.isFamily(expression.right);
        }
        return false;
    }

    /**
     * A binary operation with family operands, emitted as C# computes it and, where that differs
     * from JavaScript, as JavaScript computes it (§9.4 c):
     * - `+ - * %`: C#'s promotion; narrow operands widen to `int`, `uint32` mixed with a signed
     *   integer to `long`; integer literals take the promoted type; `%` by a non-literal is double;
     * - `/` is always a double division: `(double)a / b`;
     * - `float32` operands of arithmetic widen to `double` first (`(double)f * g`);
     * - `& | ^ << >>` reinterpret `uint32` operands as `int32` (ToInt32); narrow operands widen to `int`;
     * - `>>>` shifts the operand converted to `uint` (`(uint)x >> n` / `x.toUInt() shr n`), a `uint32`;
     * - comparisons compare in the common type: `double`, or `long` for `uint32` against a signed integer.
     */
    public static convertFamilyBinary(
        state: AstTransformer,
        bin: cs.BinaryExpression,
        expression: ts.BinaryExpression
    ): cs.Expression {
        const kinds = state.context.numericKinds;
        const op = expression.operatorToken.kind;

        if (NumericKindAnalysis.isArithmeticOperator(op)) {
            const promoted = kinds.familyKindOf(expression);
            const leftToDouble = op === ts.SyntaxKind.SlashToken || op === ts.SyntaxKind.PercentToken;
            bin.left = NumericConversion._arithmeticOperand(state, bin.left, expression.left, promoted, leftToDouble);
            bin.right = NumericConversion._arithmeticOperand(state, bin.right, expression.right, promoted, false);
            if (
                (promoted === NumericKind.Int32 || promoted === NumericKind.Uint32) &&
                NumericConversion._feedsBitOperation(state, expression)
            ) {
                bin.isUnchecked = true;
            }
            return bin;
        }

        if (NumericKindAnalysis.isComparisonOperator(op)) {
            const common = NumericConversion._comparisonKind(state, expression.left, expression.right);
            const isEquality =
                op === ts.SyntaxKind.EqualsEqualsToken ||
                op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
                op === ts.SyntaxKind.ExclamationEqualsToken ||
                op === ts.SyntaxKind.ExclamationEqualsEqualsToken;
            bin.left = NumericConversion._comparisonOperand(state, bin.left, expression.left, common, isEquality);
            bin.right = NumericConversion._comparisonOperand(state, bin.right, expression.right, common, isEquality);
            return bin;
        }

        if (op === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken) {
            const leftKind = kinds.operandKind(expression.left);
            if (NumericKindAnalysis.isIntegerLiteral(expression.left)) {
                NumericConversion.markLiteral(bin.left, NumericKind.Uint32);
            } else if (leftKind === NumericKind.Double || leftKind === NumericKind.Float32) {
                // ToUint32: truncate through `long`, then keep the low 32 bits
                bin.left = NumericConversion.familyCast(
                    csf.castToPrimitive(null, cs.PrimitiveType.Long, bin.left),
                    NumericKind.Uint32,
                    false,
                    true
                );
            } else if (leftKind !== NumericKind.Uint32) {
                bin.left = NumericConversion.familyCast(bin.left, NumericKind.Uint32, false, true);
            }
            bin.right = NumericConversion._shiftCount(state, bin.right, expression.right);
            bin.operator = '>>';
            return bin;
        }

        const isShift = op === ts.SyntaxKind.LessThanLessThanToken || op === ts.SyntaxKind.GreaterThanGreaterThanToken;
        bin.left = NumericConversion._bitOperand(state, bin.left, expression.left);
        bin.right = isShift
            ? NumericConversion._shiftCount(state, bin.right, expression.right)
            : NumericConversion._bitOperand(state, bin.right, expression.right);
        return bin;
    }

    private static _arithmeticOperand(
        state: AstTransformer,
        operand: cs.Expression,
        tsOperand: ts.Expression,
        promoted: NumericKind,
        explicitDouble: boolean
    ): cs.Expression {
        const kinds = state.context.numericKinds;
        if (
            NumericKindAnalysis.isIntegerLiteral(tsOperand) ||
            (promoted === NumericKind.Uint32 && NumericKindAnalysis.isNonNegativeIntegerLiteral(tsOperand))
        ) {
            if (promoted === NumericKind.Double) {
                return explicitDouble ? csf.castToPrimitive(operand.parent, cs.PrimitiveType.Double, operand) : operand;
            }
            NumericConversion.markLiteral(operand, promoted);
            return operand;
        }
        const kind = kinds.operandKind(tsOperand);
        if (promoted === NumericKind.Double) {
            if (kind === NumericKind.Float32 || (explicitDouble && isInt32Family(kind))) {
                return NumericConversion.familyCast(operand, NumericKind.Double, false);
            }
            return NumericConversion.widen(operand, kind, NumericKind.Double);
        }
        return NumericConversion.widen(operand, kind, promoted);
    }

    private static _comparisonKind(state: AstTransformer, left: ts.Expression, right: ts.Expression): NumericKind {
        const kinds = state.context.numericKinds;
        const l = kinds.operandKind(left);
        const r = kinds.operandKind(right);
        if (l === NumericKind.Float32 && r === NumericKind.Float32) {
            return NumericKind.Float32;
        }
        return kinds.promote(left, right);
    }

    private static _comparisonOperand(
        state: AstTransformer,
        operand: cs.Expression,
        tsOperand: ts.Expression,
        common: NumericKind,
        isEquality: boolean
    ): cs.Expression {
        const kinds = state.context.numericKinds;
        if (
            NumericKindAnalysis.isIntegerLiteral(tsOperand) ||
            (common === NumericKind.Uint32 && NumericKindAnalysis.isNonNegativeIntegerLiteral(tsOperand))
        ) {
            NumericConversion.markLiteral(operand, common);
            return operand;
        }
        const kind = kinds.operandKind(tsOperand);
        if (common === NumericKind.Double && !isEquality && !isUnsignedInteger(kind)) {
            // Kotlin compares signed integers and floats with a `Double` directly
            return operand;
        }
        return NumericConversion.widen(operand, kind, common);
    }

    /** An operand of `& | ^` (or the left of `<< >>`) with family operands: ToInt32 as JS applies it. */
    private static _bitOperand(state: AstTransformer, operand: cs.Expression, tsOperand: ts.Expression): cs.Expression {
        const kinds = state.context.numericKinds;
        if (
            NumericKindAnalysis.isNonNegativeIntegerLiteral(tsOperand) ||
            NumericKindAnalysis.isIntegerLiteral(tsOperand)
        ) {
            NumericConversion._wrapInt32Literal(operand);
            NumericConversion.markLiteral(operand, NumericKind.Int32);
            return operand;
        }
        const kind = kinds.operandKind(tsOperand);
        if (kind === NumericKind.Uint32) {
            return NumericConversion.familyCast(operand, NumericKind.Int32, false, true);
        }
        if (kind === NumericKind.Double || kind === NumericKind.Float32) {
            return NumericConversion._toInt32Wrapping(operand.parent!, operand);
        }
        return NumericConversion.widen(operand, kind, NumericKind.Int32);
    }

    /** A shift count with family operands: an `int` (JS uses its low five bits, as C# and Kotlin do). */
    private static _shiftCount(state: AstTransformer, operand: cs.Expression, tsOperand: ts.Expression): cs.Expression {
        const kinds = state.context.numericKinds;
        if (NumericKindAnalysis.isIntegerLiteral(tsOperand)) {
            NumericConversion.markLiteral(operand, NumericKind.Int32);
            return operand;
        }
        const kind = kinds.operandKind(tsOperand);
        if (kind === NumericKind.Uint32) {
            return NumericConversion.familyCast(operand, NumericKind.Int32, false, true);
        }
        if (kind === NumericKind.Double || kind === NumericKind.Float32) {
            return NumericConversion.toInteger(state, operand, false);
        }
        return NumericConversion.widen(operand, kind, NumericKind.Int32);
    }

    /** Whether the arithmetic `expression` is an operand of a bit operation (its wrap is intended). */
    private static _feedsBitOperation(state: AstTransformer, expression: ts.Expression): boolean {
        switch (state.context.numericKinds.consumerOf(expression)) {
            case NumericConsumer.BitOperand:
            case NumericConsumer.ShiftCount:
            case NumericConsumer.UnsignedShiftOperand:
            case NumericConsumer.BitNotOperand:
            case NumericConsumer.CompoundBitValue:
                return true;
            default:
                return false;
        }
    }

    /** The operand of unary `-`/`+`/`~` on a family value, as C# promotes it. */
    public static convertFamilyUnary(
        state: AstTransformer,
        unary: cs.PrefixUnaryExpression,
        expression: ts.PrefixUnaryExpression
    ): cs.Expression {
        const kind = state.context.numericKinds.familyKindOf(expression.operand);
        switch (expression.operator) {
            case ts.SyntaxKind.TildeToken:
                unary.operand =
                    kind === NumericKind.Uint32
                        ? NumericConversion.familyCast(unary.operand, NumericKind.Int32, false, true)
                        : NumericConversion.widen(unary.operand, kind, NumericKind.Int32);
                break;
            case ts.SyntaxKind.MinusToken:
            case ts.SyntaxKind.PlusToken:
                unary.operand = NumericConversion.widen(
                    unary.operand,
                    kind,
                    kind === NumericKind.Uint32 && expression.operator === ts.SyntaxKind.MinusToken
                        ? NumericKind.Int64
                        : NumericKind.Int32
                );
                break;
        }
        return unary;
    }

    /**
     * `x as T` with a family type `T` (§9.5): an explicit, checked cast (a range promise; JS keeps
     * the value). Rejected where the cast changes a value that fits: `as` an integer type on a
     * non-integral `number` (§9.10 C2), `as float32` on anything but `Math.fround(…)`, `float32` and
     * the 8- and 16-bit types (C3).
     */
    public static convertFamilyCast(
        state: AstTransformer,
        operand: cs.Expression,
        expression: ts.AsExpression,
        target: NumericKind
    ): cs.Expression {
        const kinds = state.context.numericKinds;
        if (target === NumericKind.Float32) {
            if (!kinds.isFloat32Exact(expression.expression)) {
                state.context.addTsNodeDiagnostics(
                    expression,
                    '`as float32` rounds in C#/Kotlin but not in JavaScript: cast Math.fround(…), a float32 or an 8/16-bit integer value.',
                    ts.DiagnosticCategory.Error
                );
            }
            return NumericConversion.familyCast(operand, NumericKind.Float32, false);
        }
        if (!kinds.isIntegral(expression.expression)) {
            state.context.addTsNodeDiagnostics(
                expression,
                `\`as ${expression.type.getText()}\` truncates in C#/Kotlin but not in JavaScript: cast an integer value, x | 0, x >>> 0 or Math.floor/ceil/round/trunc(…).`,
                ts.DiagnosticCategory.Error
            );
        }
        if (NumericKindAnalysis.isIntegerLiteral(expression.expression)) {
            NumericConversion.markLiteral(operand, NumericKind.Int32);
        }
        return NumericConversion.explicitIntegerCast(operand, kinds.operandKind(expression.expression), target, false);
    }

    /** The family kind an `as` cast targets, `None` for every other cast. */
    public static familyCastTarget(state: AstTransformer, expression: ts.AsExpression): NumericKind {
        return NumericTypeNodes.kindOf(state.context.typeChecker, expression.type);
    }

    /**
     * A family value converted for a string (`'x' + i`, `${i}`): widened explicitly to `double`, so
     * the string conversion of a TypeScript `number` applies (`float32` values print as the double
     * they are in JS).
     */
    public static familyToStringOperand(
        state: AstTransformer,
        expression: cs.Expression,
        tsExpression: ts.Expression
    ): cs.Expression {
        const kind = state.context.numericKinds.familyKindOf(tsExpression);
        if (kind === NumericKind.None || kind === NumericKind.Double) {
            return expression;
        }
        return csf.castToPrimitive(expression.parent, cs.PrimitiveType.Double, expression);
    }

    /**
     * The value stored into a typed-array element of `elementKind` by `SetAt` (§9.7): converted
     * as JavaScript's typed arrays convert on store. Integer elements keep the low bits
     * (`unchecked((short)v)`; a `number` truncates through `long` first), `Float32Array` rounds
     * (`(float)v`), `Float64Array` widens.
     */
    public static toTypedArrayStore(
        value: cs.Expression,
        valueKind: NumericKind,
        tsValue: ts.Expression | null,
        elementKind: NumericKind
    ): cs.Expression {
        if (
            tsValue &&
            elementKind !== NumericKind.Double &&
            (NumericKindAnalysis.isIntegerLiteral(tsValue) ||
                (isUnsignedInteger(elementKind) && NumericKindAnalysis.isNonNegativeIntegerLiteral(tsValue)))
        ) {
            const literal = Number(tsValue.getText().replace(/[()\s]/g, ''));
            if (NumericConversion._fits(literal, elementKind)) {
                NumericConversion.markLiteral(value, elementKind);
                return value;
            }
            NumericConversion.markLiteral(value, NumericKind.Int32);
            valueKind = NumericKind.Int32;
        }
        if (valueKind === elementKind || NumericConversion._isWidenedTo(value, elementKind)) {
            return value;
        }
        if (NumericConversion.isImplicitWidening(valueKind, elementKind)) {
            return NumericConversion.familyCast(value, elementKind, true);
        }
        if (elementKind === NumericKind.Float32 || elementKind === NumericKind.Double) {
            return NumericConversion.familyCast(value, elementKind, false);
        }
        if (valueKind === NumericKind.Double || valueKind === NumericKind.Float32) {
            const truncated = csf.castToPrimitive(null, cs.PrimitiveType.Long, value);
            return NumericConversion.familyCast(truncated, elementKind, false, true);
        }
        return NumericConversion.familyCast(value, elementKind, false, true);
    }

    /** Whether `expression` already is the implicit widening to `kind` (of a value converted at its slot). */
    private static _isWidenedTo(expression: cs.Expression, kind: NumericKind): boolean {
        return (
            cs.isCastExpression(expression) &&
            expression.isImplicit === true &&
            cs.isPrimitiveTypeNode(expression.type) &&
            expression.type.type === primitiveTypeOfKind(kind)
        );
    }

    private static _fits(value: number, kind: NumericKind): boolean {
        switch (kind) {
            case NumericKind.Int8:
                return value >= -128 && value <= 127;
            case NumericKind.Uint8:
                return value >= 0 && value <= 255;
            case NumericKind.Int16:
                return value >= -32768 && value <= 32767;
            case NumericKind.Uint16:
                return value >= 0 && value <= 65535;
            case NumericKind.Int32:
                return value >= -0x80000000 && value <= 0x7fffffff;
            case NumericKind.Uint32:
                return value >= 0 && value <= 0xffffffff;
            default:
                return true;
        }
    }

    private static _needsParentheses(expression: cs.Expression): boolean {
        switch (expression.nodeType) {
            case cs.SyntaxKind.BinaryExpression:
            case cs.SyntaxKind.ConditionalExpression:
            case cs.SyntaxKind.PrefixUnaryExpression:
            case cs.SyntaxKind.PostfixUnaryExpression:
            case cs.SyntaxKind.LambdaExpression:
            case cs.SyntaxKind.IsExpression:
                return true;
            default:
                return false;
        }
    }
}
