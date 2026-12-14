/**
 * This file contains an emitter which generates classes to clone
 * any data models following certain rules.
 */

import path from 'node:path';
import type { Emitter } from '@coderline/alphatab-transpiler/src/TranspilerBase';
import * as ts from 'typescript/ast';
import * as factory from 'typescript/ast/factory';
import type { EmitContext } from 'typescript/sync';
import createEmitter, {
    createGeneratorContext,
    createNamedImport,
    type GeneratedType,
    type GeneratorContext,
    generateFile
} from './EmitterBase';
import { findGeneratedModule } from './Serializer.common';
import { getTypeWithNullableInfo, type TypeWithNullableInfo, toImportPath } from './TypeSchema';

function createDefaultJsonTypeNode(type: TypeWithNullableInfo, isNullable: boolean): ts.TypeNode {
    if (isNullable) {
        const notNullable = createDefaultJsonTypeNode(type, false);
        return factory.createUnionTypeNode([
            notNullable,
            factory.createLiteralTypeNode(factory.createKeywordExpression(ts.SyntaxKind.NullKeyword))
        ]);
    }

    return type.createTypeNode();
}

function createJsonTypeNode(
    typeInfo: TypeWithNullableInfo,
    importer: (name: string, module: string) => void
): ts.TypeNode | undefined {
    if (typeInfo.isEnumType) {
        importer(typeInfo.typeAsString, typeInfo.modulePath);

        return factory.createUnionTypeNode([
            typeInfo.createTypeNode(),
            factory.createTypeOperatorNode(
                ts.SyntaxKind.KeyOfKeyword,
                factory.createTypeQueryNode(factory.createIdentifier(typeInfo.typeAsString))
            ),
            factory.createTypeReferenceNode(factory.createIdentifier('Lowercase'), [
                factory.createTypeOperatorNode(
                    ts.SyntaxKind.KeyOfKeyword,
                    factory.createTypeQueryNode(factory.createIdentifier(typeInfo.typeAsString))
                )
            ])
        ]);
    }

    if (typeInfo.isArray) {
        const arrayItemType = typeInfo.arrayItemType;
        if (arrayItemType) {
            const result = createJsonTypeNode(arrayItemType, importer);
            if (result) {
                return factory.createArrayTypeNode(result);
            }
            return factory.createArrayTypeNode(createDefaultJsonTypeNode(arrayItemType, false));
        }
        return undefined;
    }

    if (!typeInfo.isPrimitiveType && typeInfo.isUnionType) {
        const types: ts.TypeNode[] = [];
        for (const type of typeInfo.unionTypes!) {
            const mapped = createJsonTypeNode(type, importer);
            if (mapped) {
                types.push(mapped);
            } else {
                types.push(createDefaultJsonTypeNode(type, false));
            }
        }
        return factory.createUnionTypeNode(types);
    }
    if (typeInfo.modulePath) {
        const isOwnType = typeInfo.isOwnType;

        if (isOwnType) {
            const isGeneratedJsonDeclaration = typeInfo.jsDocTags?.some(t => t.tagName.text === 'json_declaration');
            if (isGeneratedJsonDeclaration) {
                importer(
                    `${typeInfo.typeAsString}Json`,
                    findGeneratedModule(typeInfo.modulePath, `${typeInfo.typeAsString}Json`)
                );
            } else {
                importer(`${typeInfo.typeAsString}Json`, typeInfo.modulePath);
            }
        }

        let args: ts.TypeNode[] | undefined = undefined;
        if (typeInfo.typeArguments) {
            args = [];
            for (const arg of typeInfo.typeArguments) {
                const mapped = createJsonTypeNode(arg, importer);

                if (mapped) {
                    args.push(mapped);
                } else {
                    args.push(createDefaultJsonTypeNode(arg, arg.isNullable));
                }
            }
        }

        const symbolType: ts.TypeNode = factory.createTypeReferenceNode(
            factory.createIdentifier(typeInfo.typeAsString + (isOwnType ? 'Json' : '')),
            args
        );

        return symbolType;
    }
    return undefined;
}

