import type EmitterContextBase from '../EmitterContextBase';
import * as cs from '../ir/Ir';
import { hasTag, JsDocTag } from '../jsDocTags';
import { KotlinCollectionNames } from '../kotlin/KotlinCollectionNames';
import { TsBuiltin } from '../typeRegistry';
import * as ts from '../typescript';
import type { IrPass } from './IrPass';
import { walkIr } from './walkIr';

/**
 * Kotlin boxes the primitive type arguments of a generic class. A generic class tagged `@expand` therefore
 * has a derived class per combination, `DoubleList extends List<number>`, which takes the place of
 * `List<number>` in the Kotlin output. The same holds for an alias of a function type. The names follow
 * `KotlinCollectionNames`.
 *
 * A combination without a class is an error for every target, so that the sources stay the same.
 */
export class UnboxedClassesPass implements IrPass {
    public readonly name = 'unboxed-classes';

    public run(files: readonly cs.SourceFile[], context: EmitterContextBase): void {
        const classes = new Map<string, cs.NamedTypeDeclaration>();
        const generic = new Set<string>();
        for (const type of context.symbols.iterateRegisteredTypes()) {
            if (cs.isClassDeclaration(type) || cs.isDelegateDeclaration(type)) {
                classes.set(type.name, type);
                if (type.typeParameters && type.tsNode && hasTag(type.tsNode, JsDocTag.expand)) {
                    generic.add(type.name);
                }
            }
        }
        if (generic.size === 0) {
            return;
        }

        const seen = new Set<cs.Node>();
        const missing = new Set<string>();
        const visit = (node: cs.Node): void => {
            if (cs.isIsExpression(node) && context.targetTag === 'kotlin') {
                UnboxedClassesPass._testInterface(node.type, generic);
            }
            const use = UnboxedClassesPass._genericUse(node);
            if (!use || !generic.has(use.name)) {
                return;
            }
            const names = use.typeArguments.map(a => UnboxedClassesPass._elementName(a));
            if (names.every(n => n === undefined)) {
                return;
            }
            const name = names.map(n => n ?? 'Object').join('') + use.name;
            const unboxed = classes.get(name);
            if (!unboxed) {
                if (!missing.has(name)) {
                    missing.add(name);
                    context.addNodeDiagnostics(
                        node,
                        `Kotlin needs a class ${name} for this ${use.name}: /** @target kotlin */ export class ${name} extends ${use.name}<...> {}`,
                        ts.DiagnosticCategory.Error
                    );
                }
            } else if (cs.isTypeReference(node) && context.targetTag === 'kotlin') {
                node.reference = unboxed;
                node.tsSymbol = undefined;
                node.typeArguments = use.typeArguments.filter((_, i) => names[i] === undefined);
            }
        };
        for (const file of files) {
            walkIr(file, visit, seen);
        }
    }

    /** `value instanceof Set`: `Set` and its derived classes only have the interface `ISet` in common. */
    private static _testInterface(type: cs.TypeNode, generic: Set<string>): void {
        if (cs.isTypeReference(type) && typeof type.reference === 'string' && !type.typeArguments) {
            const nameStart = type.reference.lastIndexOf('.') + 1;
            const name = type.reference.substring(nameStart);
            if (generic.has(name)) {
                type.reference = `${type.reference.substring(0, nameStart)}I${name}`;
                type.tsSymbol = undefined;
            }
        }
    }

    /**
     * The generic class and the type arguments a type node names. `T[]` is the class `List`, the `Map` of the library
     * `Map`. The `Set` of the library is only a name, `alphaTab.core.ecmaScript.Set`.
     */
    private static _genericUse(node: cs.Node): { name: string; typeArguments: cs.TypeNode[] } | undefined {
        if (cs.isTypeReference(node)) {
            const type = node.reference;
            if (typeof type === 'string') {
                const isSet = type.endsWith(`.${TsBuiltin.Set}`) && node.typeArguments;
                return isSet ? { name: TsBuiltin.Set, typeArguments: node.typeArguments! } : undefined;
            }
            return (cs.isClassDeclaration(type) || cs.isDelegateDeclaration(type)) && node.typeArguments
                ? { name: type.name, typeArguments: node.typeArguments }
                : undefined;
        }
        if (cs.isMapTypeNode(node)) {
            return node.keyType && node.valueType
                ? { name: 'Map', typeArguments: [node.keyType, node.valueType] }
                : undefined;
        }
        return cs.isArrayTypeNode(node) && !node.isNative
            ? { name: 'List', typeArguments: [node.elementType] }
            : undefined;
    }

    private static _elementName(type: cs.TypeNode): string | undefined {
        return cs.isPrimitiveTypeNode(type) && !type.isNullable
            ? KotlinCollectionNames.containerTypeNames.get(type.type)
            : undefined;
    }
}
