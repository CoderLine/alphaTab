/**
 * This file contains an emitter which generates classes to clone
 * any data models following certain rules.
 */
import path from 'node:path';
import * as ts from 'typescript/ast';
import * as factory from 'typescript/ast/factory';
import createEmitter, { createNamedImport, type GeneratorContext } from './EmitterBase';
import { getTypeWithNullableInfo } from './TypeSchema';

function removeExtension(fileName: string) {
    return fileName.substring(0, fileName.lastIndexOf('.'));
}

function toImportPath(fileName: string) {
    return `@${removeExtension(fileName).split('\\').join('/')}`.replace('@src/', '@coderline/alphatab/');
}

function isCloneMember(propertyDeclaration: ts.PropertyDeclaration) {
    if (ts.isPrivateIdentifier(propertyDeclaration.name)) {
        return false;
    }

    if (propertyDeclaration.modifiers) {
        if (
            propertyDeclaration.modifiers.find(
                m => m.kind === ts.SyntaxKind.StaticKeyword || m.kind === ts.SyntaxKind.ReadonlyKeyword
            )
        ) {
            return false;
        }

        if (!propertyDeclaration.modifiers.find(m => m.kind === ts.SyntaxKind.PublicKeyword)) {
            return false;
        }
    }

    if (ts.getJSDocTags(propertyDeclaration).find(t => t.tagName.text === 'clone_ignore')) {
        return false;
    }

    return true;
}

function identifier(name: string) {
    return factory.createIdentifier(name);
}

/** `target.name` */
function access(target: string | ts.Expression, name: string) {
    return factory.createPropertyAccessExpression(
        typeof target === 'string' ? identifier(target) : target,
        undefined,
        identifier(name),
        ts.NodeFlags.None
    );
}

function call(callee: ts.Expression, args: ts.Expression[]) {
    return factory.createCallExpression(callee, undefined, undefined, args, ts.NodeFlags.None);
}

/** `condition ? whenTrue : whenFalse` */
function conditional(condition: ts.Expression, whenTrue: ts.Expression, whenFalse: ts.Expression) {
    return factory.createConditionalExpression(
        condition,
        factory.createToken(ts.SyntaxKind.QuestionToken),
        whenTrue,
        factory.createToken(ts.SyntaxKind.ColonToken),
        whenFalse
    );
}

function nullOrUndefined(isNullable: boolean): ts.Expression {
    return isNullable ? factory.createKeywordExpression(ts.SyntaxKind.NullKeyword) : identifier('undefined');
}

function constVariable(name: string, initializer?: ts.Expression) {
    return factory.createVariableDeclarationList(
        [factory.createVariableDeclaration(identifier(name), undefined, undefined, initializer)],
        ts.NodeFlags.Const
    );
}

