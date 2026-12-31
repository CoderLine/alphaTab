import type EmitterContextBase from '../EmitterContextBase';
import * as cs from '../ir/Ir';
import { findTagWithComment, JsDocTag } from '../jsDocTags';
import { NumericTypeNodes } from '../numeric/NumericTypeNodes';
import * as ts from '../typescript';
import type { IrPass } from './IrPass';

/**
 * Keeps the numeric family types (`int32`, `uint8`, ...) off the public API of the library.
 *
 * The aliases exist only inside the programs of this repository: a member that exposes one is
 * valid C#/Kotlin, but its `.d.ts` declaration names a type app developers do not have. Every
 * declaration that is emitted as public or protected, in a public type of a non-internal source
 * root, must therefore use `number`. Internal source roots (alphaSynth), test files and the shared
 * runtime are exempt: lists of whole numbers and the elements of typed arrays are public in C# and Kotlin.
 * Runs after `RewriteVisibilitiesPass`, on the emitted visibilities.
 */
export class NumericApiPass implements IrPass {
    public readonly name = 'numeric-api';

    public run(files: readonly cs.SourceFile[], context: EmitterContextBase): void {
        for (const file of files) {
            const tsFile = file.tsNode as ts.SourceFile | undefined;
            if (!tsFile || this._isExempt(context, tsFile.fileName)) {
                continue;
            }
            for (const declaration of file.namespace.declarations) {
                this._checkType(context, declaration);
            }
        }
    }

    private _isExempt(context: EmitterContextBase, fileName: string): boolean {
        return (
            context.layout.isInternal(fileName) || context.layout.isRuntime(fileName) || context.layout.isTest(fileName)
        );
    }

    private _checkType(context: EmitterContextBase, declaration: cs.NamespaceMember | cs.ClassMember): void {
        if (!NumericApiPass._isVisible((declaration as cs.NamedTypeDeclaration).visibility)) {
            return;
        }
        switch (declaration.nodeType) {
            case cs.SyntaxKind.ClassDeclaration:
            case cs.SyntaxKind.InterfaceDeclaration:
                for (const member of (declaration as cs.ClassDeclaration | cs.InterfaceDeclaration).members) {
                    this._checkMember(context, member);
                }
                break;
            case cs.SyntaxKind.DelegateDeclaration:
                this._report(context, declaration.tsNode);
                break;
        }
    }

    private _checkMember(context: EmitterContextBase, member: cs.ClassMember | cs.InterfaceMember): void {
        switch (member.nodeType) {
            case cs.SyntaxKind.ClassDeclaration:
            case cs.SyntaxKind.InterfaceDeclaration:
            case cs.SyntaxKind.EnumDeclaration:
            case cs.SyntaxKind.DelegateDeclaration:
                this._checkType(context, member as cs.NamespaceMember);
                return;
        }
        const visibility = (member as cs.MemberDeclaration).visibility;
        if (visibility !== undefined && !NumericApiPass._isVisible(visibility)) {
            return;
        }
        this._report(context, member.tsNode);
    }

    /** Reports `tsNode` when the written types of its signature name a family type. */
    private _report(context: EmitterContextBase, tsNode: ts.Node | undefined): void {
        // a member marked `@internal web` is not in the `.d.ts`
        if (!tsNode || findTagWithComment(tsNode, JsDocTag.internal, c => c === 'web')) {
            return;
        }
        const types = context.types;
        const typeNodes: (ts.Node | undefined)[] = [];
        if (ts.isTypeAliasDeclaration(tsNode)) {
            typeNodes.push(tsNode.type);
        } else if (ts.isFunctionLike(tsNode)) {
            typeNodes.push(tsNode.type);
            for (const p of tsNode.parameters) {
                typeNodes.push((p as ts.ParameterDeclaration).type);
            }
        } else if (
            ts.isPropertyDeclaration(tsNode) ||
            ts.isPropertySignatureDeclaration(tsNode) ||
            ts.isParameterDeclaration(tsNode)
        ) {
            typeNodes.push(tsNode.type);
        }
        if (typeNodes.some(t => NumericTypeNodes.containsFamilyType(types, t))) {
            const name = (tsNode as ts.NamedDeclaration).name;
            context.addTsNodeDiagnostics(
                name ?? tsNode,
                'Numeric family types (int32, uint8, float32, ...) are internal: a public or protected member must use number. Mark the member @internal.',
                ts.DiagnosticCategory.Error
            );
        }
    }

    private static _isVisible(visibility: cs.Visibility): boolean {
        return visibility === cs.Visibility.Public || visibility === cs.Visibility.Protected;
    }
}