function cloneJsDoc<T extends ts.Node>(emitContext: EmitContext, node: T, source: ts.Node, additionalTags: string[]): T {
    // A JSDoc node spans its host's leading trivia, which can hold further comments.
    const sourceText = source.getSourceFile().text;
    const commentRanges = ts.getLeadingCommentRanges(sourceText, source.pos) ?? [];
    const docs = ts
        .getJSDocCommentsAndTags(source)
        .filter(d => ts.isJSDoc(d))
        .map(d => {
            const range = commentRanges.find(r => r.end === d.end)!;
            return sourceText.substring(range.pos, range.end);
        });

    for (let text of docs) {
        if (text.startsWith('/**')) {
            text = text
                .substring(2, text.length - 2)
                .split('\n')
                .map(l => ` ${l.trimStart()}`)
                .join('\n')
                .trimStart();

            for (const tag of additionalTags) {
                if (!text.includes(tag)) {
                    text += `* ${tag}\n `;
                }
            }
        }

        emitContext.addSyntheticLeadingComment(node, ts.SyntaxKind.MultiLineCommentTrivia, text, true, false);
    }

    return node;
}

function createJsonMember(
    context: GeneratorContext,
    emitContext: EmitContext,
    input: ts.PropertyDeclaration | ts.GetAccessorDeclaration,
    importer: (name: string, module: string) => void
): ts.TypeElement {
    const typeInfo = getTypeWithNullableInfo(
        context,
        input.type ?? context.checker.getTypeAtLocation(input.name),
        true,
        false,
        undefined
    );
    const type = createJsonTypeNode(typeInfo, importer) ?? typeInfo.createTypeNode();

    const prop = factory.createPropertySignatureDeclaration(
        undefined,
        ts.getSynthesizedDeepClone(input.name),
        factory.createToken(ts.SyntaxKind.QuestionToken),
        type
    );

    return cloneJsDoc(emitContext, prop, input, []);
}

function createJsonMembers(
    context: GeneratorContext,
    emitContext: EmitContext,
    input: ts.ClassDeclaration | ts.InterfaceDeclaration,
    importer: (name: string, module: string) => void
): ts.TypeElement[] {
    const hasMatchingSetter = (name: string): boolean =>
        input.members.some(m => ts.isSetAccessorDeclaration(m) && (m.name as ts.Identifier).text === name);

    return input.members
        .filter(
            m =>
                (ts.isPropertyDeclaration(m) || ts.isGetAccessorDeclaration(m)) &&
                !m.modifiers?.find(m => m.kind === ts.SyntaxKind.StaticKeyword) &&
                !ts.getJSDocTags(m).find(t => t.tagName.text === 'json_ignore') &&
                (!ts.isGetAccessorDeclaration(m) || hasMatchingSetter((m.name as ts.Identifier).text))
        )
        .map(m => createJsonMember(context, emitContext, m as ts.PropertyDeclaration | ts.GetAccessorDeclaration, importer));
}

/**
 * Generates the JSON declaration of a class, and records it and every JSON declaration it imports in
 * `jsonTypes` (name to module).
 */
function generateJsonDeclaration(
    context: GeneratorContext,
    input: ts.ClassDeclaration | ts.InterfaceDeclaration,
    jsonTypes: Map<string, string>
): GeneratedType {
    console.log(`Writing JSON Type Declaration for ${input.name!.text}`);
    const name = `${input.name!.text}Json`;
    const statements: ts.Statement[] = [];
    const emitContext = context.api.printer.createEmitContext();

    const imported = new Set<string>();
    function importer(name: string, module: string) {
        if (imported.has(name)) {
            return;
        }
        imported.add(name);

        if (name.endsWith('Json')) {
            jsonTypes.set(name, module);
        }

        statements.push(createNamedImport(name, module));
    }

    statements.push(
        cloneJsDoc(
            emitContext,
            factory.createInterfaceDeclaration(
                [factory.createToken(ts.SyntaxKind.ExportKeyword)],
                factory.createIdentifier(name),
                undefined,
                undefined,
                createJsonMembers(context, emitContext, input, importer)
            ),
            input,
            ['@target web']
        )
    );

    const modulePath = toImportPath(path.relative(context.projectDir, path.resolve(input.getSourceFile().fileName)));
    jsonTypes.set(name, findGeneratedModule(modulePath, name));
    return { name, source: { statements, emitContext } };
}

const emitWithIndex: Emitter['emit'] = (program, diagnostics, layout, api) => {
    const jsonTypes = new Map<string, string>();
    createEmitter('json_declaration', (context, input) => generateJsonDeclaration(context, input, jsonTypes))(
        program,
        diagnostics,
        layout,
        api
    );

    const statements = Array.from(jsonTypes.entries()).map(([name, module]) =>
        factory.createExportDeclaration(
            undefined,
            true,
            factory.createNamedExports([factory.createExportSpecifier(false, undefined, factory.createIdentifier(name))]),
            factory.createStringLiteral(module, ts.TokenFlags.None)
        )
    );

    generateFile(
        createGeneratorContext(program, api, layout.projectDir),
        { statements },
        '_jsonbarrel.ts'
    );
};
export default emitWithIndex;
