import type EmitterContextBase from '../EmitterContextBase';
import * as cs from '../ir/Ir';
import { hasTag, JsDocTag } from '../jsDocTags';
import { runtimeClassOf } from '../typeRegistry';
import * as ts from '../typescript';
import type { IrPass } from './IrPass';
import { walkIr } from './walkIr';

/**
 * Leaves out the members of the shared runtime that neither apps nor the printed sources can call. Its classes have all
 * members of JavaScript's, once per element type. Members called by code written by hand, or only by the text the
 * printers write, need the tag `@used`.
 * Runs last, on the finished classes.
 */
export class UnusedMembersPass implements IrPass {
    public readonly name = 'unused-members';

    public run(files: readonly cs.SourceFile[], context: EmitterContextBase): void {
        const isRuntime = (f: cs.SourceFile) => context.layout.isRuntime((f.tsNode as ts.SourceFile).fileName);
        const owners = files
            .filter(isRuntime)
            .flatMap(f => f.namespace.declarations)
            .filter(cs.isClassDeclaration);
        const hidden = new Map(
            owners.flatMap(o => o.members.filter(m => UnusedMembersPass._isHidden(o, m)).map(m => [m, o] as const))
        );
        let roots: cs.Node[] = [
            ...files.filter(f => !isRuntime(f)),
            ...owners.flatMap(o => o.members.filter(m => !hidden.has(m)))
        ];
        // references to a class do not lead into its members
        const seen = new Set<cs.Node>(owners);
        while (roots.length > 0) {
            const used = new Set<string>();
            for (const root of roots) {
                walkIr(
                    root,
                    node => {
                        const access = cs.isMemberAccessExpression(node) ? node : undefined;
                        const type = access?.runtimeClass ?? context.types.getParentOfSymbol(access?.tsSymbol)?.name;
                        if (type) {
                            used.add(`${runtimeClassOf(type)}.${access!.member}`);
                        }
                    },
                    seen
                );
            }
            // `DoubleList` is a class for `Array` too
            const names = [...used];
            roots = [...hidden]
                .filter(([m, owner]) => names.some(n => `${owner.name}.${m.name}`.endsWith(n)))
                .map(([m]) => m);
            for (const member of roots) {
                hidden.delete(member as cs.ClassMember);
            }
        }
        for (const owner of owners) {
            owner.members = owner.members.filter(m => !hidden.has(m));
        }
    }

    private static _isHidden(owner: cs.ClassDeclaration, node: cs.ClassMember): boolean {
        const isVisible = (v: cs.Visibility) => v === cs.Visibility.Public || v === cs.Visibility.Protected;
        const name = (node.tsNode as ts.NamedDeclaration | undefined)?.name;
        return (
            (cs.isMethodDeclaration(node) || cs.isPropertyDeclaration(node)) &&
            !node.isOverride &&
            !(isVisible(owner.visibility) && isVisible(node.visibility)) &&
            // `[Symbol.iterator]` is called by loops
            !(name && ts.isComputedPropertyName(name)) &&
            !(node.tsNode && hasTag(node.tsNode, JsDocTag.used))
        );
    }
}
