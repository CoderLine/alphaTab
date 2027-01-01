import type AstTransformer from '../AstTransformer';
import * as cs from '../ir/Ir';
import * as csf from '../ir/IrFactory';
import { findTag, getTagComment, hasTag, JsDocTag } from '../jsDocTags';
import { createLazyTypeRef, getVisibility, shouldSkip, visitDocumentationAttributes } from '../TransformerHelpers';
import { AlphaTabCore } from '../typeRegistry';
import * as ts from '../typescript';
import { visitDocumentation, visitTypeParameterDeclaration } from './Declarations';
import { applyPropertyOverride } from './Members';

export function visitRecordDeclaration(state: AstTransformer, node: ts.InterfaceDeclaration | ts.TypeAliasDeclaration) {
    let members: ts.TypeElement[] = [];

    let baseClass: ts.HeritageClauseElement | undefined;
    const interfaces: ts.HeritageClauseElement[] = [];

    if (ts.isInterfaceDeclaration(node)) {
        const named = new Map<string, ts.TypeElement>();
        _collectMembers(state, named, node);
        members = Array.from(named.values());

        if (node.heritageClauses) {
            for (const c of node.heritageClauses) {
                if (c.token === ts.SyntaxKind.ExtendsKeyword) {
                    for (const t of c.types) {
                        const type = state.context.types.getTypeAtLocation(t);
                        const declarations = state.context.types.getDeclarations(
                            state.context.types.getSymbolOfType(type)
                        );
                        if (declarations && declarations.length > 0 && state.context.isRecord(declarations[0])) {
                            baseClass = t;
                        } else {
                            interfaces.push(t);
                        }
                    }
                }
                if (c.token === ts.SyntaxKind.ImplementsKeyword) {
                    interfaces.push(...c.types);
                }
            }
        }
    } else {
        members = Array.from((node.type as ts.TypeLiteralNode).members);
    }

    const csClass: cs.ClassDeclaration = csf.classDeclaration(
        state.csharpFile.namespace,
        {
            visibility: getVisibility(state.context, node),
            name: node.name.text,
            isAbstract: false,
            members: [],
            skipEmit: shouldSkip(node, false, state.context.targetTag),
            partial: hasTag(node, JsDocTag.partial),
            tsSymbol: state.context.symbols.getSymbolForDeclaration(node),
            hasVirtualMembersOrSubClasses: false,
            isRecord: true
        },
        node
    );

    if (node.name) {
        csClass.documentation = visitDocumentation(state, node.name);
    }

    visitDocumentationAttributes(state.context, state.attributeNames, csClass, node);

    if (node.typeParameters) {
        csClass.typeParameters = node.typeParameters.map(p => visitTypeParameterDeclaration(state, csClass, p));
    }

    if (baseClass) {
        const baseClassNode = createLazyTypeRef(state.context, csClass, baseClass);
        if (baseClass.typeArguments) {
            baseClassNode.typeArguments = baseClass.typeArguments.map(a =>
                createLazyTypeRef(state.context, csClass, a)
            );
        } else {
            baseClassNode.typeArguments = [];
        }
        csClass.baseClass = baseClassNode;
    }

    if (interfaces.length > 0) {
        csClass.interfaces = interfaces.map(n => {
            const inter = createLazyTypeRef(state.context, csClass, n);
            if (n.typeArguments) {
                inter.typeArguments = n.typeArguments.map(a => createLazyTypeRef(state.context, csClass, a));
            } else {
                inter.typeArguments = undefined;
            }

            return inter;
        });
    }

    csClass.interfaces ??= [];
    csClass.interfaces.push(csf.typeReference(csClass, state.context.makeTypeName(AlphaTabCore.recordInterface)));

    if (!csClass.skipEmit) {
        const allRecordMembers: ts.PropertySignatureDeclaration[] = [];
        const ownRecordMembers: ts.PropertySignatureDeclaration[] = [];
        const parentRecordMembers: ts.PropertySignatureDeclaration[] = [];
        const interfaceSymbols = new Set(
            interfaces.map(i => state.context.types.getSymbolOfType(state.context.types.getTypeAtLocation(i)))
        );
        for (const m of members) {
            if (ts.isPropertySignatureDeclaration(m)) {
                const type = state.context.types.getTypeAtLocation(m);
                const containedSymbol = state.context.types.getSymbolAtLocation((m.parent as any).name ?? m.parent)!;
                allRecordMembers.push(m);
                if (
                    m.parent === node ||
                    (!state.context.isRecord(m.parent as ts.Declaration) && interfaceSymbols.has(containedSymbol))
                ) {
                    const csProperty: cs.PropertyDeclaration = {
                        parent: csClass,
                        nodeType: cs.SyntaxKind.PropertyDeclaration,
                        isAbstract: false,
                        isOverride: false,
                        isStatic: false,
                        isVirtual: false,
                        name: state.context.toPropertyNameCase(m.name.getText()),
                        type: createLazyTypeRef(state.context, null, m.type ?? m, type),
                        visibility: cs.Visibility.Public,
                        tsNode: m,
                        tsSymbol: state.context.symbols.getSymbolForDeclaration(m),
                        skipEmit: shouldSkip(m, false, state.context.targetTag)
                    };

                    if (m.name) {
                        csProperty.documentation = visitDocumentation(state, m.name);
                    }

                    visitDocumentationAttributes(state.context, state.attributeNames, csProperty, m);

                    if (ts.isInterfaceDeclaration(node)) {
                        applyPropertyOverride(state, csProperty, m);
                    }

                    csProperty.type.parent = csProperty;
                    csProperty.getAccessor = csf.propertyAccessor(csProperty, 'get');
                    csProperty.setAccessor = csf.propertyAccessor(csProperty, 'set');

                    csClass.members.push(csProperty);

                    state.context.symbols.register(csProperty);
                    ownRecordMembers.push(m);
                } else {
                    parentRecordMembers.push(m);
                }
            } else {
                state.context.addTsNodeDiagnostics(
                    m,
                    `Record interfaces can only declare property signatures, found ${ts.SyntaxKind[m.kind]}`,
                    ts.DiagnosticCategory.Error
                );
            }
        }

        const csConstructor: cs.ConstructorDeclaration = {
            parent: csClass,
            nodeType: cs.SyntaxKind.ConstructorDeclaration,
            name: '.ctor',
            parameters: [],
            isStatic: false,
            visibility: cs.Visibility.Public,
            tsNode: node,
            skipEmit: shouldSkip(node, false, state.context.targetTag)
        };

        for (const p of allRecordMembers) {
            const type = state.context.types.getTypeAtLocation(p);
            const csParameter: cs.ParameterDeclaration = {
                nodeType: cs.SyntaxKind.ParameterDeclaration,
                name: (p.name as ts.Identifier).text,
                parent: csConstructor,
                type: createLazyTypeRef(state.context, null, p.type ?? p, type),
                tsNode: p,
                params: false,
                isOptional: false
            };
            if (p.postfixToken?.kind === ts.SyntaxKind.QuestionToken) {
                csParameter.isOptional = true;
                csParameter.initializer = {
                    parent: csParameter,
                    nodeType: cs.SyntaxKind.DefaultExpression
                } as cs.DefaultExpression;
            }

            csParameter.type!.parent = csParameter;
            csConstructor.parameters.push(csParameter);
        }

        if (parentRecordMembers.length > 0) {
            csConstructor.baseConstructorArguments = parentRecordMembers.map(p =>
                csf.labeledExpression(
                    csConstructor,
                    (p.name as ts.Identifier).text,
                    csf.identifier(csConstructor, (p.name as ts.Identifier).text)
                )
            );
        }

        csConstructor.parameters.sort((a, b) => {
            const av = a.isOptional ? 1 : 0;
            const bv = b.isOptional ? 1 : 0;
            return av - bv;
        });

        const ctorBody = csf.block(csConstructor, []);
        csConstructor.body = ctorBody;

        for (const p of ownRecordMembers) {
            const stmt = csf.expressionStatement(ctorBody, null!);
            const binary = csf.binaryExpression(stmt, null!, '=', null!);
            stmt.expression = binary;

            const memberAccess = csf.memberAccess(binary, null!, state.context.toPropertyNameCase(p.name.getText()));
            memberAccess.expression = csf.thisLiteral(memberAccess);
            binary.left = memberAccess;

            binary.right = csf.identifier(binary, (p.name as ts.Identifier).text);

            ctorBody.statements.push(stmt);
        }

        csClass.members.push(csConstructor);
    }

    state.csharpFile.namespace.declarations.push(csClass);
    state.context.symbols.register(csClass);
}

