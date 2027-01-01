import type EmitterContextBase from '../EmitterContextBase';
import * as cs from '../ir/Ir';
import * as csf from '../ir/IrFactory';
import { hasTag, JsDocTag } from '../jsDocTags';
import type { IrPass } from './IrPass';
import { walkIr } from './walkIr';

/**
 * C#: lists are `IList<T>`, which apps implement and fill themselves. The generic class tagged `@extensionMethods`
 * therefore becomes a static class whose methods extend `IList<T>`, and `IList<T>` takes the place of the class
 * everywhere else. `new` creates a `AlphaTab.Collections.List<T>`.
 *
 * Properties, constructors and iterators are left out: `IList<T>` has its own.
 *
 * A tagged class without type parameters has static methods only. They extend the type of their first parameter, and
 * the part of the class written by hand is `static`.
 */
export class ExtensionMethodsPass implements IrPass {
    public readonly name = 'extension-methods';

    public run(files: readonly cs.SourceFile[], context: EmitterContextBase): void {
        const lists = files
            .flatMap(f => f.namespace.declarations)
            .filter(d => !!d.tsNode && hasTag(d.tsNode, JsDocTag.extensionMethods)) as cs.ClassDeclaration[];
        if (lists.length === 0) {
            return;
        }
        const types = new Set<unknown>(lists);
        const seen = new Set<cs.Node>();
        for (const file of files) {
            walkIr(file, node => this._replaceType(node, types), seen);
        }
        for (const list of lists) {
            this._convert(list, context);
        }
    }

    private _replaceType(node: cs.Node, types: ReadonlySet<unknown>): void {
        if (cs.isTypeReference(node) && types.has(node.reference) && node.typeArguments?.length === 1) {
            const type = node as cs.Node as cs.ArrayTypeNode;
            type.elementType = node.typeArguments[0];
            type.nodeType = cs.SyntaxKind.ArrayTypeNode;
        }
    }

    private _convert(list: cs.ClassDeclaration, context: EmitterContextBase): void {
        const typeParameters = list.typeParameters;
        if (!typeParameters) {
            for (const method of list.members.filter(cs.isMethodDeclaration)) {
                method.parameters[0].isReceiver = method.visibility !== cs.Visibility.Private;
            }
            return;
        }
        const members: cs.ClassMember[] = [];
        for (const member of list.members) {
            if (
                !cs.isMethodDeclaration(member) ||
                member.isOverride ||
                member.name === context.toMethodNameCase('getEnumerator')
            ) {
                continue;
            }
            if (!member.isStatic) {
                this._extend(member, typeParameters);
            }
            members.push(member);
            if (member.returnType.isNullable && this._isElement(member.returnType, typeParameters[0])) {
                members.push(this._forValues(member));
            }
        }
        list.members = members;
        list.isStatic = true;
        list.typeParameters = undefined;
        list.baseClass = undefined;
        list.interfaces = undefined;
    }

    private _isElement(type: cs.TypeReferenceType, element: cs.TypeParameterDeclaration): boolean {
        return typeof type !== 'string' && cs.isTypeReference(type)
            ? this._isElement(type.reference, element)
            : type === element;
    }

    private _extend(method: cs.MethodDeclaration, typeParameters: cs.TypeParameterDeclaration[]): void {
        method.isStatic = true;
        method.isVirtual = false;
        method.typeParameters = [...typeParameters, ...(method.typeParameters ?? [])];
        walkIr(method.body!, node => {
            if (node.nodeType === cs.SyntaxKind.ThisLiteral) {
                node.nodeType = cs.SyntaxKind.Identifier;
                (node as cs.Identifier).text = 'self';
            } else if (cs.isInvocationExpression(node)) {
                // the element type is one more type argument now, and the compiler finds them all
                node.typeArguments = undefined;
            }
        });
        const self = csf.parameterDeclaration(method, 'self', false, false, {
            nodeType: cs.SyntaxKind.ArrayTypeNode,
            parent: method,
            elementType: csf.typeReference(method, typeParameters[0])
        } as cs.ArrayTypeNode);
        self.isReceiver = true;
        method.parameters = [self, ...method.parameters];
    }

    /**
     * `T?` is a `Nullable<T>` for numbers only in a method for value types. The compiler prefers it over the general
     * method, because that one has an optional parameter.
     */
    private _forValues(method: cs.MethodDeclaration): cs.MethodDeclaration {
        const [element, ...others] = method.typeParameters!;
        const constraint = csf.primitiveType(element, cs.PrimitiveType.Double);
        const forValues = { ...method, typeParameters: [{ ...element, constraint }, ...others] };
        method.parameters = [
            ...method.parameters,
            csf.parameterDeclaration(method, '_', false, true, csf.primitiveType(method, cs.PrimitiveType.Bool))
        ];
        return forValues;
    }
}
