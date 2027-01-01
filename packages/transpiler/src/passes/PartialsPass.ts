import type EmitterContextBase from '../EmitterContextBase';
import * as cs from '../ir/Ir';
import { hasTag, JsDocTag } from '../jsDocTags';
import type KotlinEmitterContext from '../kotlin/KotlinEmitterContext';
import type TypeQueries from '../TypeQueries';
import type * as ts from '../typescript';
import type { IrPass } from './IrPass';
import { walkIr } from './walkIr';

/**
 * Materialises the Kotlin `Partials` class-name suffix as a pass-time
 * decision on the IR.
 *
 * Background — Kotlin emits a separate `…Partials` companion type for
 * any TypeScript declaration tagged `@partial`. The old call site in
 * `KotlinTargetStrategy.getClassName` re-derived this at every name
 * lookup by inspecting `expr.parent` (the consuming member access) and
 * its TS symbol. That kept type-system reasoning inside the printer,
 * which IR README invariant 5 forbids: printers must do no type
 * inference of their own.
 *
 * This pass walks every IR node once, looks for `MemberAccessExpression`
 * nodes whose `tsSymbol` is `@partial`-tagged, and records the child
 * expression (the one whose class name needs the suffix) on the
 * Kotlin-only `partialSuffixExpressions` set.
 * `KotlinTargetStrategy.getClassName` then becomes a constant-time set
 * lookup — no `expr.parent` walk, no `hasTag` call at print time.
 *
 * The pass is wired into the Kotlin pipeline only; C# has no equivalent
 * suffix. The `IrPass` interface hands us an `EmitterContextBase`, so
 * we downcast to `KotlinEmitterContext` to reach the Kotlin-only state
 * — safe by configuration because this pass runs only in `KOTLIN_PASSES`.
 */
export class PartialsPass implements IrPass {
    public readonly name = 'partials';

    public run(files: readonly cs.SourceFile[], context: EmitterContextBase): void {
        // shared across files: `TypeReference.reference` links into declarations of other files
        const seen = new Set<cs.Node>();
        // PartialsPass runs in KOTLIN_PASSES only — the cast is safe by configuration.
        const kotlinContext = context as KotlinEmitterContext;
        for (const file of files) {
            walkIr(
                file,
                node => {
                    if (
                        cs.isMemberAccessExpression(node) &&
                        node.tsSymbol &&
                        this._isSymbolPartial(context.types, node.tsSymbol)
                    ) {
                        // The class name on the left of the `.` is the one that
                        // needs the suffix; record the IR node holding it.
                        kotlinContext.partialSuffixExpressions.add(node.expression);
                    }
                },
                seen
            );
        }
    }

    private _isSymbolPartial(types: TypeQueries, tsSymbol: ts.Symbol): boolean {
        const valueDeclaration = types.getValueDeclaration(tsSymbol);
        if (!valueDeclaration) {
            return false;
        }
        return hasTag(valueDeclaration, JsDocTag.partial);
    }
}