export function visitDiscriminatedUnion(state: AstTransformer, node: ts.TypeAliasDeclaration) {
    const tag = findTag(node, JsDocTag.discriminated)!;
    const values = getTagComment(tag)!.split(' ');
    const discriminatorField = values[0];
    const discriminatorValuePrefix = values[1];

    const unionType = state.context.types.getTypeAtLocation(node.type);
    if (!state.context.types.isUnionType(unionType)) {
        state.context.addTsNodeDiagnostics(
            node,
            `Discriminated union must be a union type`,
            ts.DiagnosticCategory.Error
        );
        return;
    }

    // Create base interface
    const baseInterface = createDiscriminatedUnionBaseInterface(state, node, discriminatorField, unionType);
    state.csharpFile.namespace.declarations.push(baseInterface);
    state.context.symbols.register(baseInterface);

    const typeNamePrefix = baseInterface.name.startsWith('I') ? baseInterface.name.substring(1) : baseInterface.name;

    // Create classes for each union member
    for (const memberType of state.context.types.getConstituentTypes(unionType)) {
        const properties = state.context.types.getPropertiesOfType(memberType);
        const discriminatorProp = properties.find(p => p.name === discriminatorField);
        if (!discriminatorProp) {
            continue;
        }

        const discriminatorType = state.context.types.getTypeOfSymbolAtLocation(discriminatorProp, node);
        if (!state.context.types.isStringLiteralType(discriminatorType)) {
            continue;
        }

        const discriminatorValue = state.context.types.getLiteralValue(discriminatorType);

        // Compute class name
        const suffix = discriminatorValue.startsWith(discriminatorValuePrefix)
            ? discriminatorValue.substring(discriminatorValuePrefix.length)
            : discriminatorValue;
        const className =
            typeNamePrefix +
            suffix
                .split('.')
                .map(p => state.context.toTypeNameCase(p))
                .join('');

        const csClass = createDiscriminatedUnionClass(
            state,
            node,
            className,
            memberType,
            baseInterface,
            discriminatorField,
            discriminatorValue
        );
        state.csharpFile.namespace.declarations.push(csClass);
        state.context.symbols.register(csClass);
    }
}

