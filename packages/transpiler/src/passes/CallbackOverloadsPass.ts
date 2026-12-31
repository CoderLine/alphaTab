import type EmitterContextBase from '../EmitterContextBase';
import * as cs from '../ir/Ir';
import * as csf from '../ir/IrFactory';
import type * as ts from '../typescript';
import type { IrPass } from './IrPass';
import { walkIr } from './walkIr';

/**
 * The callbacks of JavaScript's collections take the element, its index and the collection, and accept a function
 * with fewer parameters. C# and Kotlin do not, so every method of the shared runtime with such a callback gets an
 * overload for a callback without index and collection, which calls the complete method. For all other callbacks
 * the missing parameters are written (`Functions.ts`).
 *
 * In Kotlin the complete method is internal, and `inline` if it only calls its callback: the index would be an object
 * for every element otherwise.
 */
export class CallbackOverloadsPass implements IrPass {
    public readonly name = 'callback-overloads';

    public run(files: readonly cs.SourceFile[], context: EmitterContextBase): void {
        for (const file of files) {
            if (!context.layout.isRuntime((file.tsNode as ts.SourceFile).fileName)) {
                continue;
            }
            for (const declaration of file.namespace.declarations) {
                if (cs.isClassDeclaration(declaration)) {
                    this._addOverloads(declaration, context.targetTag === 'kotlin');
                }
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
                continue;
            }
            members.push(this._overload(member, callback));
            if (isKotlin) {
                member.isInline = CallbackOverloadsPass._isOnlyCalled(member, callback);
                member.visibility = cs.Visibility.Internal;
            }
        }
        owner.members = members;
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
