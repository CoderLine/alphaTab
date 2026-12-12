import type EmitterContextBase from '../EmitterContextBase';
import * as cs from '../ir/Ir';
import { IrNumericKinds } from '../numeric/IrNumericKinds';
import { isInt32Family, NumericKind } from '../numeric/NumericKind';
import * as ts from '../typescript';
import type { IrPass } from './IrPass';

/**
 * Checks the numeric invariants of the finished IR and reports a violation as an
 * internal transpiler error. Both would compile on the targets but compute
 * something different from JavaScript, so they point to a bug in the conversion
 * step, not in the TypeScript source:
 *
 * 1. No `/` between two 32-bit integer operands: JS division is never an integer
 *    division.
 * 2. No 32-bit integer flows into a `double` slot without a conversion. The slots
 *    checked are typed declarations (locals, fields, properties), `=` assignments
 *    to a `number`, returns from a `double` method or lambda, and arguments for a
 *    `number` parameter of a transpiled function. Integer constants (`0`, `-1`)
 *    are exempt: they convert without loss, implicitly in C# and by a `.0` suffix
 *    in Kotlin.
 *
 * Runs last in both pipelines, after every pass that rewrites expressions.
 */
export class NumericInvariantPass implements IrPass {
    public readonly name = 'numeric-invariants';

    public run(files: readonly cs.SourceFile[], context: EmitterContextBase): void {
        // shared across files: `TypeReference.reference` links into declarations of other files
        const seen = new Set<cs.Node>();
        for (const file of files) {
            this._walk(file, context, seen);
        }
    }

    private _walk(root: cs.Node, context: EmitterContextBase, seen: Set<cs.Node>): void {
        const stack: cs.Node[] = [root];
        while (stack.length > 0) {
            const node = stack.pop()!;
            if (seen.has(node)) {
                continue;
            }
            seen.add(node);
            this._check(node, context);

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
                            stack.push(item as cs.Node);
                        }
                    }
                } else if (typeof value === 'object' && 'nodeType' in (value as object)) {
                    stack.push(value as cs.Node);
                }
            }
        }
    }

    private _check(node: cs.Node, context: EmitterContextBase): void {
        switch (node.nodeType) {
            case cs.SyntaxKind.BinaryExpression: {
                const bin = node as cs.BinaryExpression;
                if (
                    (bin.operator === '/' || bin.operator === '/=') &&
                    isInt32Family(IrNumericKinds.kindOf(context, bin.left)) &&
                    isInt32Family(IrNumericKinds.kindOf(context, bin.right))
                ) {
                    NumericInvariantPass._report(context, bin, 'integer division');
                }
                if (bin.operator === '=' && IrNumericKinds.kindOf(context, bin.left) === NumericKind.Double) {
                    this._checkDoubleSlot(context, bin.right);
                }
                break;
            }
            case cs.SyntaxKind.VariableDeclaration:
            case cs.SyntaxKind.FieldDeclaration:
            case cs.SyntaxKind.PropertyDeclaration: {
                const declaration = node as cs.VariableDeclaration | cs.FieldDeclaration | cs.PropertyDeclaration;
                if (declaration.initializer && NumericInvariantPass._isDoubleType(declaration.type)) {
                    this._checkDoubleSlot(context, declaration.initializer);
                }
                break;
            }
            case cs.SyntaxKind.ReturnStatement: {
                const statement = node as cs.ReturnStatement;
                if (
                    statement.expression &&
                    NumericInvariantPass._isDoubleType(NumericInvariantPass._returnType(statement))
                ) {
                    this._checkDoubleSlot(context, statement.expression);
                }
                break;
            }
            case cs.SyntaxKind.InvocationExpression:
                this._checkArguments(context, node as cs.InvocationExpression);
                break;
        }
    }

    private _checkDoubleSlot(context: EmitterContextBase, value: cs.Expression): void {
        if (isInt32Family(IrNumericKinds.kindOf(context, value)) && !IrNumericKinds.isIntegerConstant(value)) {
            NumericInvariantPass._report(context, value, 'integer stored into a double slot without a conversion');
        }
    }

    /** Arguments for `number` parameters, where the callee is a transpiled function and the arguments map 1:1. */
    private _checkArguments(context: EmitterContextBase, invocation: cs.InvocationExpression): void {
        const call = invocation.tsNode;
        if (!call || !ts.isCallExpression(call) || call.arguments.length !== invocation.arguments.length) {
            return;
        }
        const declaration = context.types.getSignatureDeclaration(context.types.getResolvedSignature(call));
        if (!declaration || ts.isJSDocSignature(declaration) || declaration.getSourceFile().isDeclarationFile) {
            return;
        }
        for (let i = 0; i < invocation.arguments.length && i < declaration.parameters.length; i++) {
            const parameter = declaration.parameters[i];
            if (parameter.dotDotDotToken) {
                break;
            }
            if (context.numericKinds.declaredKindOf(parameter) === NumericKind.Double) {
                this._checkDoubleSlot(context, invocation.arguments[i]);
            }
        }
    }

    private static _isDoubleType(type: cs.TypeNode | undefined): boolean {
        return !!type && cs.isPrimitiveTypeNode(type) && type.type === cs.PrimitiveType.Double;
    }

    private static _returnType(statement: cs.ReturnStatement): cs.TypeNode | undefined {
        let current = statement.parent;
        while (current) {
            switch (current.nodeType) {
                case cs.SyntaxKind.MethodDeclaration:
                    return (current as cs.MethodDeclaration).returnType;
                case cs.SyntaxKind.LambdaExpression:
                    return (current as cs.LambdaExpression).returnType;
                case cs.SyntaxKind.LocalFunction:
                    return (current as cs.LocalFunctionDeclaration).returnType;
                case cs.SyntaxKind.PropertyDeclaration:
                    return (current as cs.PropertyDeclaration).type;
                case cs.SyntaxKind.ConstructorDeclaration:
                case cs.SyntaxKind.ClassDeclaration:
                    return undefined;
            }
            current = current.parent;
        }
        return undefined;
    }

    private static _report(context: EmitterContextBase, node: cs.Node, what: string): void {
        context.addNodeDiagnostics(
            node,
            `Internal transpiler error (numeric invariant): ${what}`,
            ts.DiagnosticCategory.Error
        );
    }
}
