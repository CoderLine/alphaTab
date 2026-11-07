import ts from 'typescript';
import type EmitterContextBase from '../EmitterContextBase';
import { NumericKind } from './NumericKind';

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
 * `Double`. Locals are resolved per function: {@link declaredKindOf} on a local
 * analyses its whole function once, iterating the local kinds to a fixed point,
 * so that local inference can derive a local's kind from its initializer and
 * assignments.
 *
 * The conversion step (`NumericConversion`) reads these kinds to decide where casts
 * go; it does not inspect the IR shape to find out whether an operand is integer.
 */
export class NumericKindAnalysis {
    private readonly _context: EmitterContextBase;
    private readonly _expressionKinds = new Map<ts.Node, NumericKind>();
    private readonly _declarationKinds = new Map<ts.Declaration, NumericKind>();
    private readonly _analyzedFunctions = new Set<ts.Node>();

    public constructor(context: EmitterContextBase) {
        this._context = context;
    }

    private get _checker(): ts.TypeChecker {
        return this._context.typeChecker;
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
        return this.kindOfType(this._checker.getTypeAtLocation(node));
    }

    /**
     * Whether `expression` is an enum value used as a number. A variable declared as
     * `number` stays a number even where control flow narrowed it to enum members.
     */
    public isEnumValue(expression: ts.Expression): boolean {
        return (
            this._context.isEnum(this._checker.getTypeAtLocation(expression)) &&
            !this._context.isDeclaredAsNumber(expression)
        );
    }

    /** How the parent of `expression` (parentheses skipped) consumes its value. */
    public consumerOf(expression: ts.Expression): NumericConsumer {
        const node = NumericKindAnalysis._outermostParenthesized(expression);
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
            const declaration = this._checker.getSymbolAtLocation(expression)?.valueDeclaration;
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
        const type = this._checker.getTypeAtLocation(expression);
        const kind = this.kindOfType(type);
        if (kind === NumericKind.Enum && this._context.isDeclaredAsNumber(expression)) {
            return NumericKind.Double;
        }
        if (kind === NumericKind.None && this._context.isEnum(type)) {
            return NumericKind.Enum;
        }
        return kind;
    }

    /** The kind of a declared slot from its declared TypeScript type. */
    private _slotKind(declaration: ts.Declaration): NumericKind {
        const symbol = (declaration as ts.NamedDeclaration).name
            ? this._checker.getSymbolAtLocation((declaration as ts.NamedDeclaration).name!)
            : undefined;
        let type = symbol ? this._checker.getTypeOfSymbol(symbol) : this._checker.getTypeAtLocation(declaration);
        if (ts.isFunctionLike(declaration)) {
            const signature = this._checker.getSignatureFromDeclaration(declaration);
            if (signature) {
                type = this._checker.getReturnTypeOfSignature(signature);
            }
        }
        type = this._checker.getNonNullableType(type);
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
            ts.forEachChild(node, collect);
        };
        ts.forEachChild(fn, collect);

        for (const local of locals) {
            this._declarationKinds.set(local, this._slotKind(local));
        }
        let changed = true;
        while (changed) {
            changed = false;
            for (const local of locals) {
                const kind = this._inferLocalKind(local);
                if (kind !== this._declarationKinds.get(local)) {
                    this._declarationKinds.set(local, kind);
                    changed = true;
                }
            }
        }
    }

    /** The kind of the local `declaration`: its declared type's kind; no local is inferred as integer. */
    private _inferLocalKind(declaration: ts.VariableDeclaration): NumericKind {
        return this._slotKind(declaration);
    }

    private static _isSlotDeclaration(declaration: ts.Declaration): boolean {
        return (
            ts.isVariableDeclaration(declaration) ||
            ts.isParameter(declaration) ||
            ts.isPropertyDeclaration(declaration) ||
            ts.isPropertySignature(declaration)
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

    private static _outermostParenthesized(expression: ts.Expression): ts.Expression {
        let node = expression;
        while (ts.isParenthesizedExpression(node.parent)) {
            node = node.parent;
        }
        return node;
    }

    private static _otherComparand(expression: ts.Expression): ts.Expression | null {
        const node = NumericKindAnalysis._outermostParenthesized(expression);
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