function generateClonePropertyStatements(
    prop: ts.PropertyDeclaration,
    context: GeneratorContext,
    importer: (name: string, module: string) => void
): ts.Statement[] {
    const propertyType = getTypeWithNullableInfo(
        context,
        prop.type ?? context.checker.getTypeAtLocation(prop.name),
        true,
        prop.postfixToken?.kind === ts.SyntaxKind.QuestionToken,
        undefined
    );

    const statements: ts.Statement[] = [];

    const propertyName = (prop.name as ts.Identifier).text;

    function assign(expr: ts.Expression) {
        return [
            factory.createExpressionStatement(
                factory.createBinaryExpression(
                    undefined,
                    access('clone', propertyName),
                    undefined,
                    factory.createToken(ts.SyntaxKind.EqualsToken),
                    expr
                )
            )
        ];
    }

    if (propertyType.isArray) {
        const arrayItemType = propertyType.arrayItemType!;
        if (arrayItemType.isCloneable) {
            const collectionAddMethod = ts
                .getJSDocTags(prop)
                .filter(t => t.tagName.text === 'clone_add')
                .map(t => ts.getTextOfJSDocComment(t.comment) ?? '')[0];

            const cloner = `${arrayItemType.typeAsString}Cloner`;
            importer(cloner, `@coderline/alphatab/generated/model/${cloner}`);
            const clonedItem = call(access(cloner, 'clone'), [identifier('i')]);
            const loopItems = [
                ...assign(factory.createArrayLiteralExpression([])),

                factory.createForOfStatement(
                    undefined,
                    constVariable('i'),
                    factory.createNonNullExpression(access('original', propertyName), ts.NodeFlags.None),
                    factory.createBlock(
                        [
                            factory.createExpressionStatement(
                                collectionAddMethod
                                    ? // clone.addProp(ItemTypeCloner.clone(i))
                                      call(access('clone', collectionAddMethod), [clonedItem])
                                    : // clone.prop.push(ItemTypeCloner.clone(i))
                                      call(access(access('clone', propertyName), 'push'), [clonedItem])
                            )
                        ],
                        true
                    )
                )
            ];

            if (propertyType.isNullable || propertyType.isOptional) {
                // if(original.prop) {
                //   clone.prop = [];
                //   for(const i of original.prop) { clone.addProp(ItemTypeCloner.clone(i)); }
                //   // or
                //   for(const i of original.prop) { clone.prop.add(ItemTypeCloner.clone(i)); }
                // }
                statements.push(
                    factory.createIfStatement(access('original', propertyName), factory.createBlock(loopItems, true))
                );
            } else {
                // clone.prop = [];
                // for(const i of original.prop) { clone.addProp(ItemTypeCloner.clone(i)); }
                // // or
                // for(const i of original.prop) { clone.prop.add(ItemTypeCloner.clone(i)); }
                statements.push(...loopItems);
            }
        } else {
            const sliceCall = call(access(access('original', propertyName), 'slice'), []);

            if (propertyType.isNullable || propertyType.isOptional) {
                statements.push(
                    ...assign(
                        conditional(
                            access('original', propertyName),
                            sliceCall,
                            nullOrUndefined(propertyType.isNullable)
                        )
                    )
                );
            } else {
                // clone.prop = original.prop.splice()
                statements.push(...assign(sliceCall));
            }
        }
    } else if (propertyType.isCloneable) {
        const cloner = `${propertyType.typeAsString}Cloner`;
        importer(cloner, `@coderline/alphatab/generated/model/${cloner}`);

        // clone.prop = original.prop ? TypeNameCloner.clone(original.prop) : null
        // clone.prop = original.prop ? TypeNameCloner.clone(original.prop) : undefined
        statements.push(
            ...assign(
                conditional(
                    access('original', propertyName),
                    call(access(cloner, 'clone'), [access('original', propertyName)]),
                    nullOrUndefined(propertyType.isNullable)
                )
            )
        );
    } else if (propertyType.isMap) {
        if (propertyType.typeArguments![1].isCloneable) {
            // just for safety, extend if needed
            throw new Error('Cannot clone maps with cloneable values yet, extend if needed');
        }

        // clone.prop = new Map(original.prop)
        statements.push(
            ...assign(factory.createNewExpression(identifier('Map'), undefined, [access('original', propertyName)]))
        );
    } else {
        // clone.prop = original.prop
        statements.push(...assign(access('original', propertyName)));
    }

    return statements;
}

function generateCloneBody(
    context: GeneratorContext,
    input: ts.ClassDeclaration | ts.InterfaceDeclaration,
    importer: (name: string, module: string) => void
): ts.Block {
    const propertiesToSerialize = input.members
        .filter(m => ts.isPropertyDeclaration(m) && isCloneMember(m))
        .map(m => m as ts.PropertyDeclaration);

    const bodyStatements = propertiesToSerialize.reduce((stmts, prop) => {
        stmts.push(...generateClonePropertyStatements(prop, context, importer));
        return stmts;
    }, [] as ts.Statement[]);

    return factory.createBlock(
        [
            // const clone = new Type();
            factory.createVariableStatement(
                undefined,
                constVariable('clone', factory.createNewExpression(identifier(input.name!.text), undefined, []))
            ),
            ...bodyStatements,
            // return json;
            factory.createReturnStatement(identifier('clone'))
        ],
        true
    );
}

function createCloneMethod(
    context: GeneratorContext,
    input: ts.ClassDeclaration | ts.InterfaceDeclaration,
    importer: (name: string, module: string) => void
) {
    return factory.createMethodDeclaration(
        [factory.createToken(ts.SyntaxKind.PublicKeyword), factory.createToken(ts.SyntaxKind.StaticKeyword)],
        undefined,
        identifier('clone'),
        undefined,
        undefined,
        [
            factory.createParameterDeclaration(
                undefined,
                undefined,
                identifier('original'),
                undefined,
                factory.createTypeReferenceNode(identifier(input.name!.text))
            )
        ],
        factory.createTypeReferenceNode(identifier(input.name!.text)),
        generateCloneBody(context, input, importer)
    );
}

export default createEmitter('cloneable', (context, input) => {
    console.log(`Writing Cloner for ${input.name!.text}`);
    const sourceFileName = path.relative(context.projectDir, path.resolve(input.getSourceFile().fileName));
    const name = `${input.name!.text}Cloner`;

    const statements: ts.Statement[] = [createNamedImport(input.name!.text, toImportPath(sourceFileName))];

    function importer(name: string, module: string) {
        statements.push(createNamedImport(name, module));
    }

    const clz = factory.createClassDeclaration(
        [factory.createToken(ts.SyntaxKind.ExportKeyword)],
        identifier(name),
        undefined,
        undefined,
        [createCloneMethod(context, input, importer)]
    );
    const emitContext = context.api.printer.createEmitContext();
    emitContext.addSyntheticLeadingComment(clz, ts.SyntaxKind.MultiLineCommentTrivia, '*\n * @internal\n ', true, false);
    statements.push(clz);

    return { name, source: { statements, emitContext } };
});