export function createDiscriminatedUnionClass(
    state: AstTransformer,
    node: ts.TypeAliasDeclaration,
    className: string,
    memberType: ts.Type,
    baseInterface: cs.InterfaceDeclaration,
    discriminatorField: string,
    discriminatorValue: string
) {
    // Create class
    const csClass: cs.ClassDeclaration = csf.classDeclaration(
        state.csharpFile.namespace,
        {
            visibility: getVisibility(state.context, node),
            name: className,
            isAbstract: false,
            members: [],
            skipEmit: shouldSkip(node, false, state.context.targetTag),
            partial: false,
            tsSymbol: state.context.types.getSymbolOfType(memberType),
            hasVirtualMembersOrSubClasses: false,
            isRecord: true
        },
        state.context.types.getDeclarations(state.context.types.getSymbolOfType(memberType))![0]
    );

    // Add interface implementation
    csClass.interfaces = [csf.typeReference(csClass, state.context.makeTypeName(baseInterface.name))];

    // Add discriminator property
    const discProp: cs.PropertyDeclaration = {
        visibility: cs.Visibility.Public,
        name: state.context.toPropertyNameCase(discriminatorField),
        nodeType: cs.SyntaxKind.PropertyDeclaration,
        parent: csClass,
        isVirtual: false,
        isOverride: false,
        isAbstract: false,
        isStatic: false,
        type: createLazyTypeRef(state.context, null, node.type, state.context.types.getStringType()),
        initializer: csf.stringLiteral(null!, discriminatorValue),
        getAccessor: {
            keyword: 'get'
        } as cs.PropertyAccessorDeclaration,
        setAccessor: {
            keyword: 'set'
        } as cs.PropertyAccessorDeclaration,
        tsNode: node,
        skipEmit: false
    };
    discProp.initializer!.parent = discProp;

    csClass.members.push(discProp);

    // Add other properties
    const properties = state.context.types.getPropertiesOfType(memberType);
    const otherProperties = properties.filter(p => p.name !== discriminatorField);
    for (const prop of otherProperties) {
        const propType = state.context.types.getTypeOfSymbolAtLocation(prop, node);
        const declaration = _propertyDeclaration(state, prop);

        // Create property
        const csProperty: cs.PropertyDeclaration = {
            visibility: cs.Visibility.Public,
            name: state.context.toPropertyNameCase(prop.name),
            nodeType: cs.SyntaxKind.PropertyDeclaration,
            parent: csClass,
            isVirtual: false,
            isOverride: false,
            isAbstract: false,
            isStatic: false,
            type: createLazyTypeRef(state.context, null, node.type, propType),
            tsNode: declaration,
            getAccessor: {
                keyword: 'get'
            } as cs.PropertyAccessorDeclaration,
            setAccessor: {
                keyword: 'set'
            } as cs.PropertyAccessorDeclaration,
            skipEmit: shouldSkip(declaration, false, state.context.targetTag)
        };

        csClass.members.push(csProperty);
    }
    return csClass;
}

