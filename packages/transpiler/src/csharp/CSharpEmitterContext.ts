import ts from '@typescript/typescript6';
import EmitterContextBase from '../EmitterContextBase';
import * as cs from '../ir/Ir';

/**
 * C#-specific emitter context: holds whole-program facts only the C#
 * printer needs.
 */
export default class CSharpEmitterContext extends EmitterContextBase {
    private _interfacePropertyImplementations: Set<ts.Declaration> | undefined;

    /**
     * Whether `declaration` is the class member that implements a property of an
     * interface, including members a base class contributes to an interface its
     * subclass implements. C# only accepts properties as implementations of
     * interface properties.
     */
    public isInterfacePropertyImplementation(declaration: ts.Node): boolean {
        this._interfacePropertyImplementations ??= this._collectInterfacePropertyImplementations();
        return this._interfacePropertyImplementations.has(declaration as ts.Declaration);
    }

    private _collectInterfacePropertyImplementations(): Set<ts.Declaration> {
        const implementations = new Set<ts.Declaration>();
        for (const type of this.symbols.iterateRegisteredTypes()) {
            const classNode = type.tsNode;
            if (!cs.isClassDeclaration(type) || !classNode || !ts.isClassDeclaration(classNode)) {
                continue;
            }

            const classType = this.typeChecker.getTypeAtLocation(classNode);
            for (const clause of classNode.heritageClauses ?? []) {
                if (clause.token !== ts.SyntaxKind.ImplementsKeyword) {
                    continue;
                }
                for (const interfaceNode of clause.types) {
                    const interfaceType = this.typeChecker.getTypeAtLocation(interfaceNode);
                    for (const interfaceProperty of this.typeChecker.getPropertiesOfType(interfaceType)) {
                        const member = this.typeChecker.getPropertyOfType(classType, interfaceProperty.name);
                        for (const d of member?.declarations ?? []) {
                            implementations.add(d);
                        }
                    }
                }
            }
        }
        return implementations;
    }
}
