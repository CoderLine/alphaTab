import type EmitterContextBase from '../EmitterContextBase';
import * as cs from '../ir/Ir';
import type { IrPass } from './IrPass';
import { walkIr } from './walkIr';

/**
 * Resolves every `LazyTypeRef` placeholder allocated by the transformer
 * into a concrete `cs.TypeNode`. Each placeholder carries its own
 * `resolve()` closure and mutates in place, so the pass is simply a
 * depth-first walk that calls `.resolve()` on every reachable
 * `LazyTypeRef`. Without this prime walk, on-demand resolution would
 * happen mid-print (the printer would be the first reader of an
 * unprimed slot) which makes diagnostic attribution harder. The pass
 * therefore stays as the explicit "resolve everything before the
 * printer" gate that IR invariant 1 (in `src/ir/README.md`) demands.
 */
export class ResolveTypesPass implements IrPass {
    public readonly name = 'resolve-types';

    public run(files: readonly cs.SourceFile[], _context: EmitterContextBase): void {
        // shared across files: `TypeReference.reference` links into declarations of other files
        const seen = new Set<cs.Node>();
        for (const file of files) {
            walkIr(
                file,
                node => {
                    if (cs.isLazyTypeRef(node)) {
                        node.resolve();
                    }
                },
                seen
            );
        }
    }
}
