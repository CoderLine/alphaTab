import * as definitions from '@coderline/alphatab-alphatex/definitions';

import {
    type ClassElement,
    type Expression,
    getNameOfDeclaration,
    isClassDeclaration,
    isPropertyDeclaration,
    type Node,
    NodeFlags,
    type PropertyDeclaration,
    SyntaxKind,
    TokenFlags,
    type Visitor,
    visitEachChild
} from 'typescript/ast';
import * as factory from 'typescript/ast/factory';
import { API } from 'typescript/sync';
import fs from 'node:fs';
import path from 'node:path';
import child_process from 'node:child_process';
import type {
    MetadataTagDefinition,
    ParameterDefinition,
    PropertyDefinition,
    SignatureDefinition
} from '@coderline/alphatab-alphatex/types';
import {
    alphaTexMappedEnumLookup,
    alphaTexMappedEnumMapping,
    type AlphaTexMappedEnumMappingEntry,
    type AlphaTexMappedEnumName
} from '@coderline/alphatab-alphatex/enum';

import * as alphaTab from '@coderline/alphatab';

type LanguageDefinitionsVisitorContext = {
    foundDefinitions: boolean;
    foundScoreMetaDataSignatures: boolean;
    foundStaffMetaDataSignatures: boolean;
    foundStructuralMetaDataSignatures: boolean;
    foundBarMetaDataSignatures: boolean;
    foundMetaDataProperties: boolean;
    foundDurationChangeProperties: boolean;
    foundBeatProperties: boolean;
    foundNoteProperties: boolean;
};

function createStringLiteral(text: string) {
    return factory.createStringLiteral(text, TokenFlags.None);
}

function createNull() {
    return factory.createKeywordExpression(SyntaxKind.NullKeyword);
}

function createStaticCall(className: string, method: string, args: Expression[]) {
    return factory.createCallExpression(
        factory.createPropertyAccessExpression(
            factory.createIdentifier(className),
            undefined,
            factory.createIdentifier(method),
            NodeFlags.None
        ),
        undefined,
        undefined,
        args,
        NodeFlags.None
    );
}

function createPublicStaticReadonly() {
    return [
        factory.createToken(SyntaxKind.PublicKeyword),
        factory.createToken(SyntaxKind.StaticKeyword),
        factory.createToken(SyntaxKind.ReadonlyKeyword)
    ];
}

function createAlphaTexParameterDefinition(e: ParameterDefinition) {
    const typeArray = Array.isArray(e.type) ? e.type : [e.type];
    if (e.allowAllStringTypes) {
        switch (typeArray[0]) {
            case alphaTab.importer.alphaTex.AlphaTexNodeType.Ident:
                typeArray.push(alphaTab.importer.alphaTex.AlphaTexNodeType.String);
                break;
            case alphaTab.importer.alphaTex.AlphaTexNodeType.String:
                typeArray.push(alphaTab.importer.alphaTex.AlphaTexNodeType.Ident);
                break;
        }
    }
    if (e.parseMode === alphaTab.importer.alphaTex.ArgumentListParseTypesMode.RequiredAsValueList) {
        typeArray.push(alphaTab.importer.alphaTex.AlphaTexNodeType.Arguments);
    }

    const args: Expression[] = [
        factory.createArrayLiteralExpression(typeArray.map(t => createNumericLiteral(t))),
        createNumericLiteral(e.parseMode)
    ];

    if (e.values && !e.valuesOnlyForCompletion) {
        args.push(factory.createArrayLiteralExpression(e.values.map(v => createStringLiteral(v.name.toLowerCase()))));
    }

    if (e.reservedIdentifiers) {
        if (args.length === 2) {
            args.push(createNull());
        }
        args.push(
            factory.createArrayLiteralExpression(e.reservedIdentifiers.map(v => createStringLiteral(v.toLowerCase())))
        );
    }

    return factory.createArrayLiteralExpression(args);
}

