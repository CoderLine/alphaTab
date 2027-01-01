import type AstTransformer from '../AstTransformer';
import * as cs from '../ir/Ir';
import * as csf from '../ir/IrFactory';
import { findTagWithComment, getDeprecatedTag, hasTag, JsDocTag } from '../jsDocTags';
import {
    createLazyTypeRef,
    getVisibility,
    mapVisibility,
    shouldSkip,
    visitDocumentationAttributes
} from '../TransformerHelpers';
import * as ts from '../typescript';
import { visitDocumentation, visitTypeParameterDeclaration } from './Declarations';

export function visitPropertyDeclaration(
    state: AstTransformer,
    parent: cs.ClassDeclaration | cs.InterfaceDeclaration,
    classElement: ts.PropertyDeclaration
) {
    const visibility = mapVisibility(state.context, classElement, cs.Visibility.Public);
    const type = state.context.types.getTypeAtLocation(classElement);
    const csProperty: cs.PropertyDeclaration = {
        parent: parent,
        nodeType: cs.SyntaxKind.PropertyDeclaration,
        isAbstract: false,
        isOverride: false,
        isStatic: false,
        isVirtual: false,
        name: state.context.toPropertyNameCase(classElement.name.getText()),
        type: createLazyTypeRef(state.context, null, classElement.type ?? classElement, type),
        visibility: visibility,
        tsNode: classElement,
        tsSymbol: state.context.symbols.getSymbolForDeclaration(classElement),
        skipEmit: shouldSkip(classElement, false, state.context.targetTag)
    };

    if (classElement.name) {
        csProperty.documentation = visitDocumentation(state, classElement.name);
    }

    visitDocumentationAttributes(state.context, state.attributeNames, csProperty, classElement);
    applyPropertyOverride(state, csProperty, classElement);

    let isReadonly = false;
    if (classElement.modifiers) {
        for (const m of classElement.modifiers) {
            switch (m.kind) {
                case ts.SyntaxKind.AbstractKeyword:
                    csProperty.isAbstract = true;
                    if (cs.isClassDeclaration(parent)) {
                        parent.isAbstract = true;
                    }
                    csProperty.isVirtual = false;
                    csProperty.isOverride = false;
                    break;
                case ts.SyntaxKind.StaticKeyword:
                    csProperty.isStatic = true;
                    csProperty.isVirtual = false;
                    csProperty.isOverride = false;
                    break;
                case ts.SyntaxKind.ReadonlyKeyword:
                    isReadonly = true;
                    break;
            }
        }
    }

    csProperty.type.parent = csProperty;
    csProperty.getAccessor = csf.propertyAccessor(csProperty, 'get');

    if (!isReadonly) {
        csProperty.setAccessor = csf.propertyAccessor(csProperty, 'set');
    }

    if (classElement.initializer) {
        state.declarationOrAssignmentTypeStack.push(type);
        csProperty.initializer = state.visitExpression(csProperty, classElement.initializer) ?? undefined;
        state.declarationOrAssignmentTypeStack.pop();
    } else if (classElement.postfixToken?.kind === ts.SyntaxKind.ExclamationToken) {
        if (state.context.isValueType(type)) {
            const isBool =
                (type.flags & ts.TypeFlags.Boolean) !== 0 || (type.flags & ts.TypeFlags.BooleanLiteral) !== 0;
            csProperty.initializer = isBool
                ? csf.falseLiteral(csProperty, csProperty.tsNode)
                : csf.numericLiteral(csProperty, '0', csProperty.tsNode);
        } else {
            const nonNull = csf.nonNullExpression(csProperty, null!, csProperty.tsNode);
            nonNull.expression = csf.nullLiteral(nonNull, csProperty.tsNode);
            csProperty.initializer = nonNull;
        }
    }

    parent.members.push(csProperty);

    state.context.symbols.register(csProperty);

    return csProperty;
}

