import type EmitterContextBase from '../EmitterContextBase';
import * as cs from '../ir/Ir';
import * as csf from '../ir/IrFactory';
import { KotlinCollectionNames } from '../kotlin/KotlinCollectionNames';
import type * as ts from '../typescript';
import type { IrPass } from './IrPass';
import { walkIr } from './walkIr';

/**
 * The callbacks of JavaScript's collections take the element, its index and the collection, and accept a function
 * with fewer parameters. C# and Kotlin do not, so every method of the shared runtime with such a callback gets an
 * overload for a callback without index and collection, which calls the complete method. For all other callbacks
 * the missing parameters are written (`Functions.ts`).
 *
 * In Kotlin the complete method is internal. Every method that only calls its callback is `inline` if the callback
 * takes or returns a number, which would be an object for every element otherwise. The code of a public one is put into
 * apps, so the internal members it uses are `@PublishedApi`. It stays a call if it uses private members.
 */
export class CallbackOverloadsPass implements IrPass {
    public readonly name = 'callback-overloads';

    public run(files: readonly cs.SourceFile[], context: EmitterContextBase): void {
        const owners = files
            .filter(f => context.layout.isRuntime((f.tsNode as ts.SourceFile).fileName))
            .flatMap(f => f.namespace.declarations)
            .filter(cs.isClassDeclaration);
        const isKotlin = context.targetTag === 'kotlin';
        for (const owner of owners) {
            this._addOverloads(owner, isKotlin);
        }
        if (isKotlin) {
            this._publish(owners, context);
        }
    }

    /** Marks the internal members that public inlined methods use, also through the methods inlined into them. */
    private _publish(owners: readonly cs.ClassDeclaration[], context: EmitterContextBase): void {
        const isPublic = (d: { visibility: cs.Visibility }) => d.visibility === cs.Visibility.Public;
        // in reverse, because an overload follows the complete method and has its node
        const members = new Map(owners.flatMap(o => o.members.map(m => [m.tsNode, m] as const)).reverse());
        for (const method of owners.filter(isPublic).flatMap(o => o.members.filter(cs.isMethodDeclaration))) {
            if (!method.isInline || !isPublic(method)) {
                continue;
            }
            const used = [method];
            for (const { isInline, body } of used) {
                const visit = (node: cs.Node) => {
                    const symbol = cs.isMemberAccessExpression(node) ? node.tsSymbol : undefined;
                    const member = members.get(context.types.getValueDeclaration(symbol)) as cs.MethodDeclaration;
                    if (symbol && member && !isPublic(member) && !used.includes(member)) {
                        used.push(member);
                    }
                };
                if (isInline) {
                    // references to a class do not lead into its members
                    walkIr(body!, visit, new Set<cs.Node>(owners));
                }
            }
            const hidden = used.slice(1);
            method.isInline = hidden.every(m => m.visibility === cs.Visibility.Internal);
            for (const member of method.isInline ? hidden : []) {
                member.isPublished = true;
            }
        }
    }

    private _addOverloads(owner: cs.ClassDeclaration, isKotlin: boolean): void {
        const members: cs.ClassMember[] = [];
        for (const member of owner.members) {
            members.push(member);
            if (!cs.isMethodDeclaration(member) || member.visibility === cs.Visibility.Private) {
                continue;
            }
            const callback = member.parameters.find(p => CallbackOverloadsPass._takesOwner(p, owner));
            if (!callback) {
                const boxing = isKotlin && member.parameters.find(CallbackOverloadsPass._isBoxing);
                member.isInline ||= !!boxing && CallbackOverloadsPass._isOnlyCalled(member, boxing);
                continue;
            }
            const overload = this._overload(member, callback);
            members.push(overload);
            if (isKotlin) {
                member.isInline = CallbackOverloadsPass._isOnlyCalled(member, callback);
                member.visibility = cs.Visibility.Internal;
                overload.isInline = member.isInline && overload.parameters.some(CallbackOverloadsPass._isBoxing);
            }
        }
        owner.members = members;
    }

    /** Whether the parameter is a function that takes or returns a number. */
    private static _isBoxing({ type }: cs.ParameterDeclaration): boolean {
        return (
            !!type &&
            cs.isFunctionTypeNode(type) &&
            [...type.parameterTypes, type.returnType].some(
                t =>
                    cs.isPrimitiveTypeNode(t) &&
                    t.type !== cs.PrimitiveType.Bool &&
                    KotlinCollectionNames.containerTypeNames.has(t.type)
            )
        );
    }

    /** Whether the parameter is a function whose last parameter is the collection. */
    private static _takesOwner(parameter: cs.ParameterDeclaration, owner: cs.ClassDeclaration): boolean {
        const type = parameter.type;
        if (!type || type.nodeType !== cs.SyntaxKind.FunctionTypeNode) {
            return false;
        }
        const parameterTypes = (type as cs.FunctionTypeNode).parameterTypes;
        const last = parameterTypes[parameterTypes.length - 1];
        return !!last && cs.isTypeReference(last) && last.reference === owner;
    }

    private static _isOnlyCalled(method: cs.MethodDeclaration, callback: cs.ParameterDeclaration): boolean {
        let isOnlyCalled = true;
        walkIr(method.body!, node => {
            if (cs.isIdentifier(node) && node.text === callback.name) {
                const parent = node.parent!;
                isOnlyCalled &&= cs.isInvocationExpression(parent) && parent.expression === node;
            }
        });
        return isOnlyCalled;
    }

    private _overload(method: cs.MethodDeclaration, callback: cs.ParameterDeclaration): cs.MethodDeclaration {
        const type = callback.type as cs.FunctionTypeNode;
        const parameterTypes = type.parameterTypes.slice(0, -2);
        const overload: cs.MethodDeclaration = { ...method, tsSymbol: undefined };
        overload.parameters = method.parameters.map(p =>
            p === callback ? { ...p, parent: overload, type: { ...type, parameterTypes } } : { ...p, parent: overload }
        );
        const body = csf.block(overload, []);
        const access = csf.memberAccess(null!, csf.thisLiteral(null!), method.name);
        access.tsSymbol = method.tsSymbol;
        const call = csf.invocation(body, access, []);
        call.arguments = method.parameters.map(p =>
            p === callback ? this._completeCallback(call, callback) : csf.identifier(call, p.name)
        );
        const isVoid = cs.isPrimitiveTypeNode(method.returnType) && method.returnType.type === cs.PrimitiveType.Void;
        body.statements = [
            isVoid
                ? csf.expressionStatement(body, call)
                : ({ nodeType: cs.SyntaxKind.ReturnStatement, parent: body, expression: call } as cs.ReturnStatement)
        ];
        overload.body = body;
        return overload;
    }

    /** `(a0, a1, a2) => callback(a0)` */
    private _completeCallback(parent: cs.Node, callback: cs.ParameterDeclaration): cs.LambdaExpression {
        const type = callback.type as cs.FunctionTypeNode;
        const lambda: cs.LambdaExpression = {
            nodeType: cs.SyntaxKind.LambdaExpression,
            parent,
            parameters: [],
            body: null!,
            returnType: type.returnType
        };
        lambda.parameters = type.parameterTypes.map((t, i) =>
            csf.parameterDeclaration(lambda, `a${i}`, false, false, t)
        );
        const call = csf.invocation(lambda, csf.identifier(null!, callback.name), []);
        call.arguments = lambda.parameters.slice(0, -2).map(p => csf.identifier(call, p.name));
        lambda.body = call;
        return lambda;
    }
}
