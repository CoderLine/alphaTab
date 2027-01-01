import type EmitterContextBase from '../EmitterContextBase';
import type TypeQueries from '../TypeQueries';
import * as ts from '../typescript';
import { isInt32Family, isNarrowInteger, isUnsignedInteger, NumericKind } from './NumericKind';
import { NumericTypeNodes } from './NumericTypeNodes';

/**
 * How the immediate consumer of a numeric expression uses its value. The
 * consumer is found by walking up the TypeScript parents, skipping
 * parentheses; it decides whether an integer result may stay integer or is
 * widened at that boundary.
 */
export enum NumericConsumer {
    /** Declarations, arguments, returns, conditional branches, indices, unary `-`/`+` and everything else. */
    Value = 0,
    /** Operand of `=`, `+`, `-`, `*`, `/`, `%`: the IR operators that compute on double operands. */
    DoubleOperand = 1,
    /** Operand of `&`, `|`, `^` and left operand of `<<`, `>>`. */
    BitOperand = 2,
    /** Right operand of `<<`, `>>`, `>>>`. */
    ShiftCount = 3,
    /** Left operand of `>>>`. */
    UnsignedShiftOperand = 4,
    /** Operand of `~`. */
    BitNotOperand = 5,
    /** Right-hand side of a compound bit assignment (`&=`, `|=`, `^=`, `<<=`, `>>=`, `>>>=`). */
    CompoundBitValue = 6,
    /** Operand of `==`, `!=`, `===`, `!==`, `<`, `<=`, `>`, `>=`. */
    Comparison = 7,
    /** Operand of any other binary operator (`&&`, `||`, `??`, `,`, `+=`, `-=`, `*=`, `/=`, `%=`, `??=`). */
    OtherBinary = 8
}

/**
 * Decides the numeric kind of every TypeScript expression and declaration that
 * the emitters convert between `int` and `double`.
 *
 * Three questions are answered here, and only here:
 * - {@link kindOf}: the kind an expression computes (`a | b` is `Int32`, `a >>> b` is
 *   `Uint32`, `5` is `Int32`, a `number` slot is `Double`, an enum value is `Enum`).
 * - {@link consumerOf}: how the parent expression consumes the value.
 * - {@link emittedKindOf}: the kind the emitted expression carries after the boundary
 *   at its consumer, i.e. whether an integer result stays integer or is widened to the
 *   slot type there.
 *
 * Declarations get their kind from {@link declaredKindOf}: every `number` slot is
 * `Double`, except a `for` loop counter inferred as `Int32`. Locals are resolved per
 * function: {@link declaredKindOf} on a local analyses its whole function once,
 * iterating the local kinds to a fixed point, as a counter's kind depends on the kinds
 * of its initializer and steps, which may read other counters.
 *
 * The conversion step (`NumericConversion`) reads these kinds to decide where casts
 * go; it does not inspect the IR shape to find out whether an operand is integer.
 */
export class NumericKindAnalysis {
    private readonly _context: EmitterContextBase;
    private readonly _expressionKinds = new Map<ts.Node, NumericKind>();
    private readonly _declarationKinds = new Map<ts.Declaration, NumericKind>();
    private readonly _analyzedFunctions = new Set<ts.Node>();
    private readonly _familyKinds = new Map<ts.Node, NumericKind>();
    private readonly _counterUpdates = new Map<ts.VariableDeclaration, ts.Expression[] | null>();
    private readonly _localCollectionTypes = new Map<ts.VariableDeclaration, ts.Node | null>();

    public constructor(context: EmitterContextBase) {
        this._context = context;
    }

    private get _types(): TypeQueries {
        return this._context.types;
    }

    /** The kind `expression` computes, before any conversion at its consumer. */
    public kindOf(expression: ts.Expression): NumericKind {
        let kind = this._expressionKinds.get(expression);
        if (kind === undefined) {
            kind = this._computeKind(expression);
            this._expressionKinds.set(expression, kind);
        }
        return kind;
    }

    /**
     * The kind of a value stored in `declaration` (variable, parameter, property, field,
     * or the return of a function-like declaration). Every `number` slot is `Double`.
     */
    public declaredKindOf(declaration: ts.Declaration): NumericKind {
        const known = this._declarationKinds.get(declaration);
        if (known !== undefined) {
            return known;
        }
        if (ts.isVariableDeclaration(declaration)) {
            const fn = NumericKindAnalysis._enclosingFunction(declaration);
            if (fn && !this._analyzedFunctions.has(fn)) {
                this._analyzeFunction(fn);
                const analyzed = this._declarationKinds.get(declaration);
                if (analyzed !== undefined) {
                    return analyzed;
                }
            }
        }
        const kind = this._slotKind(declaration);
        this._declarationKinds.set(declaration, kind);
        return kind;
    }

    /**
     * The family kind inferred for the local `declaration`, which has no written family type: `Int32`
     * for a `for` loop counter (SYNTAX.md), `None` for every other local.
     */
    public inferredKindOf(declaration: ts.VariableDeclaration): NumericKind {
        if (this.writtenTypeNodeOf(declaration) !== undefined) {
            return NumericKind.None;
        }
        return this.declaredKindOf(declaration) === NumericKind.Int32 ? NumericKind.Int32 : NumericKind.None;
    }

    /**
     * The numeric kind of a TypeScript type, by its type flags. This is the classification
     * the conversion builders use to pick the target of a cast: `boolean` is never
     * converted, `bigint` converts to `long`, an enum through a plain `(int)`.
     */
    public kindOfType(type: ts.Type): NumericKind {
        if ((type.flags & (ts.TypeFlags.Boolean | ts.TypeFlags.BooleanLike)) !== 0) {
            return NumericKind.Boolean;
        }
        if ((type.flags & ts.TypeFlags.BigIntLike) !== 0) {
            return NumericKind.Int64;
        }
        if ((type.flags & ts.TypeFlags.EnumLike) !== 0) {
            return NumericKind.Enum;
        }
        if ((type.flags & ts.TypeFlags.NumberLike) !== 0) {
            return NumericKind.Double;
        }
        return NumericKind.None;
    }

    /**
     * The kind of a slot whose TypeScript type is the primitive `number` or `bigint`
     * (literal types included): `Double` and `Int64`; `None` for every other type.
     */
    public static slotKindOfPrimitive(type: ts.Type): NumericKind {
        if ((type.flags & (ts.TypeFlags.BigInt | ts.TypeFlags.BigIntLiteral)) !== 0) {
            return NumericKind.Int64;
        }
        if ((type.flags & (ts.TypeFlags.Number | ts.TypeFlags.NumberLiteral)) !== 0) {
            return NumericKind.Double;
        }
        return NumericKind.None;
    }

    /** The kind of the TypeScript type at `node` (see {@link kindOfType}). */
    public kindOfNodeType(node: ts.Node): NumericKind {
        return this.kindOfType(this._types.getTypeAtLocation(node));
    }

    /**
     * Whether `expression` is an enum value used as a number. A variable declared as
     * `number` stays a number even where control flow narrowed it to enum members.
     */
    public isEnumValue(expression: ts.Expression): boolean {
        return (
            this._context.isEnum(this._types.getTypeAtLocation(expression)) &&
            !this._context.isDeclaredAsNumber(expression)
        );
    }

    /** How the parent of `expression` (parentheses skipped) consumes its value. */
    public consumerOf(expression: ts.Expression): NumericConsumer {
        const node = NumericKindAnalysis.outermostParenthesized(expression);
        const parent = node.parent;
        if (ts.isPrefixUnaryExpression(parent) && parent.operator === ts.SyntaxKind.TildeToken) {
            return NumericConsumer.BitNotOperand;
        }
        if (!ts.isBinaryExpression(parent)) {
            return NumericConsumer.Value;
        }
        const isLeft = parent.left === node;
        switch (parent.operatorToken.kind) {
            case ts.SyntaxKind.AmpersandToken:
            case ts.SyntaxKind.BarToken:
            case ts.SyntaxKind.CaretToken:
                return NumericConsumer.BitOperand;
            case ts.SyntaxKind.LessThanLessThanToken:
            case ts.SyntaxKind.GreaterThanGreaterThanToken:
                return isLeft ? NumericConsumer.BitOperand : NumericConsumer.ShiftCount;
            case ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken:
                return isLeft ? NumericConsumer.UnsignedShiftOperand : NumericConsumer.ShiftCount;
            case ts.SyntaxKind.AmpersandEqualsToken:
            case ts.SyntaxKind.BarEqualsToken:
            case ts.SyntaxKind.CaretEqualsToken:
            case ts.SyntaxKind.LessThanLessThanEqualsToken:
            case ts.SyntaxKind.GreaterThanGreaterThanEqualsToken:
            case ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken:
                // the target is read and rewritten as `x = (double)(x op value)`
                return isLeft ? NumericConsumer.DoubleOperand : NumericConsumer.CompoundBitValue;
            case ts.SyntaxKind.BarBarEqualsToken:
            case ts.SyntaxKind.AmpersandAmpersandEqualsToken:
                // rewritten as `x = x || value`, both sides visited under the assignment
                return NumericConsumer.DoubleOperand;
            case ts.SyntaxKind.EqualsToken:
            case ts.SyntaxKind.PlusToken:
            case ts.SyntaxKind.MinusToken:
            case ts.SyntaxKind.AsteriskToken:
            case ts.SyntaxKind.SlashToken:
            case ts.SyntaxKind.PercentToken:
                return NumericConsumer.DoubleOperand;
            case ts.SyntaxKind.EqualsEqualsToken:
            case ts.SyntaxKind.EqualsEqualsEqualsToken:
            case ts.SyntaxKind.ExclamationEqualsToken:
            case ts.SyntaxKind.ExclamationEqualsEqualsToken:
            case ts.SyntaxKind.LessThanToken:
            case ts.SyntaxKind.LessThanEqualsToken:
            case ts.SyntaxKind.GreaterThanToken:
            case ts.SyntaxKind.GreaterThanEqualsToken:
                return NumericConsumer.Comparison;
            case ts.SyntaxKind.InKeyword:
            case ts.SyntaxKind.InstanceOfKeyword:
            case ts.SyntaxKind.AsteriskAsteriskToken:
            case ts.SyntaxKind.AsteriskAsteriskEqualsToken:
                // lowered to calls, type tests or rejected: no binary IR consumer
                return NumericConsumer.Value;
            default:
                return NumericConsumer.OtherBinary;
        }
    }