export function visitMethodDeclaration(
    state: AstTransformer,
    parent: cs.ClassDeclaration | cs.InterfaceDeclaration,
    classElement: ts.MethodDeclaration
): cs.MethodDeclaration | cs.ConstructorDeclaration | null {
    if (cs.isClassDeclaration(parent) && hasTag(classElement, JsDocTag.constructs)) {
        return _visitConstructingMethod(state, parent, classElement);
    }
    const signature = state.context.types.getSignatureFromDeclaration(classElement);
    const returnType: ts.Type | undefined = signature
        ? state.context.types.getReturnTypeOfSignature(signature)
        : undefined;

    const csMethod: cs.MethodDeclaration = {
        parent: parent,
        nodeType: cs.SyntaxKind.MethodDeclaration,
        isAbstract: false,
        isOverride: false,
        isStatic: false,
        isVirtual: false,
        isTestMethod: false,
        isGeneratorFunction: !!classElement.asteriskToken,
        isInline: hasTag(classElement, JsDocTag.inline),
        partial: hasTag(classElement, JsDocTag.partial),
        name: state.context.getTargetName(classElement) ?? state.context.buildMethodName(classElement.name),
        parameters: [],
        returnType: hasResult(classElement)
            ? createLazyTypeRef(state.context, null, classElement.type ?? classElement, returnType)
            : csf.primitiveType(null!, cs.PrimitiveType.Void),
        visibility: mapVisibility(state.context, classElement, cs.Visibility.Public),
        tsNode: classElement,
        tsSymbol: state.context.symbols.getSymbolForDeclaration(classElement),
        skipEmit: shouldSkip(classElement, false, state.context.targetTag)
    };

    if (classElement.name) {
        csMethod.documentation = visitDocumentation(state, classElement.name);
    }

    visitDocumentationAttributes(state.context, state.attributeNames, csMethod, classElement);
    applyMethodOverride(state, csMethod, classElement);

    if (classElement.modifiers) {
        for (const m of classElement.modifiers) {
            switch (m.kind) {
                case ts.SyntaxKind.AbstractKeyword:
                    csMethod.isAbstract = true;
                    if (cs.isClassDeclaration(parent)) {
                        parent.isAbstract = true;
                    }
                    csMethod.isVirtual = false;
                    break;
                case ts.SyntaxKind.StaticKeyword:
                    csMethod.isStatic = true;
                    csMethod.isVirtual = false;
                    csMethod.isOverride = false;
                    break;
                case ts.SyntaxKind.AsyncKeyword:
                    csMethod.isAsync = true;
                    break;
            }
        }
    }

    csMethod.returnType.parent = csMethod;

    if (classElement.typeParameters && classElement.typeParameters.length > 0) {
        csMethod.typeParameters = [];
        for (const p of classElement.typeParameters) {
            const csp = visitTypeParameterDeclaration(state, csMethod, p);
            csMethod.typeParameters!.push(csp);
        }
    }

    for (const p of classElement.parameters) {
        visitMethodParameter(state, csMethod, p);
    }

    if (classElement.body && !csMethod.skipEmit) {
        csMethod.body = state.visitBlock(csMethod, classElement.body);
    }

    switch (csMethod.name) {
        case state.context.toMethodNameCase('toString'):
            if (csMethod.parameters.length === 0) {
                csMethod.isVirtual = false;
                csMethod.isOverride = true;
            }
            break;
        case state.context.toMethodNameCase('equals'):
            if (csMethod.parameters.length === 1) {
                csMethod.isVirtual = false;
                csMethod.isOverride = true;
            }
            break;
    }

    if (!csMethod.skipEmit) {
        parent.members.push(csMethod);
    }

    state.context.symbols.register(csMethod);

    return csMethod;
}

/** Whether the method returns its result in C# and Kotlin too, so without the tag `@result web`. */
export function hasResult(method: ts.Node): boolean {
    return !findTagWithComment(method, JsDocTag.result, c => c === 'web');
}

/**
 * A static method `@constructs`, printed as a constructor that calls another one of its class:
 * `return new C(args)` or `const c = new C(args); ...; return c;`, where `c` becomes `this`.
 */