function createAlphaTexSignatureDefinition(e: SignatureDefinition) {
    const params: Expression[] = [...e.parameters.map(createAlphaTexParameterDefinition)];
    if (e.strict) {
        params.unshift(createNull());
    }
    return factory.createArrayLiteralExpression(params);
}

function updateMetaDataSignatures(element: PropertyDeclaration, definitions: Map<string, MetadataTagDefinition>) {
    console.log(`Start update of ${element.name.getText()}`);

    const sigs = createStaticCall('AlphaTex1LanguageDefinitions', '_signatures', [
        factory.createArrayLiteralExpression(
            Array.from(definitions.values()).map(d =>
                factory.createArrayLiteralExpression([
                    createStringLiteral(d.tag.substring(1).toLowerCase()),
                    d.signatures.length === 1 && d.signatures[0].parameters.length === 0
                        ? createNull()
                        : factory.createArrayLiteralExpression(d.signatures.map(createAlphaTexSignatureDefinition))
                ])
            ),
            true
        )
    ]);

    return factory.updatePropertyDeclaration(
        element,
        element.modifiers,
        element.name,
        element.postfixToken,
        element.type,
        sigs
    );
}

function createAlphaTexPropertyDefinition(p: PropertyDefinition) {
    return factory.createArrayLiteralExpression([
        createStringLiteral(p.property.toLowerCase()),
        p.signatures.length === 1 && p.signatures[0].parameters.length === 0
            ? createNull()
            : factory.createArrayLiteralExpression(p.signatures.map(createAlphaTexSignatureDefinition))
    ]);
}

function updateMetaDataProperties(element: PropertyDeclaration, tags: Map<string, MetadataTagDefinition>) {
    console.log(`Start update of ${element.name.getText()}`);

    const props = createStaticCall('AlphaTex1LanguageDefinitions', '_metaProps', [
        factory.createArrayLiteralExpression(
            Array.from(tags.values()).map(d =>
                factory.createArrayLiteralExpression([
                    createStringLiteral(d.tag.substring(1).toLowerCase()),
                    d.properties === undefined
                        ? createNull()
                        : factory.createArrayLiteralExpression(
                              Array.from(d.properties.values()).map(createAlphaTexPropertyDefinition)
                          )
                ])
            ),
            true
        )
    ]);

    return factory.updatePropertyDeclaration(
        element,
        element.modifiers,
        element.name,
        element.postfixToken,
        element.type,
        props
    );
}

function updateProperties(element: PropertyDeclaration, props: Map<string, PropertyDefinition>) {
    console.log(`Start update of ${element.name.getText()}`);

    const expr = createStaticCall('AlphaTex1LanguageDefinitions', '_props', [
        factory.createArrayLiteralExpression(
            Array.from(props.values()).map(d => createAlphaTexPropertyDefinition(d)),
            true
        )
    ]);

    return factory.updatePropertyDeclaration(
        element,
        element.modifiers,
        element.name,
        element.postfixToken,
        element.type,
        expr
    );
}