    /**
     * The kind the emitted `expression` carries after the boundary at its consumer:
     * - a bit operation (`& | ^ << >>`) stays `Int32` where its consumer is another
     *   operator that accepts an integer (bit, shift, comparison and the remaining binary
     *   operators), and is widened to its slot type elsewhere;
     * - `>>>` stays integer (reinterpreted as `Int32`, ToInt32) only inside another bit
     *   operation, and is widened to `Double` elsewhere;
     * - `~` stays `Int32` inside bit operations, shifts and compound bit assignments, and is
     *   widened to `Double` elsewhere;
     * - every other expression keeps {@link kindOf}.
     */
    public emittedKindOf(expression: ts.Expression): NumericKind {
        const inner = NumericKindAnalysis.skipParentheses(expression);
        const kind = this.kindOf(inner);
        if (ts.isBinaryExpression(inner)) {
            const op = inner.operatorToken.kind;
            if (NumericKindAnalysis.isBitOperator(op)) {
                if (op === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken) {
                    return this.unsignedShiftStaysInteger(inner) ? NumericKind.Int32 : NumericKind.Double;
                }
                if (this.isEnumValue(inner.left) && this.isEnumValue(inner.right)) {
                    // enum flag combinations are emitted as enum operations
                    return kind;
                }
                if (this.bitResultStaysInteger(inner)) {
                    return kind;
                }
                return kind === NumericKind.Int64 ? NumericKind.Int64 : NumericKind.Double;
            }
        }
        if (ts.isPrefixUnaryExpression(inner) && inner.operator === ts.SyntaxKind.TildeToken) {
            return this.bitNotStaysInteger(inner) ? kind : NumericKind.Double;
        }
        return kind;
    }

    /**
     * Whether the emitted `operand` already is an integer computed by an operator, so an
     * integer consumer (bit operation, shift) needs no conversion. Literals and slot reads
     * are converted by the consumer (a no-op cast for an in-range integer literal).
     */
    public isIntegerOperationResult(operand: ts.Expression): boolean {
        const inner = NumericKindAnalysis.skipParentheses(operand);
        if (!ts.isBinaryExpression(inner) || !NumericKindAnalysis.isBitOperator(inner.operatorToken.kind)) {
            return false;
        }
        const kind = this.emittedKindOf(inner);
        return kind === NumericKind.Int32 || kind === NumericKind.Int64;
    }

    /** Whether the result of the bit operation `expression` (`& | ^ << >>`) stays integer at its consumer. */
    public bitResultStaysInteger(expression: ts.BinaryExpression): boolean {
        if (this.integerInFamilyContext(expression)) {
            return true;
        }
        switch (this.consumerOf(expression)) {
            case NumericConsumer.BitOperand:
            case NumericConsumer.ShiftCount:
            case NumericConsumer.UnsignedShiftOperand:
            case NumericConsumer.CompoundBitValue:
            case NumericConsumer.OtherBinary:
                return true;
            case NumericConsumer.Comparison:
                return this._isIntegerComparand(NumericKindAnalysis._otherComparand(expression));
            default:
                return false;
        }
    }

    /** Whether the result of `expression` (`a >>> b`) stays integer at its consumer. */
    public unsignedShiftStaysInteger(expression: ts.BinaryExpression): boolean {
        if (this.integerInFamilyContext(expression)) {
            return true;
        }
        switch (this.consumerOf(expression)) {
            case NumericConsumer.BitOperand:
            case NumericConsumer.ShiftCount:
            case NumericConsumer.UnsignedShiftOperand:
            case NumericConsumer.CompoundBitValue:
                return true;
            default:
                return false;
        }
    }

    /**
     * Whether the result of `expression` (`~x`) stays integer at its consumer: inside a bit
     * operation, a shift or as the value of a compound bit assignment. The consumer may
     * still apply its own integer conversion to it.
     */
    public bitNotStaysInteger(expression: ts.PrefixUnaryExpression): boolean {
        if (this.integerInFamilyContext(expression)) {
            return true;
        }
        switch (this.consumerOf(expression)) {
            case NumericConsumer.BitOperand:
            case NumericConsumer.ShiftCount:
            case NumericConsumer.UnsignedShiftOperand:
            case NumericConsumer.CompoundBitValue:
                return true;
            default:
                return false;
        }
    }

    /**
     * Whether `comparand`, the other side of a comparison with a bit-operation result, is
     * integer typed on both targets: an integer literal (optionally behind a unary
     * operator) or another bit operation. Against anything else the bit result is
     * widened, as Kotlin has no `Int == Double`.
     */
    private _isIntegerComparand(comparand: ts.Expression | null): boolean {
        if (!comparand) {
            return true;
        }
        const other = NumericKindAnalysis.skipParentheses(comparand);
        if (ts.isNumericLiteral(other) || (ts.isPrefixUnaryExpression(other) && ts.isNumericLiteral(other.operand))) {
            return true;
        }
        return ts.isBinaryExpression(other) && NumericKindAnalysis.isBitOperator(other.operatorToken.kind);
    }

    // ── Numeric family types ────────────────────────────────────────────────────

    /**
     * The kind of the emitted C#/Kotlin value of `expression` where its type derives from a numeric
     * family type: a read of a family slot (field, parameter, local, accessor, call return), a cast
     * `x as int16`, a typed-array read by an integer index, or an operator with such an operand,
     * computed with C#'s promotions (§9.4: narrow operands compute as `Int32`, `uint32` mixed with a
     * signed integer as `Int64`, `/` and `float32` arithmetic as `Double`). A typed array's `length`
     * is `Int32` where its consumer is a family slot or operand. `None` for every other expression:
     * those keep the conversions of a TypeScript `number`.
     */
    public familyKindOf(expression: ts.Expression): NumericKind {
        let kind = this._familyKinds.get(expression);
        if (kind === undefined) {
            this._familyKinds.set(expression, NumericKind.None);
            kind = this._computeFamilyKind(expression, true);
            this._familyKinds.set(expression, kind);
        }
        return kind;
    }

    /** Whether `expression` has a family kind ({@link familyKindOf}). */
    public isFamily(expression: ts.Expression): boolean {
        return this.familyKindOf(expression) !== NumericKind.None;
    }

    /**
     * The kind `expression` has as an operand next to a family operand: its family kind, `Int32`
     * for an integer literal or the integer result of a bit operation, `Uint32` for `>>>`, `Int64`
     * for a `bigint` and `Double` for everything else (a `number`, an enum widened to `number`).
     */
    public operandKind(expression: ts.Expression): NumericKind {
        const family = this.familyKindOf(expression);
        if (family !== NumericKind.None) {
            return family;
        }
        return this._plainOperandKind(expression);
    }

    private _plainOperandKind(expression: ts.Expression): NumericKind {
        const inner = NumericKindAnalysis.skipParentheses(expression);
        if (NumericKindAnalysis.isIntegerLiteral(inner)) {
            return NumericKind.Int32;
        }
        if (NumericKindAnalysis.isNonNegativeIntegerLiteral(inner)) {
            // C# types an integer literal as the first of int, uint, long that holds it
            return Number((inner as ts.NumericLiteral).text) <= 0xffffffff ? NumericKind.Uint32 : NumericKind.Int64;
        }
        switch (this.kindOf(inner)) {
            case NumericKind.Int32:
                return ts.isBinaryExpression(inner) || ts.isPrefixUnaryExpression(inner)
                    ? NumericKind.Int32
                    : NumericKind.Double;
            case NumericKind.Uint32:
                return NumericKind.Uint32;
            case NumericKind.Int64:
                return NumericKind.Int64;
            case NumericKind.None:
            case NumericKind.Boolean:
                return NumericKind.None;
            default:
                return NumericKind.Double;
        }
    }

    /**
     * The C# binary numeric promotion of two operand kinds (§9.4): `Double` if one is a `number` or
     * `float32` (whose arithmetic is computed in double), `Int64` for a `bigint` or for `uint32`
     * mixed with a signed integer, `Uint32` for `uint32` with an unsigned operand or a
     * non-negative integer literal, else `Int32`.
     */
    public promote(left: ts.Expression, right: ts.Expression): NumericKind {
        const l = this.operandKind(left);
        const r = this.operandKind(right);
        if (l === NumericKind.None || r === NumericKind.None) {
            return NumericKind.None;
        }
        if (
            l === NumericKind.Double ||
            r === NumericKind.Double ||
            l === NumericKind.Float32 ||
            r === NumericKind.Float32
        ) {
            return NumericKind.Double;
        }
        if (l === NumericKind.Int64 || r === NumericKind.Int64) {
            return NumericKind.Int64;
        }
        if (l === NumericKind.Uint32 || r === NumericKind.Uint32) {
            const other = l === NumericKind.Uint32 ? right : left;
            const otherKind = l === NumericKind.Uint32 ? r : l;
            if (isUnsignedInteger(otherKind) || NumericKindAnalysis.isNonNegativeIntegerLiteral(other)) {
                return NumericKind.Uint32;
            }
            return NumericKind.Int64;
        }
        return NumericKind.Int32;
    }