function _visitConstructingMethod(
    state: AstTransformer,
    parent: cs.ClassDeclaration,
    method: ts.MethodDeclaration
): cs.ConstructorDeclaration | null {
    if (shouldSkip(method, false, state.context.targetTag)) {
        return null;
    }
    const statements = method.body?.statements ?? [];
    const first = statements[0];
    const last = statements[statements.length - 1];
    const result = last && ts.isReturnStatement(last) ? last.expression : undefined;
    const variables = first && ts.isVariableStatement(first) ? first.declarationList.declarations : [];
    const variable = variables.length === 1 ? variables[0] : undefined;
    const local = result && ts.isIdentifier(result) && variable?.name.getText() === result.text ? variable : undefined;
    const creation = local?.initializer ?? result;
    if (
        !creation ||
        !ts.isNewExpression(creation) ||
        creation.expression.getText() !== parent.name ||
        (!local && statements.length > 1) ||
        !method.modifiers?.some(m => m.kind === ts.SyntaxKind.StaticKeyword)
    ) {
        state.context.addTsNodeDiagnostics(
            method.name,
            '@constructs needs a static method: `return new C(...)` or `const c = new C(...); ...; return c;`',
            ts.DiagnosticCategory.Error
        );
        return null;
    }

    const csConstructor: cs.ConstructorDeclaration = {
        parent,
        nodeType: cs.SyntaxKind.ConstructorDeclaration,
        name: '.ctor',
        parameters: [],
        isStatic: false,
        visibility: mapVisibility(state.context, method, cs.Visibility.Public),
        documentation: visitDocumentation(state, method.name),
        tsNode: method,
        chainsToThis: true
    };
    for (const p of method.parameters) {
        visitMethodParameter(state, csConstructor, p);
    }
    csConstructor.baseConstructorArguments = (creation.arguments ?? []).map(
        a => state.visitExpression(csConstructor, a)!
    );
    const body = csf.block(csConstructor, [], method.body);
    state.constructedLocal = local && state.context.types.getSymbolAtLocation(local.name);
    body.statements = statements
        .slice(local ? 1 : 0, -1)
        .map(s => state.visitStatement(body, s))
        .filter(s => s !== null);
    state.constructedLocal = undefined;
    csConstructor.body = body;
    parent.members.push(csConstructor);
    return csConstructor;
}

/** `[index: number]: T` of a class: its index operators, on the methods `getAt` and `setAt`. */
export function visitIndexSignature(
    state: AstTransformer,
    parent: cs.ClassDeclaration,
    signature: ts.IndexSignatureDeclaration
): void {
    const members = (parent.tsNode as ts.ClassDeclaration).members;
    const hasMember = (name: string) => members.some(m => (m as ts.NamedDeclaration).name?.getText() === name);
    if (!hasMember('getAt') || !hasMember('setAt')) {
        state.context.addTsNodeDiagnostics(
            signature,
            'An index signature needs the methods getAt(index: int32) and setAt(index: int32, value) in its class',
            ts.DiagnosticCategory.Error
        );
        return;
    }
    const indexer: cs.IndexerDeclaration = {
        nodeType: cs.SyntaxKind.IndexerDeclaration,
        parent,
        name: 'this',
        type: createLazyTypeRef(state.context, null, signature.type!),
        visibility: cs.Visibility.Public,
        isStatic: false,
        converter: hasMember('toElement') ? state.context.toMethodNameCase('toElement') : undefined,
        tsNode: signature
    };
    indexer.type.parent = indexer;
    parent.members.push(indexer);
}

export function visitMethodSignature(
    state: AstTransformer,
    parent: cs.ClassDeclaration | cs.InterfaceDeclaration,
    classElement: ts.MethodSignatureDeclaration
): cs.MethodDeclaration {
    const signature = state.context.types.getSignatureFromDeclaration(classElement);
    const returnType = state.context.types.getReturnTypeOfSignature(signature!);

    const csMethod: cs.MethodDeclaration = {
        parent: parent,
        nodeType: cs.SyntaxKind.MethodDeclaration,
        isAbstract: false,
        isOverride: false,
        isStatic: false,
        isVirtual: false,
        isTestMethod: false,
        isGeneratorFunction: false,
        partial: hasTag(classElement, JsDocTag.partial),
        name: state.context.buildMethodName(classElement.name),
        parameters: [],
        returnType: createLazyTypeRef(state.context, null, classElement.type ?? classElement, returnType),
        visibility: cs.Visibility.None,
        tsNode: classElement,
        skipEmit: shouldSkip(classElement, false, state.context.targetTag)
    };

    if (classElement.name) {
        csMethod.documentation = visitDocumentation(state, classElement.name);
    }

    visitDocumentationAttributes(state.context, state.attributeNames, csMethod, classElement);
    csMethod.returnType.parent = csMethod;

    if (classElement.typeParameters && classElement.typeParameters.length > 0) {
        csMethod.typeParameters = [];
        for (const p of classElement.typeParameters) {
            const csp = {
                parent: csMethod,
                name: p.name.text,
                nodeType: cs.SyntaxKind.TypeParameterDeclaration,
                tsNode: p
            } as cs.TypeParameterDeclaration;
            if (p.constraint) {
                csp.constraint = createLazyTypeRef(state.context, csp, p.constraint);
            }

            csMethod.typeParameters!.push(csp);
        }
    }

    for (const p of classElement.parameters) {
        visitMethodParameter(state, csMethod, p);
    }

    if (!csMethod.skipEmit) {
        parent.members.push(csMethod);
    }

    state.context.symbols.register(csMethod);

    return csMethod;
}