export function createDiscriminatedUnionBaseInterface(
    state: AstTransformer,
    node: ts.TypeAliasDeclaration,
    discriminatorField: string,
    unionType: ts.UnionType
) {
    const baseInterface: cs.InterfaceDeclaration = {
        visibility: getVisibility(state.context, node),
        name: node.name.text,
        nodeType: cs.SyntaxKind.InterfaceDeclaration,
        parent: state.csharpFile.namespace,
        members: [],
        tsNode: node,
        skipEmit: shouldSkip(node, false, state.context.targetTag),
        partial: false,
        tsSymbol: state.context.symbols.getSymbolForDeclaration(node),
        hasVirtualMembersOrSubClasses: false
    };

    if (node.name) {
        baseInterface.documentation = visitDocumentation(state, node.name);
    }

    visitDocumentationAttributes(state.context, state.attributeNames, baseInterface, node);

    // Add discriminator property to interface
    const discriminatorProperty: cs.PropertyDeclaration = {
        visibility: cs.Visibility.Public,
        name: state.context.toPropertyNameCase(discriminatorField),
        nodeType: cs.SyntaxKind.PropertyDeclaration,
        parent: baseInterface,
        isVirtual: false,
        isOverride: false,
        isAbstract: false,
        isStatic: false,
        type: createLazyTypeRef(state.context, null, node.type, state.context.types.getStringType()),
        tsNode: node,
        getAccessor: {
            keyword: 'get'
        } as cs.PropertyAccessorDeclaration,
        setAccessor: {
            keyword: 'set'
        } as cs.PropertyAccessorDeclaration,
        skipEmit: false
    };

    baseInterface.members.push(discriminatorProperty);

    // Fields every variant declares with the same type are accessible on the union in TS,
    // so they become members of the base interface too.
    for (const prop of _commonUnionProperties(state, node, unionType, discriminatorField)) {
        const declaration = _propertyDeclaration(state, prop);
        baseInterface.members.push({
            visibility: cs.Visibility.Public,
            name: state.context.toPropertyNameCase(prop.name),
            nodeType: cs.SyntaxKind.PropertyDeclaration,
            parent: baseInterface,
            isVirtual: false,
            isOverride: false,
            isAbstract: false,
            isStatic: false,
            type: createLazyTypeRef(
                state.context,
                null,
                node.type,
                state.context.types.getTypeOfSymbolAtLocation(prop, node)
            ),
            tsNode: declaration,
            getAccessor: {
                keyword: 'get'
            } as cs.PropertyAccessorDeclaration,
            setAccessor: {
                keyword: 'set'
            } as cs.PropertyAccessorDeclaration,
            skipEmit: shouldSkip(declaration, false, state.context.targetTag)
        } as cs.PropertyDeclaration);
    }

    return baseInterface;
}

function _propertyDeclaration(state: AstTransformer, prop: ts.Symbol): ts.Declaration {
    return state.context.types.getValueDeclaration(prop) ?? state.context.types.getDeclarations(prop)![0];
}

function _commonUnionProperties(
    state: AstTransformer,
    node: ts.TypeAliasDeclaration,
    unionType: ts.UnionType,
    discriminatorField: string
): ts.Symbol[] {
    const types = state.context.types;
    const [first, ...others] = types.getConstituentTypes(unionType);
    if (!first) {
        return [];
    }
    const isOptional = (p: ts.Symbol) => (p.flags & ts.SymbolFlags.Optional) !== 0;
    return types.getPropertiesOfType(first).filter(prop => {
        if (prop.name === discriminatorField) {
            return false;
        }
        const propType = types.getTypeOfSymbolAtLocation(prop, node);
        return others.every(other => {
            const otherProp = types.getPropertyOfType(other, prop.name);
            return (
                !!otherProp &&
                isOptional(otherProp) === isOptional(prop) &&
                types.getTypeOfSymbolAtLocation(otherProp, node) === propType
            );
        });
    });
}

export function _collectMembers(
    state: AstTransformer,
    members: Map<string, ts.TypeElement>,
    type: ts.InterfaceDeclaration
) {
    const extendsClause = type.heritageClauses?.find(c => c.token === ts.SyntaxKind.ExtendsKeyword);
    if (extendsClause) {
        for (const t of extendsClause.types) {
            const parentInterface = state.context.types.getDeclarations(
                state.context.types.getSymbolOfType(state.context.getType(t))
            )![0];
            if (ts.isInterfaceDeclaration(parentInterface)) {
                _collectMembers(state, members, parentInterface);
            }
        }
    }

    for (const m of type.members) {
        const name = (m as ts.NamedDeclaration).name!.getText();
        if (!members.has(name)) {
            members.set(name, m);
        }
    }
}