    /**
     * The kind of the slot the value of `expression` is stored into: the declared kind of the
     * variable, field or parameter it initializes, the target of an `=`, the parameter it is passed
     * to, the return type it is returned as, or the property of a contextually typed object literal.
     * A conditional branch and the right side of `??` take the slot of the whole expression.
     * `None` where the value is not stored (an operand) or the slot is unknown.
     */
    public slotKindOfConsumer(expression: ts.Expression): NumericKind {
        const node = NumericKindAnalysis.outermostParenthesized(expression);
        const parent = node.parent;
        if (
            (ts.isVariableDeclaration(parent) ||
                ts.isPropertyDeclaration(parent) ||
                ts.isParameterDeclaration(parent)) &&
            parent.initializer === node
        ) {
            return this.declaredKindOf(parent);
        }
        if (ts.isBinaryExpression(parent)) {
            if (parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.right === node) {
                return this.storageKindOf(parent.left);
            }
            if (
                parent.right === node &&
                NumericKindAnalysis._isCompoundArithmeticOperator(parent.operatorToken.kind) &&
                this.storageKindOf(parent.left) === NumericKind.Double
            ) {
                // `d += v` on a `number` target computes in double: Kotlin has no `Double + UByte`
                return NumericKind.Double;
            }
            if (parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken && parent.right === node) {
                // the default has the family type of the value it stands in for; the whole `??` is then
                // converted to its slot: `(m.get(k) ?? 0u).toInt()` for a `uint8` value in an `int32` slot
                const left = this.familyKindOf(parent.left);
                return left !== NumericKind.None ? left : this.slotKindOfConsumer(parent);
            }
            return NumericKind.None;
        }
        if (ts.isReturnStatement(parent)) {
            const fn = NumericKindAnalysis._enclosingFunction(parent);
            return fn && ts.isFunctionLike(fn) ? this.declaredKindOf(fn as ts.Declaration) : NumericKind.None;
        }
        if (ts.isArrowFunction(parent) && parent.body === node) {
            return this.declaredKindOf(parent);
        }
        if (ts.isYieldExpression(parent) && !parent.asteriskToken) {
            return this._yieldKind(parent);
        }
        if (ts.isArrayLiteralExpression(parent)) {
            return this._arrayElementKind(parent, node);
        }
        if ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.arguments) {
            const index = parent.arguments.indexOf(node);
            if (index < 0) {
                return NumericKind.None;
            }
            if (ts.isCallExpression(parent) && this.isIntegerMinMax(parent)) {
                return NumericKind.Int32;
            }
            const kind = this._parameterKind(parent, index);
            if (kind === NumericKind.None && this.isFamily(node)) {
                // a family value passed as `unknown`, `any` or a union is a JS `number`
                return NumericKind.Double;
            }
            return kind;
        }
        if (ts.isConditionalExpression(parent) && parent.condition !== node) {
            const other = parent.whenTrue === node ? parent.whenFalse : parent.whenTrue;
            if (!NumericKindAnalysis.isIntegerLiteral(other) && this.operandKind(other) === NumericKind.Double) {
                // `c ? 0 : d` with a `number` `d` computes a double, as in C#
                return NumericKind.Double;
            }
            return this.slotKindOfConsumer(parent);
        }
        if (
            ts.isElementAccessExpression(parent) &&
            parent.argumentExpression === node &&
            this.typedArrayElementKind(parent.expression) !== NumericKind.None &&
            this.isIntIndex(node)
        ) {
            // the `int` index of `GetAt`/`SetAt`
            return NumericKind.Int32;
        }
        if (ts.isPropertyAssignment(parent) && parent.initializer === node) {
            const contextual = this._types.getContextualType(parent.parent as ts.Expression);
            const property =
                contextual && ts.isIdentifier(parent.name)
                    ? this._types.getPropertyOfType(contextual, parent.name.text)
                    : undefined;
            const declaration = this._types.getValueDeclaration(property);
            return declaration ? this.declaredKindOf(declaration) : NumericKind.None;
        }
        return NumericKind.None;
    }

    /**
     * The kind of the element `element` of the array literal `array`: the family element type written
     * in the array's slot (`int32[]`), else the kind of the element's contextual type.
     */
    private _arrayElementKind(array: ts.ArrayLiteralExpression, element: ts.Expression): NumericKind {
        const tupleElement = this.writtenTupleElementTypeNode(array, array.elements.indexOf(element));
        const writtenTupleElement = NumericTypeNodes.kindOf(this._types, tupleElement);
        if (writtenTupleElement !== NumericKind.None) {
            return writtenTupleElement;
        }
        const slotType = this.slotTypeNodeOfConsumer(array);
        const written = NumericTypeNodes.kindOf(this._types, NumericTypeNodes.typeArgumentNodes(slotType)?.[0]);
        if (written !== NumericKind.None) {
            return written;
        }
        const contextual = this._types.getContextualType(element);
        return contextual ? this.kindOfType(this._types.getNonNullableType(contextual)) : NumericKind.None;
    }

    /**
     * The kind of the values `yieldExpression` yields: the family type argument written in its
     * generator's return type (`Generator<int32>`), else the kind of the yielded type.
     */
    private _yieldKind(yieldExpression: ts.YieldExpression): NumericKind {
        const written = NumericTypeNodes.kindOf(this._types, this._writtenYieldType(yieldExpression));
        if (written !== NumericKind.None) {
            return written;
        }
        const contextual = yieldExpression.expression
            ? this._types.getContextualType(yieldExpression.expression)
            : undefined;
        return contextual ? this.kindOfType(this._types.getNonNullableType(contextual)) : NumericKind.None;
    }

    /** The type argument written in the return type of the generator `yieldExpression` belongs to. */
    private _writtenYieldType(yieldExpression: ts.YieldExpression): ts.Node | undefined {
        const fn = NumericKindAnalysis._enclosingFunction(yieldExpression);
        return fn && ts.isFunctionLike(fn)
            ? NumericTypeNodes.typeArgumentNodes(this.writtenTypeNodeOf(fn as ts.Declaration))?.[0]
            : undefined;
    }

    /**
     * The written type of the slot the value of `expression` is stored into (see
     * {@link slotKindOfConsumer}), for values whose emitted type follows their slot, such as the
     * array literal `[]` of a field `counts: int32[]`.
     */
    public slotTypeNodeOfConsumer(expression: ts.Expression): ts.Node | undefined {
        const node = NumericKindAnalysis.outermostParenthesized(expression);
        const parent = node.parent;
        if (
            (ts.isVariableDeclaration(parent) ||
                ts.isPropertyDeclaration(parent) ||
                ts.isParameterDeclaration(parent)) &&
            parent.initializer === node
        ) {
            return this.writtenTypeNodeOf(parent);
        }
        if (
            ts.isBinaryExpression(parent) &&
            parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            parent.right === node
        ) {
            const declaration = this._types.getValueDeclaration(this._types.getSymbolAtLocation(parent.left));
            return declaration ? this.writtenTypeNodeOf(declaration) : undefined;
        }
        if (ts.isReturnStatement(parent)) {
            const fn = NumericKindAnalysis._enclosingFunction(parent);
            return fn && ts.isFunctionLike(fn) ? this.writtenTypeNodeOf(fn as ts.Declaration) : undefined;
        }
        if (ts.isYieldExpression(parent) && !parent.asteriskToken) {
            return this._writtenYieldType(parent);
        }
        if ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.arguments) {
            const written = this._writtenParameterType(parent, parent.arguments.indexOf(node));
            return NumericTypeNodes.containsFamilyType(this._types, written) ? written : undefined;
        }
        return undefined;
    }

    /**
     * The written type of the parameter that receives argument `index` of `call` (the element type
     * of a rest parameter), with the type parameters written at the call put in
     * ({@link _substituteTypeParameters}).
     */
    private _writtenParameterType(call: ts.CallExpression | ts.NewExpression, index: number): ts.Node | undefined {
        const declaration = this._types.getSignatureDeclaration(this._types.getResolvedSignature(call));
        if (index < 0 || !declaration || ts.isJSDocSignature(declaration)) {
            return undefined;
        }
        let parameter: ts.ParameterDeclaration | undefined = declaration.parameters[index];
        if (!parameter) {
            const last = declaration.parameters[declaration.parameters.length - 1];
            parameter = last?.dotDotDotToken ? last : undefined;
        }
        let typeNode: ts.Node | undefined = parameter ? this.writtenTypeNodeOf(parameter) : undefined;
        if (parameter?.dotDotDotToken) {
            typeNode = NumericTypeNodes.typeArgumentNodes(typeNode)?.[0];
        }
        return typeNode ? this._substituteTypeParameters(typeNode, call, declaration) : undefined;
    }

    /**
     * The written type of element `index` of the tuple literal `tuple` (`[1, 'a']`), from the written
     * tuple type of its slot, or from the written element type of the array literal it is an element
     * of (`new Map<int32, string>([[1, 'a']])`); `undefined` where no tuple type is written.
     */
    public writtenTupleElementTypeNode(tuple: ts.ArrayLiteralExpression, index: number): ts.Node | undefined {
        const node = NumericKindAnalysis.outermostParenthesized(tuple);
        let tupleType = ts.isArrayLiteralExpression(node.parent)
            ? NumericTypeNodes.typeArgumentNodes(this.slotTypeNodeOfConsumer(node.parent))?.[0]
            : this.slotTypeNodeOfConsumer(tuple);
        tupleType = NumericTypeNodes.withoutNullable(tupleType);
        while (tupleType && ts.isTypeOperatorNode(tupleType) && tupleType.operator === ts.SyntaxKind.ReadonlyKeyword) {
            tupleType = NumericTypeNodes.withoutNullable(tupleType.type);
        }
        return tupleType && ts.isTupleTypeNode(tupleType)
            ? NumericTypeNodes.typeArgumentNodes(tupleType)?.[index]
            : undefined;
    }

    /** The kind stored by an assignment to `target`: its family kind, else the kind of its declared type. */
    public storageKindOf(target: ts.Expression): NumericKind {
        const family = this.familyKindOf(target);
        if (family !== NumericKind.None) {
            return family;
        }
        return this._storageKind(target);
    }

    /**
     * Whether the integer result of `expression` (a bit operation, `>>>` or `~`) is consumed as a
     * family integer, so it stays integer instead of being widened to `double`: it has a family
     * operand, its slot is a family integer, or it is an operand of an arithmetic or comparison
     * whose other operand is a family value.
     */
    public integerInFamilyContext(expression: ts.Expression): boolean {
        if (this._hasFamilyOperand(expression)) {
            return true;
        }
        const node = NumericKindAnalysis.outermostParenthesized(expression);
        const parent = node.parent;
        if (ts.isBinaryExpression(parent)) {
            const op = parent.operatorToken.kind;
            if (NumericKindAnalysis._isArithmeticOperator(op) || NumericKindAnalysis._isComparisonOperator(op)) {
                const other = parent.left === node ? parent.right : parent.left;
                const otherKind = this._structuralFamilyKind(other);
                if (otherKind === NumericKind.None) {
                    return false;
                }
                const promoted = NumericKindAnalysis._isComparisonOperator(op) ? otherKind : this.familyKindOf(parent);
                return isInt32Family(promoted) || promoted === NumericKind.Int64;
            }
            if (op === ts.SyntaxKind.EqualsToken && parent.right === node) {
                return isInt32Family(this.storageKindOf(parent.left));
            }
            return false;
        }
        if (ts.isAsExpression(parent)) {
            return isInt32Family(NumericTypeNodes.kindOf(this._types, parent.type));
        }
        return isInt32Family(this.slotKindOfConsumer(expression));
    }

    /**
     * Whether `expression` is integral in JavaScript, so `expression as int32` does not change its
     * value (§9.10 C2): an integer family value or literal, a bit operation, `>>>`, `~`, and the
     * results of `Math.floor/ceil/round/trunc/imul/clz32`.
     */
    public isIntegral(expression: ts.Expression): boolean {
        const inner = NumericKindAnalysis.skipParentheses(expression);
        const family = this.familyKindOf(inner);
        if (family !== NumericKind.None) {
            return isInt32Family(family) || family === NumericKind.Int64;
        }
        if (NumericKindAnalysis.isIntegerLiteral(inner)) {
            return true;
        }
        if (ts.isPrefixUnaryExpression(inner) && inner.operator === ts.SyntaxKind.MinusToken) {
            return this.isIntegral(inner.operand);
        }
        if (ts.isConditionalExpression(inner)) {
            return this.isIntegral(inner.whenTrue) && this.isIntegral(inner.whenFalse);
        }
        const plain = this._plainOperandKind(inner);
        if (plain === NumericKind.Int32 || plain === NumericKind.Uint32 || plain === NumericKind.Int64) {
            return true;
        }
        return NumericKindAnalysis._isMathCall(inner, NumericKindAnalysis._integralMathFunctions);
    }

    /**
     * Whether `call` is `Math.min(a, b)` or `Math.max(a, b)` of two `int32` operands (§3.0), each an
     * `int32` or narrow integer value or an integer literal and at least one a family value, whose
     * result is used as an integer ({@link _isConsumedAsInteger}). It computes in `int`
     * (`System.Math.Min` / `minOf`), exact as in JavaScript; elsewhere the double function stays.
     */
    public isIntegerMinMax(call: ts.CallExpression): boolean {
        return this._hasIntegerMinMaxOperands(call) && this._isConsumedAsInteger(call);
    }

    /**
     * Whether `expression` is `Math.min`/`Math.max` of two operands that are `int32` or narrow integer
     * values, integer literals or such calls themselves (`Math.min(Math.max(b, 0), 10)`), at least one
     * of them not a literal.
     */
    private _hasIntegerMinMaxOperands(expression: ts.Expression): boolean {
        const call = NumericKindAnalysis.skipParentheses(expression);
        if (
            !ts.isCallExpression(call) ||
            !NumericKindAnalysis._isMathCall(call, NumericKindAnalysis._minMaxFunctions) ||
            call.arguments.length !== 2
        ) {
            return false;
        }
        let hasFamilyOperand = false;
        for (const argument of call.arguments) {
            const kind = this._hasIntegerMinMaxOperands(argument)
                ? NumericKind.Int32
                : this._structuralFamilyKind(argument);
            if (kind === NumericKind.Int32 || isNarrowInteger(kind)) {
                hasFamilyOperand = true;
            } else if (kind !== NumericKind.None || !NumericKindAnalysis.isIntegerLiteral(argument)) {
                return false;
            }
        }
        return hasFamilyOperand;
    }

    /**
     * Whether the value of `expression` is used as an `int32`: stored into an `int32`-family slot,
     * an operand of a bit operation, or of an arithmetic or comparison with an `int32`-family operand.
     */
    private _isConsumedAsInteger(expression: ts.Expression): boolean {
        const node = NumericKindAnalysis.outermostParenthesized(expression);
        const parent = node.parent;
        if (ts.isCallExpression(parent) && parent.arguments.includes(node) && this._hasIntegerMinMaxOperands(parent)) {
            return this._isConsumedAsInteger(parent);
        }
        if (ts.isBinaryExpression(parent)) {
            const op = parent.operatorToken.kind;
            if (NumericKindAnalysis.isBitOperator(op)) {
                return true;
            }
            if (NumericKindAnalysis._isArithmeticOperator(op) || NumericKindAnalysis._isComparisonOperator(op)) {
                const other = this._structuralFamilyKind(parent.left === node ? parent.right : parent.left);
                return other === NumericKind.Int32 || isNarrowInteger(other);
            }
        }
        const slot = this.slotKindOfConsumer(expression);
        return slot === NumericKind.Int32 || isNarrowInteger(slot);
    }

    /**
     * Whether `expression as float32` keeps the value JavaScript has (§9.10 C3): `Math.fround(…)`, a
     * `float32` value and the 8- and 16-bit integer values, which a float holds exactly.
     */
    public isFloat32Exact(expression: ts.Expression): boolean {
        const inner = NumericKindAnalysis.skipParentheses(expression);
        const family = this.familyKindOf(inner);
        if (family === NumericKind.Float32 || isNarrowInteger(family)) {
            return true;
        }
        return NumericKindAnalysis._isMathCall(inner, NumericKindAnalysis._froundFunction);
    }

    /**
     * The family kind of the elements of the typed array `expression` evaluates to (`Int16Array`:
     * `Int16`, `Float32Array`: `Float32`, `Float64Array`: `Double`, ...); `None` if it is no typed array.
     */
    public typedArrayElementKind(expression: ts.Expression): NumericKind {
        const type = this._types.getNonNullableType(this._types.getTypeAtLocation(expression));
        const name = this._types.getSymbolOfType(type)?.name;
        return (name ? NumericKindAnalysis._typedArrayElementKinds.get(name) : undefined) ?? NumericKind.None;
    }

    /**
     * Whether `index` is a family integer that indexes without a conversion: `int32` and the
     * narrow types, which C# and Kotlin widen to `int` (a `uint32` index keeps the `(int)` cast).
     */
    public isIntIndex(index: ts.Expression): boolean {
        const kind = this.familyKindOf(index);
        return kind === NumericKind.Int32 || isNarrowInteger(kind);
    }

    /**
     * Whether `expression` (`arr.length`) is the length of a typed array consumed as a family
     * integer: emitted as the `int` length (`IntLength` / `intLength`).
     */
    public isTypedArrayIntLength(expression: ts.PropertyAccessExpression): boolean {
        return this.familyKindOf(expression) === NumericKind.Int32 && this._isTypedArrayLength(expression);
    }

    /**
     * Whether `expression` (`arr.length`, `text.length`) is the length of an array or string stored
     * into an `int32` slot: the C# `Count`/`Length` is an `int` already, Kotlin converts its
     * `Double` length (`length.toInt()`) and a string's `Int` length stays as is.
     */
    public isArrayOrStringIntLength(expression: ts.PropertyAccessExpression): boolean {
        return this._isArrayOrStringLength(expression) && this.familyKindOf(expression) === NumericKind.Int32;
    }

    private _isArrayOrStringLength(expression: ts.Expression): boolean {
        if (!ts.isPropertyAccessExpression(expression) || expression.name.text !== 'length') {
            return false;
        }
        const type = this._types.getNonNullableType(this._types.getTypeAtLocation(expression.expression));
        return (type.flags & ts.TypeFlags.StringLike) !== 0 || this._types.isArrayType(type);
    }

    private _isTypedArrayLength(expression: ts.Expression): boolean {
        return (
            ts.isPropertyAccessExpression(expression) &&
            expression.name.text === 'length' &&
            this.typedArrayElementKind(expression.expression) !== NumericKind.None
        );
    }

    /** Whether an operand of `expression` (operator, cast or call) has a family kind of its own. */
    private _hasFamilyOperand(expression: ts.Expression): boolean {
        return this._structuralFamilyKind(expression) !== NumericKind.None;
    }

    /** {@link familyKindOf} without the consumer-dependent `length` of typed arrays, arrays and strings. */
    private _structuralFamilyKind(expression: ts.Expression): NumericKind {
        const inner = NumericKindAnalysis.skipParentheses(expression);
        if (this._isTypedArrayLength(inner) || this._isArrayOrStringLength(inner)) {
            return NumericKind.None;
        }
        return this.familyKindOf(inner);
    }

    private _computeFamilyKind(expression: ts.Expression, withLength: boolean): NumericKind {
        if (ts.isParenthesizedExpression(expression) || ts.isNonNullExpression(expression)) {
            return this.familyKindOf(expression.expression);
        }
        if (ts.isAsExpression(expression) || ts.isTypeAssertion(expression)) {
            return NumericTypeNodes.kindOf(this._types, expression.type);
        }
        if (ts.isIdentifier(expression) || ts.isPropertyAccessExpression(expression)) {
            if (withLength && this._isTypedArrayLength(expression)) {
                return this._lengthInFamilyContext(expression) ? NumericKind.Int32 : NumericKind.None;
            }
            if (withLength && this._isArrayOrStringLength(expression)) {
                return this.slotKindOfConsumer(expression) === NumericKind.Int32 ? NumericKind.Int32 : NumericKind.None;
            }
            return this._declaredFamilyKindOfSymbol(this._types.getSymbolAtLocation(expression));
        }
        if (ts.isElementAccessExpression(expression)) {
            const elementKind = this.typedArrayElementKind(expression.expression);
            if (elementKind !== NumericKind.None) {
                return this.isIntIndex(expression.argumentExpression) && elementKind !== NumericKind.Double
                    ? elementKind
                    : NumericKind.None;
            }
            return NumericTypeNodes.kindOf(this._types, this._writtenTypeArgument(expression.expression, 0));
        }
        if (ts.isCallExpression(expression)) {
            return this._callFamilyKind(expression);
        }
        if (ts.isPrefixUnaryExpression(expression)) {
            const operand = this.familyKindOf(expression.operand);
            if (operand === NumericKind.None) {
                return NumericKind.None;
            }
            switch (expression.operator) {
                case ts.SyntaxKind.PlusPlusToken:
                case ts.SyntaxKind.MinusMinusToken:
                    return operand;
                case ts.SyntaxKind.TildeToken:
                    return NumericKind.Int32;
                case ts.SyntaxKind.MinusToken:
                    if (operand === NumericKind.Uint32) {
                        return NumericKind.Int64;
                    }
                    return isNarrowInteger(operand) ? NumericKind.Int32 : operand;
                case ts.SyntaxKind.PlusToken:
                    return isNarrowInteger(operand) ? NumericKind.Int32 : operand;
                default:
                    return NumericKind.None;
            }
        }
        if (ts.isPostfixUnaryExpression(expression)) {
            return this.familyKindOf(expression.operand);
        }
        if (ts.isBinaryExpression(expression)) {
            return this._binaryFamilyKind(expression);
        }
        if (ts.isConditionalExpression(expression)) {
            const t = this.familyKindOf(expression.whenTrue);
            const f = this.familyKindOf(expression.whenFalse);
            if (t === NumericKind.None && f === NumericKind.None) {
                return NumericKind.None;
            }
            if (t === f) {
                return t;
            }
            if (t !== NumericKind.None && NumericKindAnalysis.isIntegerLiteral(expression.whenFalse)) {
                return t;
            }
            if (f !== NumericKind.None && NumericKindAnalysis.isIntegerLiteral(expression.whenTrue)) {
                return f;
            }
            return this.promote(expression.whenTrue, expression.whenFalse);
        }
        return NumericKind.None;
    }

    private _binaryFamilyKind(expression: ts.BinaryExpression): NumericKind {
        const op = expression.operatorToken.kind;
        if (NumericKindAnalysis.isAssignmentOperator(op)) {
            return this.familyKindOf(expression.left);
        }
        if (op === ts.SyntaxKind.CommaToken) {
            return this.familyKindOf(expression.right);
        }
        if (op === ts.SyntaxKind.QuestionQuestionToken) {
            return this.familyKindOf(expression.left);
        }
        const leftFamily = this._structuralFamilyKind(expression.left) !== NumericKind.None;
        const rightFamily = this._structuralFamilyKind(expression.right) !== NumericKind.None;
        if (NumericKindAnalysis.isBitOperator(op)) {
            if (!leftFamily && !rightFamily) {
                return NumericKind.None;
            }
            return op === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken ? NumericKind.Uint32 : NumericKind.Int32;
        }
        if (!NumericKindAnalysis._isArithmeticOperator(op) || (!leftFamily && !rightFamily)) {
            return NumericKind.None;
        }
        if (this._isStringOperand(expression.left) || this._isStringOperand(expression.right)) {
            return NumericKind.None;
        }
        const promoted = this.promote(expression.left, expression.right);
        if (op === ts.SyntaxKind.SlashToken) {
            return promoted === NumericKind.None ? NumericKind.None : NumericKind.Double;
        }
        if (
            op === ts.SyntaxKind.PercentToken &&
            promoted !== NumericKind.Double &&
            !NumericKindAnalysis._isNonZeroIntegerLiteral(expression.right) &&
            !this._isCastToInteger(expression)
        ) {
            return promoted === NumericKind.None ? NumericKind.None : NumericKind.Double;
        }
        return promoted;
    }

    /** Whether the value is used as `(…) as int32`, which has neither the `-0` nor the `NaN` of `a % b`. */
    private _isCastToInteger(expression: ts.Expression): boolean {
        const parent = NumericKindAnalysis.outermostParenthesized(expression).parent;
        return ts.isAsExpression(parent) && NumericTypeNodes.kindOf(this._types, parent.type) === NumericKind.Int32;
    }

    /** A typed array's `length` is an `int` where its consumer computes with family integers. */
    private _lengthInFamilyContext(expression: ts.Expression): boolean {
        const node = NumericKindAnalysis.outermostParenthesized(expression);
        const parent = node.parent;
        if (ts.isBinaryExpression(parent)) {
            const op = parent.operatorToken.kind;
            if (NumericKindAnalysis._isArithmeticOperator(op) || NumericKindAnalysis._isComparisonOperator(op)) {
                const other = parent.left === node ? parent.right : parent.left;
                const kind = this._structuralFamilyKind(other);
                return kind === NumericKind.Int32 || isNarrowInteger(kind);
            }
        }
        const slot = this.slotKindOfConsumer(expression);
        return slot === NumericKind.Int32;
    }

    private _callFamilyKind(expression: ts.CallExpression): NumericKind {
        if (this.isIntegerMinMax(expression)) {
            return NumericKind.Int32;
        }
        if (
            ts.isPropertyAccessExpression(expression.expression) &&
            expression.expression.name.text === 'get' &&
            expression.arguments.length === 1
        ) {
            const receiverType = this._types.getNonNullableType(
                this._types.getTypeAtLocation(expression.expression.expression)
            );
            if (this._types.getSymbolOfType(receiverType)?.name === 'Map') {
                return NumericTypeNodes.kindOf(
                    this._types,
                    this._writtenTypeArgument(expression.expression.expression, 1)
                );
            }
        }
        const signature = this._types.getResolvedSignature(expression);
        const declaration = this._types.getSignatureDeclaration(signature);
        if (!declaration || ts.isJSDocSignature(declaration)) {
            return NumericKind.None;
        }
        const returnType = this.writtenTypeNodeOf(declaration);
        return (
            this._writtenArgumentKind(expression, returnType, declaration) ||
            NumericTypeNodes.kindOf(this._types, returnType)
        );
    }

    /**
     * The kind of the parameter that receives argument `index` of `call`: its written family type
     * (the element type of a rest parameter), the family type argument of the receiver for a
     * parameter typed by a type parameter of the receiver's type (`Array<int32>.push(x: T)`), and
     * otherwise the kind of the parameter's type at the call (`Double` for a `number`).
     */
    private _parameterKind(call: ts.CallExpression | ts.NewExpression, index: number): NumericKind {
        const signature = this._types.getResolvedSignature(call);
        const declaration = this._types.getSignatureDeclaration(signature);
        if (!declaration || ts.isJSDocSignature(declaration)) {
            return NumericKind.None;
        }
        let parameter: ts.ParameterDeclaration | undefined = declaration.parameters[index];
        if (!parameter) {
            const last = declaration.parameters[declaration.parameters.length - 1];
            parameter = last?.dotDotDotToken ? last : undefined;
        }
        if (!parameter) {
            return NumericKind.None;
        }
        let typeNode: ts.Node | undefined = this.writtenTypeNodeOf(parameter);
        if (parameter.dotDotDotToken) {
            typeNode = NumericTypeNodes.typeArgumentNodes(typeNode)?.[0];
        }
        const written = NumericTypeNodes.kindOf(this._types, typeNode);
        if (written !== NumericKind.None) {
            return written;
        }
        const receiverArgument = this._receiverTypeArgumentKind(call, typeNode);
        if (receiverArgument !== NumericKind.None) {
            return receiverArgument;
        }
        const callArgument = this._writtenArgumentKind(call, typeNode, declaration);
        if (callArgument !== NumericKind.None) {
            return callArgument;
        }
        if (!parameter.dotDotDotToken && !this._isTypeParameterReference(typeNode)) {
            return this.declaredKindOf(parameter);
        }
        const argument = call.arguments?.[index];
        const contextual = argument ? this._types.getContextualType(argument) : undefined;
        return contextual ? this.kindOfType(contextual) : NumericKind.None;
    }

    /** The kind written for the type parameter `typeNode` at the call: `fill<int16>(...)`. */
    private _writtenArgumentKind(
        call: ts.CallExpression | ts.NewExpression,
        typeNode: ts.Node | undefined,
        signature: ts.SignatureDeclaration
    ): NumericKind {
        return call.typeArguments && typeNode && this._isTypeParameterReference(typeNode)
            ? NumericTypeNodes.kindOf(
                  this._types,
                  this._writtenTypeParameter(typeNode as ts.TypeReferenceNode, call, signature)
              )
            : NumericKind.None;
    }

    /**
     * Whether `expression` is an argument whose parameter has no numeric type on the targets: a type
     * parameter of the called function (inferred from the argument in C#), `unknown`, `any` or a
     * union. A family value passed there is converted explicitly, so that it arrives as the `double`
     * a JS `number` is.
     */
    public isUntypedNumberArgument(expression: ts.Expression): boolean {
        const node = NumericKindAnalysis.outermostParenthesized(expression);
        const call = node.parent;
        if (!(ts.isCallExpression(call) || ts.isNewExpression(call)) || !call.arguments) {
            return false;
        }
        const index = call.arguments.indexOf(node);
        const declaration = this._types.getSignatureDeclaration(this._types.getResolvedSignature(call));
        if (index < 0 || !declaration || ts.isJSDocSignature(declaration)) {
            return false;
        }
        let parameter: ts.ParameterDeclaration | undefined = declaration.parameters[index];
        if (!parameter) {
            const last = declaration.parameters[declaration.parameters.length - 1];
            parameter = last?.dotDotDotToken ? last : undefined;
        }
        if (!parameter) {
            return false;
        }
        let typeNode: ts.Node | undefined = this.writtenTypeNodeOf(parameter);
        if (parameter.dotDotDotToken) {
            typeNode = NumericTypeNodes.typeArgumentNodes(typeNode)?.[0];
        }
        if (!typeNode || NumericTypeNodes.kindOf(this._types, typeNode) !== NumericKind.None) {
            return false;
        }
        if (this._isTypeParameterReference(typeNode)) {
            if (this._writtenArgumentKind(call, typeNode, declaration) !== NumericKind.None) {
                return false;
            }
            const symbol = this._types.getSymbolAtLocation((typeNode as ts.TypeReferenceNode).typeName);
            const owner = this._types.getDeclarations(symbol)?.find(ts.isTypeParameterDeclaration)?.parent;
            return !!owner && ts.isFunctionLike(owner);
        }
        const type = this._types.getTypeFromTypeNode(typeNode as ts.TypeNode);
        return this.kindOfType(this._types.getNonNullableType(type)) === NumericKind.None;
    }

    /** For a parameter typed `T` of the receiver's generic type, the family kind of the receiver's written `T`. */
    private _receiverTypeArgumentKind(
        call: ts.CallExpression | ts.NewExpression,
        typeNode: ts.Node | undefined
    ): NumericKind {
        if (!typeNode || !ts.isTypeReferenceNode(typeNode) || !ts.isIdentifier(typeNode.typeName)) {
            return NumericKind.None;
        }
        if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) {
            return NumericKind.None;
        }
        const symbol = this._types.getSymbolAtLocation(typeNode.typeName);
        const typeParameter = this._types.getDeclarations(symbol)?.find(ts.isTypeParameterDeclaration);
        const owner = typeParameter?.parent;
        if (!typeParameter || !owner || !(ts.isInterfaceDeclaration(owner) || ts.isClassDeclaration(owner))) {
            return NumericKind.None;
        }
        const position = owner.typeParameters?.indexOf(typeParameter) ?? -1;
        if (position < 0) {
            return NumericKind.None;
        }
        return NumericTypeNodes.kindOf(this._types, this._writtenTypeArgument(call.expression.expression, position));
    }

    private _isTypeParameterReference(typeNode: ts.Node | undefined): boolean {
        if (!typeNode || !ts.isTypeReferenceNode(typeNode) || !ts.isIdentifier(typeNode.typeName)) {
            return false;
        }
        const symbol = this._types.getSymbolAtLocation(typeNode.typeName);
        return !!symbol && (symbol.flags & ts.SymbolFlags.TypeParameter) !== 0;
    }

    private _declaredFamilyKindOfSymbol(symbol: ts.Symbol | undefined): NumericKind {
        if (!symbol) {
            return NumericKind.None;
        }
        const declaration =
            this._types.getValueDeclaration(symbol) ??
            this._types
                .getDeclarations(symbol)
                ?.find(d => ts.isGetAccessorDeclaration(d) || ts.isSetAccessorDeclaration(d));
        if (!declaration) {
            return NumericKind.None;
        }
        if (ts.isGetAccessorDeclaration(declaration) || ts.isSetAccessorDeclaration(declaration)) {
            const getter =
                this._types.getDeclarations(symbol)?.find(d => ts.isGetAccessorDeclaration(d)) ?? declaration;
            return NumericTypeNodes.kindOf(this._types, this.writtenTypeNodeOf(getter));
        }
        if (!NumericKindAnalysis._isSlotDeclaration(declaration) && !ts.isBindingElement(declaration)) {
            return NumericKind.None;
        }
        const kind = this.declaredKindOf(declaration);
        return isInt32Family(kind) || kind === NumericKind.Float32 ? kind : NumericKind.None;
    }

    /**
     * The written type of `declaration`'s value ({@link NumericTypeNodes.declaredTypeNode}); for a
     * parameter or return of an unannotated callback, the type written in its contextual signature
     * (`(x: int32) => void`), and for a `for…of` variable, the element type of the iterated array.
     */
    public writtenTypeNodeOf(declaration: ts.Declaration): ts.Node | undefined {
        const written = NumericTypeNodes.declaredTypeNode(declaration);
        if (written) {
            return written;
        }
        if (
            ts.isParameterDeclaration(declaration) &&
            (ts.isArrowFunction(declaration.parent) || ts.isFunctionExpression(declaration.parent))
        ) {
            const signature = this._contextualSignature(declaration.parent);
            const index = declaration.parent.parameters.indexOf(declaration);
            const contextual = this._types.getValueDeclaration(this._types.getSignatureParameters(signature)?.[index]);
            return contextual && ts.isParameterDeclaration(contextual) ? contextual.type : undefined;
        }
        if (ts.isArrowFunction(declaration) || ts.isFunctionExpression(declaration)) {
            const contextual = this._types.getSignatureDeclaration(this._contextualSignature(declaration));
            return contextual && !ts.isJSDocSignature(contextual) ? contextual.type : undefined;
        }
        if (
            ts.isVariableDeclaration(declaration) &&
            ts.isVariableDeclarationList(declaration.parent) &&
            ts.isForOfStatement(declaration.parent.parent)
        ) {
            return this._writtenTypeArgument(declaration.parent.parent.expression, 0);
        }
        if (ts.isVariableDeclaration(declaration) && declaration.initializer) {
            return this._writtenCollectionTypeOfLocal(declaration);
        }
        return undefined;
    }

    /**
     * For an unannotated local, the written generic type of the collection it is initialized with
     * (`new Array<int32>(n)`, `ints.slice()`, `ints.map((x: int32): int32 => …)`), if a type argument
     * names a family type. Scalar locals and collections of `number` have none: they stay `number`.
     */
    private _writtenCollectionTypeOfLocal(declaration: ts.VariableDeclaration): ts.Node | undefined {
        if (this._localCollectionTypes.has(declaration)) {
            return this._localCollectionTypes.get(declaration) ?? undefined;
        }
        this._localCollectionTypes.set(declaration, null);
        const written = this._writtenTypeOfValue(declaration.initializer!);
        const result = this._hasFamilyTypeArgument(written) ? written : undefined;
        this._localCollectionTypes.set(declaration, result ?? null);
        return result;
    }

    private _hasFamilyTypeArgument(typeNode: ts.Node | undefined): boolean {
        const typeArguments = NumericTypeNodes.typeArgumentNodes(typeNode);
        return !!typeArguments && typeArguments.some(a => NumericTypeNodes.containsFamilyType(this._types, a));
    }

    /**
     * The written type of the value `expression` evaluates to: the written type of a referenced
     * declaration, the type arguments of `new C<…>(…)`, and the written return type of a call with
     * the type parameters of the receiver (`T` of `Array<T>.slice(): T[]`) and of the method (`U` of
     * `map<U>(cb: (v: T) => U): U[]`, from the callback's written return type) put in. The nodes
     * built for a substitution are synthetic; only their written type arguments are read.
     */
    private _writtenTypeOfValue(expression: ts.Expression): ts.Node | undefined {
        let inner = NumericKindAnalysis.skipParentheses(expression);
        while (ts.isNonNullExpression(inner)) {
            inner = NumericKindAnalysis.skipParentheses(inner.expression);
        }
        if (ts.isIdentifier(inner) || ts.isPropertyAccessExpression(inner)) {
            const declaration = this._types.getValueDeclaration(this._types.getSymbolAtLocation(inner));
            return declaration ? this.writtenTypeNodeOf(declaration) : undefined;
        }
        if (ts.isNewExpression(inner)) {
            return inner.typeArguments && ts.isIdentifier(inner.expression)
                ? ts.factory.createTypeReferenceNode(inner.expression, inner.typeArguments)
                : undefined;
        }
        if (ts.isCallExpression(inner)) {
            const declaration = this._types.getSignatureDeclaration(this._types.getResolvedSignature(inner));
            if (!declaration || ts.isJSDocSignature(declaration)) {
                return undefined;
            }
            const returnType = NumericTypeNodes.withoutNullable(NumericTypeNodes.declaredTypeNode(declaration));
            return returnType ? this._substituteTypeParameters(returnType, inner, declaration) : undefined;
        }
        return undefined;
    }

    /**
     * `typeNode` (a written type in the declaration of the signature `call` resolved to) with each
     * type parameter replaced by its written type at `call` ({@link _writtenTypeParameter}); the
     * node itself if nothing was replaced.
     */
    private _substituteTypeParameters(
        typeNode: ts.Node,
        call: ts.CallExpression | ts.NewExpression,
        signature: ts.SignatureDeclaration
    ): ts.Node {
        const substitute = (node: ts.TypeNode): ts.TypeNode =>
            this._substituteTypeParameters(node, call, signature) as ts.TypeNode;
        if (ts.isParenthesizedTypeNode(typeNode)) {
            return substitute(typeNode.type);
        }
        if (ts.isTypeOperatorNode(typeNode) && typeNode.operator === ts.SyntaxKind.ReadonlyKeyword) {
            return substitute(typeNode.type);
        }
        if (ts.isUnionTypeNode(typeNode)) {
            const inner = NumericTypeNodes.withoutNullable(typeNode);
            return inner && inner !== typeNode ? this._substituteTypeParameters(inner, call, signature) : typeNode;
        }
        if (ts.isArrayTypeNode(typeNode)) {
            const element = substitute(typeNode.elementType);
            return element === typeNode.elementType ? typeNode : ts.factory.createArrayTypeNode(element);
        }
        if (ts.isTupleTypeNode(typeNode)) {
            const elements = typeNode.elements.map(e => (ts.isNamedTupleMember(e) ? e.type : e));
            const substituted = elements.map(substitute);
            return substituted.every((e, i) => e === typeNode.elements[i])
                ? typeNode
                : ts.factory.createTupleTypeNode(substituted);
        }
        if (ts.isTypeReferenceNode(typeNode)) {
            if (this._isTypeParameterReference(typeNode)) {
                return this._writtenTypeParameter(typeNode, call, signature) ?? typeNode;
            }
            if (typeNode.typeArguments) {
                const typeArguments = typeNode.typeArguments.map(substitute);
                return typeArguments.every((a, i) => a === typeNode.typeArguments![i])
                    ? typeNode
                    : ts.factory.createTypeReferenceNode(typeNode.typeName, typeArguments);
            }
        }
        return typeNode;
    }

    /**
     * The written type of the type parameter `reference` at `call`: for a type parameter of the
     * receiver's type, the receiver's written type argument; for one of a constructor's class or of
     * the signature, the written type argument of the call (`new Map<int32, string>(…)`), or else the
     * written return type of the callback argument whose parameter returns it.
     */
    private _writtenTypeParameter(
        reference: ts.TypeReferenceNode,
        call: ts.CallExpression | ts.NewExpression,
        signature: ts.SignatureDeclaration
    ): ts.TypeNode | undefined {
        const typeParameter = this._types
            .getDeclarations(this._types.getSymbolAtLocation(reference.typeName))
            ?.find(ts.isTypeParameterDeclaration);
        const owner = typeParameter?.parent;
        if (!typeParameter || !owner) {
            return undefined;
        }
        const ownTypeParameters =
            owner === signature || (ts.isNewExpression(call) && ts.isClassDeclaration(owner))
                ? (owner as ts.SignatureDeclaration | ts.ClassDeclaration).typeParameters
                : undefined;
        if (ownTypeParameters) {
            const position = ownTypeParameters.indexOf(typeParameter);
            if (call.typeArguments) {
                return call.typeArguments[position];
            }
            const callback = signature.parameters.findIndex(p => {
                const type = p.type && NumericTypeNodes.withoutNullable(p.type);
                return (
                    !!type &&
                    ts.isFunctionTypeNode(type) &&
                    ts.isTypeReferenceNode(type.type) &&
                    this._types.getDeclarations(this._types.getSymbolAtLocation(type.type.typeName))?.[0] ===
                        typeParameter
                );
            });
            const argument = callback >= 0 ? call.arguments?.[callback] : undefined;
            return argument && (ts.isArrowFunction(argument) || ts.isFunctionExpression(argument))
                ? argument.type
                : undefined;
        }
        if (
            (ts.isInterfaceDeclaration(owner) || ts.isClassDeclaration(owner)) &&
            ts.isCallExpression(call) &&
            ts.isPropertyAccessExpression(call.expression)
        ) {
            const position = owner.typeParameters?.indexOf(typeParameter) ?? -1;
            const written = position >= 0 ? this._writtenTypeArgument(call.expression.expression, position) : undefined;
            return written as ts.TypeNode | undefined;
        }
        return undefined;
    }

    /** The call signature of the contextual type of the callback `fn` (`(x: int32) => void`). */
    private _contextualSignature(fn: ts.ArrowFunction | ts.FunctionExpression): ts.Signature | undefined {
        const contextual = this._types.getContextualType(fn);
        return contextual
            ? this._types.getSignaturesOfType(this._types.getNonNullableType(contextual), ts.SignatureKind.Call)[0]
            : undefined;
    }

    /**
     * The written type argument `index` of the type of the value `expression` evaluates to
     * (`Array<int32>` → `int32`, see {@link _writtenTypeOfValue}).
     */
    private _writtenTypeArgument(expression: ts.Expression, index: number): ts.Node | undefined {
        return NumericTypeNodes.typeArgumentNodes(this._writtenTypeOfValue(expression))?.[index];
    }

    private _isStringOperand(expression: ts.Expression): boolean {
        const type = this._types.getTypeAtLocation(expression);
        return (type.flags & ts.TypeFlags.StringLike) !== 0;
    }

    private static _isMathCall(expression: ts.Expression, names: ReadonlySet<string>): boolean {
        return (
            ts.isCallExpression(expression) &&
            ts.isPropertyAccessExpression(expression.expression) &&
            ts.isIdentifier(expression.expression.expression) &&
            expression.expression.expression.text === 'Math' &&
            names.has(expression.expression.name.text)
        );
    }

    private static readonly _integralMathFunctions: ReadonlySet<string> = new Set([
        'floor',
        'ceil',
        'round',
        'trunc',
        'imul',
        'clz32'
    ]);

    private static readonly _froundFunction: ReadonlySet<string> = new Set(['fround']);

    private static readonly _minMaxFunctions: ReadonlySet<string> = new Set(['min', 'max']);

    private static readonly _typedArrayElementKinds: ReadonlyMap<string, NumericKind> = new Map([
        ['Uint8Array', NumericKind.Uint8],
        ['Int16Array', NumericKind.Int16],
        ['Uint16Array', NumericKind.Uint16],
        ['Int32Array', NumericKind.Int32],
        ['Uint32Array', NumericKind.Uint32],
        ['Float32Array', NumericKind.Float32],
        ['Float64Array', NumericKind.Double]
    ]);

    private static _isArithmeticOperator(op: ts.SyntaxKind): boolean {
        switch (op) {
            case ts.SyntaxKind.PlusToken:
            case ts.SyntaxKind.MinusToken:
            case ts.SyntaxKind.AsteriskToken:
            case ts.SyntaxKind.SlashToken:
            case ts.SyntaxKind.PercentToken:
                return true;
            default:
                return false;
        }
    }

    private static _isCompoundArithmeticOperator(op: ts.SyntaxKind): boolean {
        switch (op) {
            case ts.SyntaxKind.PlusEqualsToken:
            case ts.SyntaxKind.MinusEqualsToken:
            case ts.SyntaxKind.AsteriskEqualsToken:
            case ts.SyntaxKind.SlashEqualsToken:
            case ts.SyntaxKind.PercentEqualsToken:
                return true;
            default:
                return false;
        }
    }

    private static _isComparisonOperator(op: ts.SyntaxKind): boolean {
        switch (op) {
            case ts.SyntaxKind.EqualsEqualsToken:
            case ts.SyntaxKind.EqualsEqualsEqualsToken:
            case ts.SyntaxKind.ExclamationEqualsToken:
            case ts.SyntaxKind.ExclamationEqualsEqualsToken:
            case ts.SyntaxKind.LessThanToken:
            case ts.SyntaxKind.LessThanEqualsToken:
            case ts.SyntaxKind.GreaterThanToken:
            case ts.SyntaxKind.GreaterThanEqualsToken:
                return true;
            default:
                return false;
        }
    }

    /** Whether `op` is a comparison operator (`==`, `!==`, `<`, `>=`, ...). */
    public static isComparisonOperator(op: ts.SyntaxKind): boolean {
        return NumericKindAnalysis._isComparisonOperator(op);
    }

    /** Whether `op` is `+`, `-`, `*`, `/` or `%`. */
    public static isArithmeticOperator(op: ts.SyntaxKind): boolean {
        return NumericKindAnalysis._isArithmeticOperator(op);
    }

    /** An integer literal, optionally negated or parenthesized (`5`, `-1`, `0xff`). */
    public static isIntegerLiteral(expression: ts.Expression): boolean {
        const inner = NumericKindAnalysis.skipParentheses(expression);
        if (ts.isPrefixUnaryExpression(inner) && inner.operator === ts.SyntaxKind.MinusToken) {
            return NumericKindAnalysis.isIntegerLiteral(inner.operand);
        }
        return ts.isNumericLiteral(inner) && NumericKindAnalysis.isInt32Literal(inner);
    }

    /**
     * Whether `expression` is a sum of integer literals only (`346 + 5`, `-1 + 4 + 2`), which C#
     * computes as a constant of the literals' type; with `unsigned`, of non-negative literals. A
     * difference or product of literals is emitted in double (`(double)8 - (double)1`) and is no
     * such constant.
     */
    public static isIntegerConstantArithmetic(expression: ts.Expression, unsigned: boolean): boolean {
        const inner = NumericKindAnalysis.skipParentheses(expression);
        if (!ts.isBinaryExpression(inner)) {
            return false;
        }
        const op = inner.operatorToken.kind;
        const isOperand = (operand: ts.Expression): boolean =>
            NumericKindAnalysis.isIntegerConstantArithmetic(operand, unsigned) ||
            (unsigned
                ? NumericKindAnalysis.isNonNegativeIntegerLiteral(operand)
                : NumericKindAnalysis.isIntegerLiteral(operand));
        return op === ts.SyntaxKind.PlusToken && isOperand(inner.left) && isOperand(inner.right);
    }

    /** A non-negative integer literal (`0`, `5`, `0xff`), also above the int range (`0xffffffff`). */
    public static isNonNegativeIntegerLiteral(expression: ts.Expression): boolean {
        const inner = NumericKindAnalysis.skipParentheses(expression);
        return ts.isNumericLiteral(inner) && /^(0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|[0-9]+)$/.test(inner.text);
    }

    private static _isNonZeroIntegerLiteral(expression: ts.Expression): boolean {
        return (
            NumericKindAnalysis.isIntegerLiteral(expression) &&
            Number(expression.getText().replace(/[()\s]/g, '')) !== 0
        );
    }

    private _computeKind(expression: ts.Expression): NumericKind {
        if (ts.isParenthesizedExpression(expression)) {
            return this.kindOf(expression.expression);
        }
        if (ts.isNumericLiteral(expression)) {
            return NumericKindAnalysis.isInt32Literal(expression) ? NumericKind.Int32 : NumericKind.Double;
        }
        if (ts.isBigIntLiteral(expression)) {
            return NumericKind.Int64;
        }
        if (this.isEnumValue(expression)) {
            return NumericKind.Enum;
        }
        if (ts.isPrefixUnaryExpression(expression)) {
            switch (expression.operator) {
                case ts.SyntaxKind.TildeToken:
                    return this.kindOf(expression.operand) === NumericKind.Int64
                        ? NumericKind.Int64
                        : NumericKind.Int32;
                case ts.SyntaxKind.ExclamationToken:
                    return NumericKind.Boolean;
                case ts.SyntaxKind.PlusPlusToken:
                case ts.SyntaxKind.MinusMinusToken:
                    return this._storageKind(expression.operand);
                default:
                    // unary minus and plus compute on the operand widened to its slot kind
                    return this.kindOf(expression.operand) === NumericKind.Int64
                        ? NumericKind.Int64
                        : this._typeKind(expression);
            }
        }
        if (ts.isPostfixUnaryExpression(expression)) {
            return this._storageKind(expression.operand);
        }
        if (ts.isBinaryExpression(expression)) {
            const op = expression.operatorToken.kind;
            if (NumericKindAnalysis.isBitOperator(op)) {
                if (op === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken) {
                    return NumericKind.Uint32;
                }
                return this.kindOf(expression.left) === NumericKind.Int64 ? NumericKind.Int64 : NumericKind.Int32;
            }
            if (NumericKindAnalysis.isAssignmentOperator(op)) {
                return this._storageKind(expression.left);
            }
            if (op === ts.SyntaxKind.CommaToken) {
                return this.kindOf(expression.right);
            }
        }
        return this._storageKindOrType(expression);
    }

    /** The kind of the slot `target` (an assignment or increment target) holds. */
    private _storageKind(target: ts.Expression): NumericKind {
        return this._storageKindOrType(NumericKindAnalysis.skipParentheses(target));
    }

    private _storageKindOrType(expression: ts.Expression): NumericKind {
        if (ts.isIdentifier(expression) || ts.isPropertyAccessExpression(expression)) {
            const declaration = this._types.getValueDeclaration(this._types.getSymbolAtLocation(expression));
            if (declaration && NumericKindAnalysis._isSlotDeclaration(declaration)) {
                const declared = this.declaredKindOf(declaration);
                if (declared === NumericKind.Double) {
                    // a declared `number` keeps its kind under control-flow narrowing
                    return declared;
                }
            }
        }
        return this._typeKind(expression);
    }

    /** The kind of the checker type at `expression`, with enums classified as in {@link isEnumValue}. */
    private _typeKind(expression: ts.Expression): NumericKind {
        const type = this._types.getTypeAtLocation(expression);
        const kind = this.kindOfType(type);
        if (kind === NumericKind.Enum && this._context.isDeclaredAsNumber(expression)) {
            return NumericKind.Double;
        }
        if (kind === NumericKind.None && this._context.isEnum(type)) {
            return NumericKind.Enum;
        }
        return kind;
    }

    /**
     * The kind of a declared slot: the family kind of its written type (`int32`, `uint8 | null`,
     * ...), else the kind of its declared TypeScript type.
     */
    private _slotKind(declaration: ts.Declaration): NumericKind {
        const written = NumericTypeNodes.kindOf(this._types, this.writtenTypeNodeOf(declaration));
        if (written !== NumericKind.None) {
            return written;
        }
        const symbol = (declaration as ts.NamedDeclaration).name
            ? this._types.getSymbolAtLocation((declaration as ts.NamedDeclaration).name!)
            : undefined;
        let type = symbol ? this._types.getTypeOfSymbol(symbol) : this._types.getTypeAtLocation(declaration);
        if (ts.isFunctionLike(declaration)) {
            const signature = this._types.getSignatureFromDeclaration(declaration);
            if (signature) {
                type = this._types.getReturnTypeOfSignature(signature);
            }
        }
        type = this._types.getNonNullableType(type);
        if (this._context.isEnum(type)) {
            return NumericKind.Enum;
        }
        return this.kindOfType(type);
    }

    /**
     * Resolves the kinds of all locals of `fn` to a fixed point: a local's kind may
     * depend on the kinds of its initializer and assignments, which may read other locals.
     */
    private _analyzeFunction(fn: ts.Node): void {
        this._analyzedFunctions.add(fn);
        const locals: ts.VariableDeclaration[] = [];
        const collect = (node: ts.Node): void => {
            if (ts.isVariableDeclaration(node) && NumericKindAnalysis._enclosingFunction(node) === fn) {
                locals.push(node);
            }
            node.forEachChild(collect);
        };
        fn.forEachChild(collect);

        for (const local of locals) {
            this._declarationKinds.set(local, this._slotKind(local));
        }
        let changed = true;
        let iterations = 0;
        while (changed) {
            if (++iterations > locals.length + 2) {
                throw new Error('Numeric kinds of the locals do not reach a fixed point');
            }
            changed = false;
            for (const local of locals) {
                const kind = this._inferLocalKind(local);
                if (kind !== this._declarationKinds.get(local)) {
                    this._declarationKinds.set(local, kind);
                    changed = true;
                }
            }
            if (changed) {
                // family kinds computed so far may have read the previous kinds of these locals
                this._familyKinds.clear();
            }
        }
    }

    /**
     * The kind of the local `declaration`: `Int32` for an inferred `for` loop counter
     * ({@link _isInt32LoopCounter}), else its declared type's kind.
     */
    private _inferLocalKind(declaration: ts.VariableDeclaration): NumericKind {
        const declared = this._slotKind(declaration);
        if (declared === NumericKind.Double && this._isInt32LoopCounter(declaration)) {
            return NumericKind.Int32;
        }
        return declared;
    }

    /**
     * Whether `declaration` is an unannotated `let` counter of a `for` loop that holds an `int32`
     * throughout (SYNTAX.md): its initializer has kind `int32`, it is written only by the loop's
     * incrementor through `i++`, `i--`, `++i`, `--i`, `i += e` or `i -= e` with `e` of kind `int32`,
     * and no closure captures it. All variables of the loop's declaration list must qualify, as C#
     * declares them with one type. Only applies where the project layout enables the inference.
     */
    private _isInt32LoopCounter(declaration: ts.VariableDeclaration): boolean {
        const list = declaration.parent as ts.VariableDeclarationList;
        return list.declarations.every(d => this._isInt32Counter(d));
    }

    private _isInt32Counter(declaration: ts.VariableDeclaration): boolean {
        let updates = this._counterUpdates.get(declaration);
        if (updates === undefined) {
            updates = this._findCounterUpdates(declaration);
            this._counterUpdates.set(declaration, updates);
        }
        return (
            updates !== null &&
            this._isInt32Operand(declaration.initializer!) &&
            updates.every(u => this._isInt32Update(u))
        );
    }

    /**
     * The writes of the loop counter candidate `declaration`, all of them operands of its loop's
     * incrementor; `null` if it is no candidate: annotated, not a `let` of a `for` initializer,
     * written elsewhere or by another operator, captured by a closure, or in a file without the
     * inference.
     */
    private _findCounterUpdates(declaration: ts.VariableDeclaration): ts.Expression[] | null {
        const list = declaration.parent;
        if (
            declaration.type ||
            !declaration.initializer ||
            !ts.isIdentifier(declaration.name) ||
            !ts.isVariableDeclarationList(list) ||
            (list.flags & ts.NodeFlags.Let) === 0 ||
            !ts.isForStatement(list.parent) ||
            list.parent.initializer !== list ||
            !this._context.layout.infersLoopCounters(declaration.getSourceFile().fileName)
        ) {
            return null;
        }
        const loop = list.parent;
        const symbol = this._types.getSymbolAtLocation(declaration.name);
        if (!symbol) {
            return null;
        }
        const incrementorOperands = new Set<ts.Expression>();
        NumericKindAnalysis._collectCommaOperands(loop.incrementor, incrementorOperands);

        const updates: ts.Expression[] = [];
        let qualifies = true;
        const visit = (node: ts.Node, inClosure: boolean): void => {
            if (!qualifies) {
                return;
            }
            if (ts.isIdentifier(node) && node !== declaration.name && this._referencedSymbol(node) === symbol) {
                const write = NumericKindAnalysis._writeOf(node);
                if (
                    inClosure ||
                    (write && !(incrementorOperands.has(write) && NumericKindAnalysis._isStepUpdate(write)))
                ) {
                    qualifies = false;
                } else if (write) {
                    updates.push(write);
                }
                return;
            }
            const closure =
                inClosure || ts.isFunctionLike(node) || ts.isClassLike(node) || ts.isClassStaticBlockDeclaration(node);
            node.forEachChild(child => visit(child, closure));
        };
        loop.forEachChild(child => visit(child, false));
        return qualifies ? updates : null;
    }

    /** The variable `identifier` refers to, also as the name of a shorthand property `{ i }`. */
    private _referencedSymbol(identifier: ts.Identifier): ts.Symbol | undefined {
        if (ts.isShorthandPropertyAssignment(identifier.parent) && identifier.parent.name === identifier) {
            return this._types.getShorthandAssignmentValueSymbol(identifier.parent);
        }
        return this._types.getSymbolAtLocation(identifier);
    }

    /** `++`, `--` (prefix or postfix), `+=` or `-=`. */
    private static _isStepUpdate(write: ts.Expression): boolean {
        if (ts.isPrefixUnaryExpression(write) || ts.isPostfixUnaryExpression(write)) {
            return true;
        }
        return (
            ts.isBinaryExpression(write) &&
            (write.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken ||
                write.operatorToken.kind === ts.SyntaxKind.MinusEqualsToken)
        );
    }

    /**
     * Whether `expression` computes an `int32` as an operand: an `int32` or narrow family value, an
     * in-range integer literal, a bit operation.
     */
    private _isInt32Operand(expression: ts.Expression): boolean {
        const kind = this.operandKind(expression);
        return kind === NumericKind.Int32 || isNarrowInteger(kind);
    }

    /** Whether the step `update` of a loop counter keeps it `int32`: `++`, `--`, or `+=`/`-=` of an `int32` operand. */
    private _isInt32Update(update: ts.Expression): boolean {
        return !ts.isBinaryExpression(update) || this._isInt32Operand(update.right);
    }

    /** The operands of the comma expression `expression` (parentheses skipped), or `expression` itself. */
    private static _collectCommaOperands(expression: ts.Expression | undefined, operands: Set<ts.Expression>): void {
        if (!expression) {
            return;
        }
        const inner = NumericKindAnalysis.skipParentheses(expression);
        if (ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.CommaToken) {
            NumericKindAnalysis._collectCommaOperands(inner.left, operands);
            NumericKindAnalysis._collectCommaOperands(inner.right, operands);
        } else {
            operands.add(inner);
        }
    }

    /**
     * The expression writing the variable `reference` refers to: an assignment (also compound or
     * destructuring) with `reference` as its target, or `++`/`--` on it; `undefined` for a read.
     */
    private static _writeOf(reference: ts.Identifier): ts.Expression | undefined {
        let target: ts.Node = reference;
        while (
            ts.isParenthesizedExpression(target.parent) ||
            ts.isNonNullExpression(target.parent) ||
            ts.isArrayLiteralExpression(target.parent) ||
            ts.isObjectLiteralExpression(target.parent) ||
            ts.isShorthandPropertyAssignment(target.parent) ||
            (ts.isPropertyAssignment(target.parent) && target.parent.initializer === target) ||
            ts.isSpreadElement(target.parent) ||
            ts.isSpreadAssignment(target.parent)
        ) {
            target = target.parent;
        }
        const parent = target.parent;
        if (
            ts.isBinaryExpression(parent) &&
            parent.left === target &&
            NumericKindAnalysis.isAssignmentOperator(parent.operatorToken.kind)
        ) {
            return parent;
        }
        if (
            (ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) &&
            (parent.operator === ts.SyntaxKind.PlusPlusToken || parent.operator === ts.SyntaxKind.MinusMinusToken)
        ) {
            return parent;
        }
        if (ts.isForInStatement(parent) || ts.isForOfStatement(parent)) {
            return parent.initializer === target ? reference : undefined;
        }
        return undefined;
    }

    private static _isSlotDeclaration(declaration: ts.Declaration): boolean {
        return (
            ts.isVariableDeclaration(declaration) ||
            ts.isParameterDeclaration(declaration) ||
            ts.isPropertyDeclaration(declaration) ||
            ts.isPropertySignatureDeclaration(declaration)
        );
    }

    private static _enclosingFunction(node: ts.Node): ts.Node | undefined {
        let current = node.parent;
        while (
            current &&
            !ts.isFunctionLike(current) &&
            !ts.isSourceFile(current) &&
            !ts.isClassStaticBlockDeclaration(current)
        ) {
            current = current.parent;
        }
        return current;
    }

    public static outermostParenthesized(expression: ts.Expression): ts.Expression {
        let node = expression;
        while (ts.isParenthesizedExpression(node.parent)) {
            node = node.parent;
        }
        return node;
    }

    private static _otherComparand(expression: ts.Expression): ts.Expression | null {
        const node = NumericKindAnalysis.outermostParenthesized(expression);
        const comparison = node.parent;
        if (!ts.isBinaryExpression(comparison)) {
            return null;
        }
        return comparison.left === node ? comparison.right : comparison.left;
    }

    /** `expression` without enclosing parentheses. */
    public static skipParentheses(expression: ts.Expression): ts.Expression {
        while (ts.isParenthesizedExpression(expression)) {
            expression = expression.expression;
        }
        return expression;
    }

    /** An integer literal (decimal, hex, binary or octal syntax) whose value fits into int32. */
    public static isInt32Literal(literal: ts.NumericLiteral): boolean {
        if (!/^(0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|[0-9]+)$/.test(literal.text)) {
            return false;
        }
        const value = Number(literal.text);
        return value <= 0x7fffffff && value >= -0x80000000;
    }

    /**
     * A numeric literal, optionally signed or parenthesized (`2`, `-2`, `(-2)`, `1e-9`): a
     * constant the targets type as an `int` literal or a `double` literal by its syntax.
     */
    public static isSignedNumericLiteral(expression: ts.Expression): boolean {
        if (ts.isParenthesizedExpression(expression)) {
            return NumericKindAnalysis.isSignedNumericLiteral(expression.expression);
        }
        if (
            ts.isPrefixUnaryExpression(expression) &&
            (expression.operator === ts.SyntaxKind.MinusToken || expression.operator === ts.SyntaxKind.PlusToken)
        ) {
            return NumericKindAnalysis.isSignedNumericLiteral(expression.operand);
        }
        return expression.kind === ts.SyntaxKind.NumericLiteral;
    }

    /** `& | ^ << >> >>>`. */
    public static isBitOperator(op: ts.SyntaxKind): boolean {
        switch (op) {
            case ts.SyntaxKind.AmpersandToken:
            case ts.SyntaxKind.BarToken:
            case ts.SyntaxKind.CaretToken:
            case ts.SyntaxKind.LessThanLessThanToken:
            case ts.SyntaxKind.GreaterThanGreaterThanToken:
            case ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken:
                return true;
            default:
                return false;
        }
    }

    /** `<<=`, `>>=`, `>>>=`. */
    public static isShiftAssignment(op: ts.SyntaxKind): boolean {
        return (
            op === ts.SyntaxKind.LessThanLessThanEqualsToken ||
            op === ts.SyntaxKind.GreaterThanGreaterThanEqualsToken ||
            op === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken
        );
    }

    public static isAssignmentOperator(op: ts.SyntaxKind): boolean {
        return op >= ts.SyntaxKind.FirstAssignment && op <= ts.SyntaxKind.LastAssignment;
    }
}