export function visitGetAccessor(
    state: AstTransformer,
    parent: cs.ClassDeclaration,
    classElement: ts.GetAccessorDeclaration
) {
    const propertyName =
        state.context.getTargetName(classElement) ?? state.context.toPropertyNameCase(classElement.name.getText());
    const member = parent.members.find(m => m.name === propertyName);
    if (member && cs.isPropertyDeclaration(member)) {
        member.getAccessor = csf.propertyAccessor(
            member,
            'get',
            classElement.body ? state.visitBlock(member, classElement.body) : undefined,
            classElement
        );

        visitAccessorDocumentation(state, member, classElement);
        applyPropertyOverride(state, member, classElement);
    } else {
        const signature = state.context.types.getSignatureFromDeclaration(classElement);
        const returnType = state.context.types.getReturnTypeOfSignature(signature!);

        const newProperty: cs.PropertyDeclaration = {
            isAbstract: false,
            isOverride: false,
            isVirtual: false,
            isStatic: false,
            name: propertyName,
            nodeType: cs.SyntaxKind.PropertyDeclaration,
            parent: parent,
            visibility: mapVisibility(state.context, classElement, cs.Visibility.Public),
            type: createLazyTypeRef(state.context, null, classElement.type ?? classElement, returnType),
            skipEmit: shouldSkip(classElement, false, state.context.targetTag),
            tsNode: classElement,
            tsSymbol: state.context.symbols.getSymbolForDeclaration(classElement)
        };

        visitAccessorDocumentation(state, newProperty, classElement);
        applyPropertyOverride(state, newProperty, classElement);

        if (classElement.modifiers) {
            for (const m of classElement.modifiers) {
                switch (m.kind) {
                    case ts.SyntaxKind.AbstractKeyword:
                        newProperty.isAbstract = true;
                        parent.isAbstract = true;
                        newProperty.isVirtual = false;
                        newProperty.isOverride = false;
                        break;
                    case ts.SyntaxKind.StaticKeyword:
                        newProperty.isStatic = true;
                        newProperty.isVirtual = false;
                        newProperty.isOverride = false;
                        break;
                }
            }
        }

        newProperty.type.parent = newProperty;

        newProperty.getAccessor = csf.propertyAccessor(
            newProperty,
            'get',
            classElement.body ? state.visitBlock(newProperty, classElement.body) : undefined,
            classElement
        );

        parent.members.push(newProperty);
        state.context.symbols.register(newProperty);
    }
}

/**
 * Applies the docs and deprecation of a get or set accessor to the property both accessors share.
 * Target languages deprecate whole properties, so a deprecation on either accessor deprecates the property.
 */
function visitAccessorDocumentation(
    state: AstTransformer,
    property: cs.PropertyDeclaration,
    accessor: ts.GetAccessorDeclaration | ts.SetAccessorDeclaration
) {
    property.documentation ??= visitDocumentation(state, accessor.name);

    const firstAccessor = property.tsNode;
    if (firstAccessor === accessor || !firstAccessor || !getDeprecatedTag(firstAccessor)) {
        visitDocumentationAttributes(state.context, state.attributeNames, property, accessor);
    }
}

export function visitSetAccessor(
    state: AstTransformer,
    parent: cs.ClassDeclaration,
    classElement: ts.SetAccessorDeclaration
) {
    const propertyName = state.context.toPropertyNameCase(classElement.name.getText());
    const setParamName = classElement.parameters[0]?.name.getText();
    const member = parent.members.find(m => m.name === propertyName);
    if (member && cs.isPropertyDeclaration(member)) {
        member.setAccessor = csf.propertyAccessor(
            member,
            'set',
            classElement.body ? state.visitBlock(member, classElement.body) : undefined,
            classElement
        );
        member.setAccessor.valueParameterName = setParamName !== 'value' ? setParamName : undefined;

        visitAccessorDocumentation(state, member, classElement);
        applyPropertyOverride(state, member, classElement);

        return member.setAccessor;
    }
    const setParam = classElement.parameters[0];
    const setParamType = setParam
        ? state.context.types.getTypeAtLocation(setParam)
        : state.context.types.getReturnTypeOfSignature(state.context.types.getSignatureFromDeclaration(classElement)!);

    const newProperty: cs.PropertyDeclaration = {
        isAbstract: false,
        isOverride: false,
        isVirtual: false,
        isStatic: false,
        name: propertyName,
        nodeType: cs.SyntaxKind.PropertyDeclaration,
        parent: parent,
        visibility: mapVisibility(state.context, classElement, cs.Visibility.Public),
        type: createLazyTypeRef(state.context, null, setParam?.type ?? classElement, setParamType),
        skipEmit: shouldSkip(classElement, false, state.context.targetTag),
        tsNode: classElement,
        tsSymbol: state.context.symbols.getSymbolForDeclaration(classElement)
    };

    visitAccessorDocumentation(state, newProperty, classElement);
    applyPropertyOverride(state, newProperty, classElement);

    if (classElement.modifiers) {
        for (const m of classElement.modifiers) {
            switch (m.kind) {
                case ts.SyntaxKind.AbstractKeyword:
                    newProperty.isAbstract = true;
                    parent.isAbstract = true;
                    newProperty.isVirtual = false;
                    newProperty.isOverride = false;
                    break;
                case ts.SyntaxKind.StaticKeyword:
                    newProperty.isStatic = true;
                    newProperty.isVirtual = false;
                    newProperty.isOverride = false;
                    break;
            }
        }
    }

    newProperty.type.parent = newProperty;

    newProperty.setAccessor = csf.propertyAccessor(
        newProperty,
        'set',
        classElement.body ? state.visitBlock(newProperty, classElement.body) : undefined,
        classElement
    );
    newProperty.setAccessor.valueParameterName = setParamName !== 'value' ? setParamName : undefined;

    parent.members.push(newProperty);
    state.context.symbols.register(newProperty);

    return newProperty.setAccessor;
}