function languageDefinitionsVisitor<TNode extends Node>(
    node: TNode,
    context: LanguageDefinitionsVisitorContext,
    visitor: Visitor
): TNode {
    if (isClassDeclaration(node) && node.name?.text === 'AlphaTex1LanguageDefinitions') {
        context.foundDefinitions = true;
        return visitEachChild(node, visitor);
    }
    if (isPropertyDeclaration(node)) {
        switch (node.name.getText()) {
            case 'scoreMetaDataSignatures':
                context.foundScoreMetaDataSignatures = true;
                return updateMetaDataSignatures(node, definitions.scoreMetaData) as unknown as TNode;
            case 'staffMetaDataSignatures':
                context.foundStaffMetaDataSignatures = true;
                return updateMetaDataSignatures(node, definitions.staffMetaData) as unknown as TNode;
            case 'structuralMetaDataSignatures':
                context.foundStructuralMetaDataSignatures = true;
                return updateMetaDataSignatures(node, definitions.structuralMetaData) as unknown as TNode;
            case 'barMetaDataSignatures':
                context.foundBarMetaDataSignatures = true;
                return updateMetaDataSignatures(node, definitions.barMetaData) as unknown as TNode;
            case 'metaDataProperties':
                context.foundMetaDataProperties = true;
                return updateMetaDataProperties(node, definitions.allMetadata) as unknown as TNode;
            case 'durationChangeProperties':
                context.foundDurationChangeProperties = true;
                return updateProperties(node, definitions.durationChangeProperties) as unknown as TNode;
            case 'beatProperties':
                context.foundBeatProperties = true;
                return updateProperties(node, definitions.beatProperties) as unknown as TNode;
            case 'noteProperties':
                context.foundNoteProperties = true;
                return updateProperties(node, definitions.noteProperties) as unknown as TNode;
        }
    }
    return node;
}

async function generateFile(alphaTabRelativeFile: string, visitor: Visitor) {
    const fullFile = path.resolve(import.meta.dirname, '../../alphatab/src/', alphaTabRelativeFile);
    const api = new API({ cwd: import.meta.dirname });
    try {
        using retained = api.createSourceFile('file.ts', await fs.promises.readFile(fullFile, 'utf-8'));
        const source = visitEachChild(retained.sourceFile, visitor);
        await fs.promises.writeFile(fullFile, api.printer.printFile(source));
    } finally {
        api.close();
    }

    child_process.execSync(`npx @biomejs/biome format --write "${fullFile}"`);
}

async function generateLanguageDefinitions() {
    const ctx: LanguageDefinitionsVisitorContext = {
        foundBarMetaDataSignatures: false,
        foundDefinitions: false,
        foundMetaDataProperties: false,
        foundScoreMetaDataSignatures: false,
        foundStaffMetaDataSignatures: false,
        foundStructuralMetaDataSignatures: false,
        foundDurationChangeProperties: false,
        foundBeatProperties: false,
        foundNoteProperties: false
    };
    const visitor = (node: Node) => languageDefinitionsVisitor(node, ctx, visitor);

    await generateFile('importer/alphaTex/AlphaTex1LanguageDefinitions.ts', visitor);
    const error = Object.values(ctx).includes(false);
    if (error) {
        throw new Error(
            `AlphaTex1LanguageDefinitions.ts changed unexpectedly, some props are missing: ${JSON.stringify(ctx)}`
        );
    }
}

type EnumMappingsVisitorContext = {
    foundEnumMappings: boolean;
};

function generateEnumMapping(type: AlphaTexMappedEnumName) {
    return [
        factory.createPropertyDeclaration(
            createPublicStaticReadonly(),
            factory.createIdentifier(type.substring(0, 1).toLowerCase() + type.substring(1)),
            undefined,
            undefined,
            factory.createNewExpression(
                factory.createIdentifier('Map'),
                [
                    factory.createKeywordTypeNode(SyntaxKind.StringKeyword),
                    factory.createTypeReferenceNode(factory.createIdentifier(type))
                ],
                [
                    factory.createArrayLiteralExpression([
                        ...Object.entries(alphaTexMappedEnumMapping[type])
                            .filter(e => e[1] !== null)
                            .map(e =>
                                factory.createArrayLiteralExpression([
                                    createStringLiteral(e[1]!.snippet.toLowerCase()),
                                    createNumericLiteral((alphaTexMappedEnumLookup[type] as any)[e[0]])
                                ])
                            ),
                        ...Object.entries(alphaTexMappedEnumMapping[type])
                            .filter(e => e[1]?.aliases)
                            .flatMap(e =>
                                e[1]!.aliases!.map(a =>
                                    factory.createArrayLiteralExpression([
                                        createStringLiteral(a.toLowerCase()),
                                        createNumericLiteral((alphaTexMappedEnumLookup[type] as any)[e[0]])
                                    ])
                                )
                            )
                    ])
                ]
            )
        ),
        factory.createPropertyDeclaration(
            createPublicStaticReadonly(),
            factory.createIdentifier(`${type.substring(0, 1).toLowerCase() + type.substring(1)}Reversed`),
            undefined,
            undefined,
            createStaticCall('AlphaTex1EnumMappings', '_reverse', [
                factory.createPropertyAccessExpression(
                    factory.createIdentifier('AlphaTex1EnumMappings'),
                    undefined,
                    factory.createIdentifier(`${type.substring(0, 1).toLowerCase() + type.substring(1)}`),
                    NodeFlags.None
                )
            ])
        )
    ];
}

