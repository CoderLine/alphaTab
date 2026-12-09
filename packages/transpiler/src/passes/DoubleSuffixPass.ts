import type EmitterContextBase from '../EmitterContextBase';
import * as cs from '../ir/Ir';
import { IrNumericKinds } from '../numeric/IrNumericKinds';
import { NumericKind } from '../numeric/NumericKind';
import type { IrPass } from './IrPass';

/**
 * Decides, per integer `NumericLiteral`, whether Kotlin needs a `.0`
 * suffix so the literal types as a `Double`, and records the result on
 * `literal.forceDoubleSuffix`. Kotlin has no implicit numeric
 * conversions, so a literal that stands for a `number` must be written
 * as a `Double` unless its consumer expects an `Int`; the expected kind
 * comes from `IrNumericKinds.expectedKindOf` on the final IR, after all
 * conversions are in place. The Kotlin printer only reads the flag
 * (IR invariant 5: printers do no type inference of their own).
 *
 * Per-target only: wired into the Kotlin pipeline. The C# printer has
 * no equivalent suffix; the flag goes unread there.
 *
 * Enum members are emitted with an implicit `Int` context (the Kotlin
 * printer sets `_forceInteger=true` while inside `writeEnumDeclaration`).
 * The pass mirrors this by tracking a `forceInteger` flag while walking
 * the IR and never marking a literal beneath an `EnumDeclaration`.
 */
export class DoubleSuffixPass implements IrPass {
    public readonly name = 'double-suffix';

    public run(files: readonly cs.SourceFile[], _context: EmitterContextBase): void {
        // shared across files: `TypeReference.reference` links into declarations of other files
        const seen = new Set<cs.Node>();
        for (const file of files) {
            this._walk(file, seen);
        }
    }

    private _walk(root: cs.Node, seen: Set<cs.Node>): void {
        // Iterative DFS to avoid blowing the JS stack on deeply nested
        // expression trees. Each frame carries its inherited
        // `forceInteger` flag (true everywhere beneath an
        // `EnumDeclaration` — enum members emit as `Int`).
        type Frame = { node: cs.Node; forceInteger: boolean };
        const stack: Frame[] = [{ node: root, forceInteger: false }];

        while (stack.length > 0) {
            const { node, forceInteger } = stack.pop()!;
            if (seen.has(node)) {
                continue;
            }
            seen.add(node);

            if (cs.isNumericLiteral(node) && !forceInteger && node.literalType === undefined) {
                node.forceDoubleSuffix = this._shouldWriteDoubleSuffix(node);
            }

            const innerForceInteger = forceInteger || node.nodeType === cs.SyntaxKind.EnumDeclaration;

            for (const key of Object.getOwnPropertyNames(node)) {
                if (
                    key === 'parent' ||
                    key === 'tsNode' ||
                    key === 'tsType' ||
                    key === 'tsSymbol' ||
                    key === 'resolved' ||
                    key === 'resolve'
                ) {
                    continue;
                }
                const value = (node as unknown as Record<string, unknown>)[key];
                if (!value) {
                    continue;
                }
                if (Array.isArray(value)) {
                    for (const item of value) {
                        if (item && typeof item === 'object' && 'nodeType' in item) {
                            stack.push({ node: item as cs.Node, forceInteger: innerForceInteger });
                        }
                    }
                } else if (typeof value === 'object' && 'nodeType' in (value as object)) {
                    stack.push({ node: value as cs.Node, forceInteger: innerForceInteger });
                }
            }
        }
    }

    /**
     * An integer literal is written as a Kotlin `Double` unless its consumer expects an
     * `Int` (`IrNumericKinds.expectedKindOf`). A parenthesized literal is written as a
     * `Double` only where the consumer demands one.
     */
    private _shouldWriteDoubleSuffix(literal: cs.NumericLiteral): boolean {
        const parent = literal.parent;
        if (!parent) {
            return false;
        }
        if (cs.isParenthesizedExpression(parent)) {
            const outer = parent.parent;
            return !!outer && IrNumericKinds.expectedKindOf(outer as cs.Expression) === NumericKind.Double;
        }
        const expected = IrNumericKinds.expectedKindOf(literal);
        return expected === NumericKind.Double || (expected === NumericKind.None && literal.value.indexOf('.') === -1);
    }
}