export function visitConstructorDeclaration(
    state: AstTransformer,
    parent: cs.ClassDeclaration,
    classElement: ts.ConstructorDeclaration
) {
    const csConstructor: cs.ConstructorDeclaration = {
        parent: parent,
        nodeType: cs.SyntaxKind.ConstructorDeclaration,
        name: '.ctor',
        parameters: [],
        isStatic: false,
        visibility: mapVisibility(state.context, classElement, cs.Visibility.Public),
        tsNode: classElement,
        skipEmit: shouldSkip(classElement, false, state.context.targetTag)
    };

    // Collect parameter properties (constructor params with visibility/readonly
    // modifiers) so we can synthesise PropertyDeclarations + assignment
    // statements below. The parameter itself still flows through normal
    // visitMethodParameter so it stays in the signature.
    const parameterProperties: Array<{
        propName: string;
        paramName: string;
        tsParam: ts.ParameterDeclaration;
    }> = [];

    for (const p of classElement.parameters) {
        visitMethodParameter(state, csConstructor, p);
        if (ts.isParameterPropertyDeclaration(p, p.parent) && ts.isIdentifier(p.name)) {
            _addParameterProperty(state, parent, p, parameterProperties);
        }
    }

    if (classElement.body) {
        csConstructor.body = state.visitBlock(csConstructor, classElement.body);
        const block = csConstructor.body as cs.Block;
        if (
            block.statements.length > 0 &&
            cs.isExpressionStatement(block.statements[0]) &&
            cs.isInvocationExpression((block.statements[0] as cs.ExpressionStatement).expression) &&
            cs.isBaseLiteralExpression(
                ((block.statements[0] as cs.ExpressionStatement).expression as cs.InvocationExpression).expression
            )
        ) {
            csConstructor.baseConstructorArguments = (
                (block.statements[0] as cs.ExpressionStatement).expression as cs.InvocationExpression
            ).arguments;
            block.statements.shift();

            // subclassing errors with cause forwarding
            if (
                csConstructor.baseConstructorArguments.length === 2 &&
                cs.isAnonymousObjectCreationExpression(csConstructor.baseConstructorArguments[1]) &&
                csConstructor.baseConstructorArguments[1].properties.find(p => p.name === 'cause')
            ) {
                csConstructor.baseConstructorArguments[1] = csConstructor.baseConstructorArguments[1].properties.find(
                    p => p.name === 'cause'
                )!.value;
            }
        }

        if (parameterProperties.length > 0) {
            const assignments: cs.Statement[] = parameterProperties.map(pp =>
                _buildParameterPropertyAssignment(block, pp.propName, pp.paramName, pp.tsParam)
            );
            block.statements.unshift(...assignments);
        }
    }

    parent.members.push(csConstructor);
    return csConstructor;
}