function generateKeySignaturesReversed(name: string, selectMapping: (entry: AlphaTexMappedEnumMappingEntry) => string) {
    return factory.createPropertyDeclaration(
        createPublicStaticReadonly(),
        factory.createIdentifier(name),
        undefined,
        undefined,
        factory.createNewExpression(
            factory.createIdentifier('Map'),
            [
                factory.createTypeReferenceNode(factory.createIdentifier('KeySignature')),
                factory.createKeywordTypeNode(SyntaxKind.StringKeyword)
            ],
            [
                factory.createArrayLiteralExpression([
                    ...Object.entries(alphaTexMappedEnumMapping.KeySignature)
                        .filter(e => e[1] !== null)
                        .map(e =>
                            factory.createArrayLiteralExpression([
                                createNumericLiteral((alphaTexMappedEnumLookup.KeySignature as any)[e[0]]),
                                createStringLiteral(selectMapping(e[1]))
                            ])
                        )
                ])
            ]
        )
    );
}

function enumMappingsVisitor<TNode extends Node>(node: TNode, context: EnumMappingsVisitorContext): TNode | undefined {
    if (isClassDeclaration(node) && node.name?.text === 'AlphaTex1EnumMappings') {
        context.foundEnumMappings = true;
        const members = node.members.filter((m: ClassElement) => getNameOfDeclaration(m)?.getText().startsWith('_'));
        members.push(
            ...Object.keys(alphaTexMappedEnumMapping).flatMap(e => generateEnumMapping(e as AlphaTexMappedEnumName))
        );

        members.push(
            generateKeySignaturesReversed('keySignaturesMinorReversed', (entry: AlphaTexMappedEnumMappingEntry) => {
                return entry!.aliases!.find(a => a.endsWith('minor'))!;
            })
        );
        members.push(
            generateKeySignaturesReversed('keySignaturesMajorReversed', (entry: AlphaTexMappedEnumMappingEntry) => {
                return entry!.snippet.toLowerCase();
            })
        );

        return factory.updateClassDeclaration(
            node,
            node.modifiers,
            node.name,
            node.typeParameters,
            node.heritageClauses,
            members
        ) as unknown as TNode;
    }
    return node;
}

async function generateEnumMappings() {
    const ctx: EnumMappingsVisitorContext = {
        foundEnumMappings: false
    };
    const visitor = (node: Node) => enumMappingsVisitor(node, ctx);

    await generateFile('importer/alphaTex/AlphaTex1EnumMappings.ts', visitor);

    const error = Object.values(ctx).includes(false);
    if (error) {
        throw new Error(
            `AlphaTex1EnumMappings.ts changed unexpectedly, some props are missing: ${JSON.stringify(ctx)}`
        );
    }
}

export async function generateParser() {
    await generateLanguageDefinitions();
    await generateEnumMappings();
}
function createNumericLiteral(value: number): Expression {
    if (value < 0) {
        return factory.createPrefixUnaryExpression(
            SyntaxKind.MinusToken,
            factory.createNumericLiteral(String(Math.abs(value)), TokenFlags.None)
        );
    }
    return factory.createNumericLiteral(String(value), TokenFlags.None);
}
