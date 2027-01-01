import type * as cs from '../ir/Ir';

/** Back-edges, and the TypeScript nodes and types outside of the IR. */
const skippedKeys: ReadonlySet<string> = new Set(['parent', 'tsNode', 'tsType', 'tsSymbol', 'resolved', 'resolve']);

/**
 * Calls `visit` for `root` and every IR node reachable from it, before the children of the node are
 * read, so `visit` can change them. `TypeReference.reference` links into declarations of other files:
 * a pass over all files shares one `seen`.
 */
export function walkIr(root: cs.Node, visit: (node: cs.Node) => void, seen: Set<cs.Node> = new Set()): void {
    const stack: cs.Node[] = [root];
    while (stack.length > 0) {
        const node = stack.pop()!;
        if (seen.has(node)) {
            continue;
        }
        seen.add(node);
        visit(node);

        for (const key of Object.getOwnPropertyNames(node)) {
            if (skippedKeys.has(key)) {
                continue;
            }
            const value = (node as unknown as Record<string, unknown>)[key];
            if (!value) {
                continue;
            }
            if (Array.isArray(value)) {
                for (const item of value) {
                    if (item && typeof item === 'object' && 'nodeType' in item) {
                        stack.push(item as cs.Node);
                    }
                }
            } else if (typeof value === 'object' && 'nodeType' in value) {
                stack.push(value as cs.Node);
            }
        }
    }
}