function _addParameterProperty(
    state: AstTransformer,
    parent: cs.ClassDeclaration,
    p: ts.ParameterDeclaration,
    collector: Array<{ propName: string; paramName: string; tsParam: ts.ParameterDeclaration }>
): void {
    const paramName = (p.name as ts.Identifier).text;
    const propName = state.context.toPropertyNameCase(paramName);

    const symbol = state.context.types.getSymbolAtLocation(p.name);
    const type = symbol
        ? state.context.types.getTypeOfSymbolAtLocation(symbol, p)
        : state.context.types.getTypeAtLocation(p);

    let isReadonly = false;
    if (p.modifiers) {
        for (const m of p.modifiers) {
            if (m.kind === ts.SyntaxKind.ReadonlyKeyword) {
                isReadonly = true;
            }
        }
    }

    const csProperty: cs.PropertyDeclaration = {
        parent: parent,
        nodeType: cs.SyntaxKind.PropertyDeclaration,
        isAbstract: false,
        isOverride: false,
        isStatic: false,
        isVirtual: false,
        name: propName,
        type: createLazyTypeRef(state.context, null, p.type ?? p, type),
        visibility: mapVisibility(state.context, p, cs.Visibility.Public),
        tsNode: p,
        tsSymbol: symbol,
        skipEmit: false
    };
    csProperty.type.parent = csProperty;

    if (p.questionToken) {
        csProperty.type.isNullable = true;
    }

    if (p.name) {
        csProperty.documentation = visitDocumentation(state, p.name);
    }

    csProperty.getAccessor = csf.propertyAccessor(csProperty, 'get');
    if (!isReadonly) {
        csProperty.setAccessor = csf.propertyAccessor(csProperty, 'set');
    }

    // Insert the property immediately before the constructor (which is the
    // most recently pushed member at this point — _ pushed by visitConstructorDeclaration
    // only AFTER all parameter processing). The constructor isn't pushed yet,
    // so a plain push() lands the property in source-order before the ctor.
    parent.members.push(csProperty);
    state.context.symbols.register(csProperty);

    collector.push({ propName, paramName, tsParam: p });
}

function _buildParameterPropertyAssignment(
    parent: cs.Block,
    propName: string,
    paramName: string,
    tsParam: ts.ParameterDeclaration
): cs.ExpressionStatement {
    const stmt: cs.ExpressionStatement = {
        nodeType: cs.SyntaxKind.ExpressionStatement,
        parent: parent,
        tsNode: tsParam,
        expression: null!
    };
    const assignment: cs.BinaryExpression = {
        nodeType: cs.SyntaxKind.BinaryExpression,
        parent: stmt,
        tsNode: tsParam,
        left: null!,
        right: null!,
        operator: '='
    };
    const lhs = csf.memberAccess(assignment, csf.thisLiteral(assignment, tsParam), propName, tsParam);
    assignment.left = lhs;
    assignment.right = csf.identifier(assignment, paramName, tsParam);
    stmt.expression = assignment;
    return stmt;
}

export function visitMethodParameter(
    state: AstTransformer,
    parent: cs.MethodDeclarationBase,
    p: ts.ParameterDeclaration
): void {
    parent.parameters.push(makeParameter(state, parent, p));
}

export function makeParameter(
    state: AstTransformer,
    csMethod: cs.Node,
    p: ts.ParameterDeclaration
): cs.ParameterDeclaration {
    const symbol = state.context.types.getSymbolAtLocation(p.name);
    const type = state.context.types.getTypeOfSymbolAtLocation(symbol!, p);

    const csParameter: cs.ParameterDeclaration = {
        nodeType: cs.SyntaxKind.ParameterDeclaration,
        name: (p.name as ts.Identifier).text,
        parent: csMethod,
        type: createLazyTypeRef(
            state.context,
            null,
            p.type ?? p,
            type,
            undefined,
            p.type ? undefined : state.context.numericKinds.writtenTypeNodeOf(p)
        ),
        tsNode: p,
        params: !!p.dotDotDotToken,
        isOptional: !!p.questionToken
    };
    csParameter.type!.parent = csParameter;

    if (p.questionToken) {
        (csParameter.type! as cs.LazyTypeRef).isNullable = true;
    }

    if (p.initializer) {
        csParameter.initializer = state.visitExpression(csParameter, p.initializer) ?? undefined;
        if (csParameter.initializer && cs.isNullLiteral(csParameter.initializer)) {
            csParameter.type!.isNullable = true;
        }
    }

    if (p.name) {
        csParameter.documentation = visitDocumentation(state, p.name);
    }
    return csParameter;
}

export function visitPropertySignature(
    state: AstTransformer,
    parent: cs.ClassDeclaration | cs.InterfaceDeclaration,
    classElement: ts.PropertySignatureDeclaration
) {
    const overridden = state.context.getOverriddenMembers(
        classElement.parent as ts.ClassDeclaration | ts.InterfaceDeclaration,
        classElement,
        false,
        true
    );
    if (overridden.length > 0) {
        // ignore properties repeated in derived interfaces
        return;
    }

    const type = state.context.types.getTypeAtLocation(classElement);
    const csProperty: cs.PropertyDeclaration = {
        parent: parent,
        nodeType: cs.SyntaxKind.PropertyDeclaration,
        isAbstract: false,
        isOverride: false,
        isStatic: false,
        isVirtual: false,
        name: state.context.toPropertyNameCase((classElement.name as ts.Identifier).text),
        type: createLazyTypeRef(state.context, null, classElement.type ?? classElement, type),
        visibility: cs.Visibility.None,
        tsNode: classElement,
        skipEmit: shouldSkip(classElement, false, state.context.targetTag)
    };

    if (classElement.name) {
        csProperty.documentation = visitDocumentation(state, classElement.name);
    }

    visitDocumentationAttributes(state.context, state.attributeNames, csProperty, classElement);

    let isReadonly = false;
    if (classElement.modifiers) {
        for (const m of classElement.modifiers) {
            switch (m.kind) {
                case ts.SyntaxKind.ReadonlyKeyword:
                    isReadonly = true;
                    break;
            }
        }
    }

    csProperty.type.parent = csProperty;
    csProperty.getAccessor = csf.propertyAccessor(csProperty, 'get');
    if (!isReadonly) {
        csProperty.setAccessor = csf.propertyAccessor(csProperty, 'set');
    }

    parent.members.push(csProperty);
    state.context.symbols.register(csProperty);
}

export function visitInterfaceElement(
    state: AstTransformer,
    parent: cs.InterfaceDeclaration,
    classElement: ts.TypeElement
) {
    if (ts.isMethodSignatureDeclaration(classElement) || ts.isPropertySignatureDeclaration(classElement)) {
        // Go through the registry so language-specific wraps (e.g. the
        // Kotlin @async → isAsync handler) fire on interface members.
        state.visit(parent as unknown as cs.Node, classElement);
    } else {
        state.context.addTsNodeDiagnostics(
            classElement,
            `Unsupported interface element: ${ts.SyntaxKind[classElement.kind]}`,
            ts.DiagnosticCategory.Error
        );
    }
}

export function applyMethodOverride(
    state: AstTransformer,
    csMethod: cs.MethodDeclaration,
    classElement: ts.MethodDeclaration
) {
    const overrides = state.context.markOverride(classElement);
    if (overrides.length > 0) {
        csMethod.isOverride = true;
        for (const o of overrides) {
            let type: ts.Type | undefined = undefined;
            let typeNode: ts.TypeNode | undefined = undefined;
            if (ts.isMethodDeclaration(classElement)) {
                const signature = state.context.types.getSignatureFromDeclaration(classElement);
                type = signature ? state.context.types.getReturnTypeOfSignature(signature) : undefined;
            }

            if (!type) {
                return;
            }

            if (ts.isMethodDeclaration(o)) {
                typeNode = o.type;
            } else if (ts.isMethodSignatureDeclaration(o)) {
                typeNode = o.type;
            }

            // Previous `returnType` was a LazyTypeRef allocated upstream; replacing the
            // slot drops the reference, and LazyTypeRef has no global buffer to deregister.
            csMethod.returnType = createLazyTypeRef(
                state.context,
                csMethod,
                typeNode ?? o,
                type,
                undefined,
                // `Iterator<T>` of the library names no numeric family type, the class does
                state.context.isDeclaredInDefaultLibrary(o) ? classElement.type : undefined
            );

            // NOTE: we could also ensure the correct parameter list here
            return;
        }
    }
}

export function applyPropertyOverride(
    state: AstTransformer,
    csProperty: cs.PropertyDeclaration,
    classElement:
        | ts.PropertyDeclaration
        | ts.GetAccessorDeclaration
        | ts.SetAccessorDeclaration
        | ts.PropertySignatureDeclaration
) {
    const overrides = state.context.markOverride(classElement);
    if (overrides.length > 0) {
        csProperty.isOverride = true;
        for (const o of overrides) {
            let type: ts.Type | undefined = undefined;
            let typeNode: ts.TypeNode | undefined = undefined;

            if (ts.isGetAccessorDeclaration(o)) {
                const signature = state.context.types.getSignatureFromDeclaration(o);
                type = signature ? state.context.types.getReturnTypeOfSignature(signature) : undefined;
                typeNode = o.type;
            } else if (ts.isSetAccessorDeclaration(o)) {
                const signature = state.context.types.getSignatureFromDeclaration(o);
                type = signature
                    ? state.context.types.getTypeOfSymbol(state.context.types.getSignatureParameters(signature)[0])
                    : undefined;
                typeNode = o.parameters[0].type;
            } else if (ts.isPropertyDeclaration(o)) {
                type = state.context.types.getTypeAtLocation(o);
                typeNode = o.type;
            } else if (ts.isPropertySignatureDeclaration(o)) {
                type = state.context.types.getTypeAtLocation(o);
                typeNode = o.type;
            }

            if (!type) {
                return;
            }

            // Same rebind dance as applyMethodOverride: drop the previous LazyTypeRef
            // by assignment; no buffer to deregister.
            csProperty.type = createLazyTypeRef(state.context, csProperty, typeNode ?? o, type);
            return;
        }
    }
}

export function visitTopLevelFunctionDeclaration(
    state: AstTransformer,
    parent: cs.ClassDeclaration,
    node: ts.FunctionDeclaration
): cs.MethodDeclaration | null {
    // Skip overload signatures; only emit the implementation.
    if (!node.body) {
        return null;
    }
    if (shouldSkip(node, false, state.context.targetTag)) {
        return null;
    }

    const signature = state.context.types.getSignatureFromDeclaration(node);
    const returnType: ts.Type | undefined = signature
        ? state.context.types.getReturnTypeOfSignature(signature)
        : undefined;

    const csMethod: cs.MethodDeclaration = {
        parent: parent,
        nodeType: cs.SyntaxKind.MethodDeclaration,
        isAbstract: false,
        isOverride: false,
        isStatic: true,
        isVirtual: false,
        isTestMethod: false,
        isGeneratorFunction: !!node.asteriskToken,
        partial: hasTag(node, JsDocTag.partial),
        name: state.context.toMethodNameCase((node.name as ts.Identifier).text),
        parameters: [],
        returnType: createLazyTypeRef(state.context, null, node.type ?? node, returnType),
        visibility: getVisibility(state.context, node),
        tsNode: node,
        tsSymbol: state.context.symbols.getSymbolForDeclaration(node),
        skipEmit: false
    };

    if (node.name) {
        csMethod.documentation = visitDocumentation(state, node.name);
    }

    visitDocumentationAttributes(state.context, state.attributeNames, csMethod, node);

    if (node.modifiers) {
        for (const m of node.modifiers) {
            if (m.kind === ts.SyntaxKind.AsyncKeyword) {
                csMethod.isAsync = true;
            }
        }
    }

    csMethod.returnType.parent = csMethod;

    if (node.typeParameters && node.typeParameters.length > 0) {
        csMethod.typeParameters = [];
        for (const p of node.typeParameters) {
            const csp = visitTypeParameterDeclaration(state, csMethod, p);
            csMethod.typeParameters.push(csp);
        }
    }

    for (const p of node.parameters) {
        visitMethodParameter(state, csMethod, p);
    }

    csMethod.body = state.visitBlock(csMethod, node.body);

    parent.members.push(csMethod);
    state.context.symbols.register(csMethod);

    return csMethod;
}

export function visitTopLevelVariableStatement(
    state: AstTransformer,
    parent: cs.ClassDeclaration,
    node: ts.VariableStatement
): void {
    if (shouldSkip(node, false, state.context.targetTag)) {
        return;
    }
    const isConst = (node.declarationList.flags & ts.NodeFlags.Const) !== 0;
    const visibility = getVisibility(state.context, node);

    for (const decl of node.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) {
            state.context.addTsNodeDiagnostics(
                decl,
                'Destructuring patterns are not supported in top-level declarations',
                ts.DiagnosticCategory.Error
            );
            continue;
        }
        const symbol = state.context.types.getSymbolAtLocation(decl.name);
        const type = symbol
            ? state.context.types.getTypeOfSymbolAtLocation(symbol, decl)
            : state.context.types.getTypeAtLocation(decl);

        const csField: cs.FieldDeclaration = {
            parent: parent,
            nodeType: cs.SyntaxKind.FieldDeclaration,
            name: state.context.toPropertyNameCase(decl.name.text),
            isStatic: true,
            isReadonly: isConst,
            type: createLazyTypeRef(state.context, null, decl.type ?? decl, type),
            visibility: visibility,
            tsNode: decl
        };
        csField.type.parent = csField;

        if (decl.name) {
            csField.documentation = visitDocumentation(state, decl.name);
        }

        if (decl.initializer) {
            csField.initializer = state.visitExpression(csField, decl.initializer) ?? undefined;
        }

        parent.members.push(csField);
        state.context.symbols.register(csField);
    }
}
