import type AstTransformer from '../AstTransformer';
import * as cs from '../ir/Ir';
import * as csf from '../ir/IrFactory';
import { NumericConversion } from '../numeric/NumericConversion';
import { createLazyTypeRef, tryCreateEnumAccess } from '../TransformerHelpers';
import { AlphaTabCore, TsBuiltin } from '../typeRegistry';
import * as ts from '../typescript';
import { wrapIntoCastToTargetType } from './ExprHelpers';

export function visitNullLiteral(_state: AstTransformer, parent: cs.Node, expression: ts.NullLiteral) {
    return csf.nullLiteral(parent, expression);
}

export function visitBooleanLiteral(_state: AstTransformer, parent: cs.Node, expression: ts.BooleanLiteral) {
    return expression.kind === ts.SyntaxKind.TrueKeyword
        ? csf.trueLiteral(parent, expression)
        : csf.falseLiteral(parent, expression);
}

export function visitNumericLiteral(state: AstTransformer, parent: cs.Node, expression: ts.NumericLiteral) {
    const numeric = csf.numericLiteral(parent, expression.text, expression);

    // ensure number literals assigned to any/unknown
    // are casted explicitly to double (to avoid ending up with ints later expected as doubles)
    if (state.context.smartCast.isUnknown(expression)) {
        return wrapIntoCastToTargetType(state, numeric);
    }

    // smartcast to enum
    const type = state.context.types.getContextualType(expression);
    if (type && state.context.isEnum(type)) {
        const enumAccess = tryCreateEnumAccess(state.context, parent, type, expression);
        if (enumAccess) {
            return enumAccess;
        }
    }

    return numeric;
}

export function visitBigIntLiteral(state: AstTransformer, parent: cs.Node, expression: ts.BigIntLiteral) {
    const numeric = csf.numericLiteral(parent, expression.text.replace('n', 'L'), expression); // map javascript bigints to 64bit longs in target language

    // ensure number literals assigned to any/unknown
    // are casted explicitly to double (to avoid ending up with ints later expected as doubles)
    if (state.context.smartCast.isUnknown(expression)) {
        return wrapIntoCastToTargetType(state, numeric);
    }

    return numeric;
}

export function visitStringLiteral(_state: AstTransformer, parent: cs.Node, expression: ts.StringLiteral) {
    return csf.stringLiteral(parent, ts.literalText(expression), expression);
}

export function visitRegularExpressionLiteral(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.RegularExpressionLiteral
) {
    const end = expression.text.lastIndexOf('/');
    const source = expression.text.substring(1, end);
    const flags = expression.text.substring(end + 1);
    if (!state.context.layout.isTest(expression.getSourceFile().fileName) && !isSharedPattern(source, flags)) {
        state.context.addTsNodeDiagnostics(
            expression,
            'C# and Kotlin only support patterns of characters, classes such as [^a-z], groups and +, with the flag g',
            ts.DiagnosticCategory.Error
        );
    }

    const regExp = csf.newExpression(parent, null!, [], expression);
    regExp.type = csf.typeReference(regExp, state.context.makeTypeName(AlphaTabCore.regExp));
    regExp.arguments = [csf.stringLiteral(regExp, source, expression), csf.stringLiteral(regExp, flags, expression)];
    return regExp;
}

/** Whether the search gives the same matches on all platforms: no escapes, and nothing that can match an empty text. */
function isSharedPattern(source: string, flags: string): boolean {
    const part = String.raw`(?:[^\\^$.*+?()[\]{}|]|\[\^?(?:(?!&&)[^\\[\]])+\])\+?`;
    return new RegExp(`^(?:${part}|\\((?:${part})+\\))+$`).test(source) && /^g?$/.test(flags);
}

export function visitNoSubstitutionTemplateLiteral(
    _state: AstTransformer,
    parent: cs.Node,
    expression: ts.NoSubstitutionTemplateLiteral
): cs.Expression {
    return csf.stringLiteral(parent, ts.literalText(expression), expression);
}

export function visitTemplateExpression(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.TemplateExpression
): cs.Expression {
    const templateString = {
        parent: parent,
        nodeType: cs.SyntaxKind.StringTemplateExpression,
        tsNode: expression,
        chunks: []
    } as cs.StringTemplateExpression;

    const head = ts.literalText(expression.head);
    if (head) {
        templateString.chunks.push(csf.stringLiteral(templateString, head, expression.head));
    }

    for (const s of expression.templateSpans) {
        const e = state.visitExpression(templateString, s.expression);
        if (e) {
            templateString.chunks.push(NumericConversion.familyToStringOperand(state, e, s.expression));
        }
        templateString.chunks.push(csf.stringLiteral(templateString, ts.literalText(s.literal), s));
    }

    return templateString;
}

export function visitSpreadElement(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.SpreadElement
): cs.SpreadExpression {
    return {
        nodeType: cs.SyntaxKind.SpreadExpression,
        expression: state.visitExpression(parent, expression.expression)
    } as cs.SpreadExpression;
}

export function visitArrayLiteralExpression(
    state: AstTransformer,
    parent: cs.Node,
    expression: ts.ArrayLiteralExpression
): cs.Expression {
    const type = state.context.types.getTypeAtLocation(expression);
    if (state.context.types.isTupleType(type)) {
        // deconstruction
        // [x, y] = expression
        if (
            ts.isBinaryExpression(expression.parent) &&
            expression.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            expression.parent.left === expression
        ) {
            const csExpr = {
                parent: parent,
                nodeType: cs.SyntaxKind.DeconstructDeclaration,
                names: []
            } as cs.DeconstructDeclaration;

            for (const m of expression.elements) {
                if (ts.isIdentifier(m)) {
                    csExpr.names.push(m.text);
                } else {
                    state.context.addNodeDiagnostics(
                        parent,
                        'Unsupported tuple destruction',
                        ts.DiagnosticCategory.Error
                    );
                }
            }

            return csExpr;
        }

        const csExpr = csf.newExpression(parent, null!, [], expression);

        csExpr.type = state.context.makeArrayTupleType(csExpr, []);

        let tupleType = state.context.types.getContextualType(expression);
        let typeArgs = tupleType ? state.context.types.getTypeArguments(tupleType as ts.TypeReference) : undefined;
        let isAliasedTuple = false;

        if (!typeArgs || typeArgs.length !== expression.elements.length) {
            // x ? [tuple, type] : undefined
            if (ts.isConditionalExpression(expression.parent)) {
                const parentContextualType = state.context.types.getContextualType(expression.parent);
                const parentType = parentContextualType
                    ? state.context.types.getNonNullableType(parentContextualType)
                    : undefined;

                if (parentType && state.context.types.isTupleType(parentType)) {
                    tupleType = parentType;
                    typeArgs = state.context.types.getTypeArguments(tupleType as ts.TypeReference);
                }
            } else if (ts.isArrayLiteralExpression(expression.parent)) {
                // array of arraytuples, use the exact type declared
                const parentContextualType = state.context.types.getContextualType(expression.parent);
                if (
                    parentContextualType &&
                    state.context.types.getSymbolOfType(parentContextualType)?.name === TsBuiltin.Array &&
                    !state.context.types.isTupleType(parentContextualType)
                ) {
                    const elementTypeCandidates = [
                        state.context.types.getTypeArguments(parentContextualType as ts.TypeReference)![0]
                    ];
                    elementTypeCandidates.push(state.context.types.getNonNullableType(elementTypeCandidates[0]));
                    for (const t of elementTypeCandidates) {
                        if (state.context.types.isTupleType(t)) {
                            tupleType = t;
                            typeArgs = state.context.types.getTypeArguments(tupleType as ts.TypeReference);
                            break;
                        } else if (state.context.types.getAliasSymbol(t)) {
                            tupleType = t;
                            typeArgs = [];
                            isAliasedTuple = true;
                            break;
                        }
                    }
                }
            }
        }

        if (isAliasedTuple) {
            csExpr.type = createLazyTypeRef(state.context, csExpr.type, expression, tupleType);
        } else {
            if (!typeArgs || typeArgs.length !== expression.elements.length) {
                tupleType = type;
                typeArgs = state.context.types.getTypeArguments(tupleType as ts.TypeReference);
            }

            (csExpr.type as cs.ArrayTupleNode).types = typeArgs!.map((p, i) =>
                createLazyTypeRef(
                    state.context,
                    csExpr.type,
                    expression.elements[i],
                    p,
                    undefined,
                    state.context.numericKinds.writtenTupleElementTypeNode(expression, i)
                )
            );
        }

        for (const e of expression.elements) {
            const ex = state.visitExpression(csExpr, e);
            if (ex) {
                csExpr.arguments!.push(ex);
            }
        }

        return csExpr;
    }
    const csExpr = {
        parent: parent,
        tsNode: expression,
        nodeType: cs.SyntaxKind.ArrayCreationExpression,
        values: []
    } as cs.ArrayCreationExpression;

    let contextual = state.context.types.getContextualType(expression);
    if (contextual && (contextual.flags & ts.TypeFlags.Unknown) !== 0) {
        contextual = type;
    }
    if (
        !contextual ||
        !state.context.types.getSymbolOfType(contextual) ||
        state.context.types.getSymbolOfType(contextual).name !== TsBuiltin.Iterable
    ) {
        csExpr.type = createLazyTypeRef(
            state.context,
            csExpr,
            expression,
            contextual,
            undefined,
            state.context.numericKinds.slotTypeNodeOfConsumer(expression)
        );
    }

    for (const e of expression.elements) {
        const ex = state.visitExpression(csExpr, e);
        if (ex) {
            csExpr.values!.push(ex);
        }
    }

    return csExpr;
}

export function isSetInitializer(state: AstTransformer, expression: ts.ArrayLiteralExpression) {
    const isCandidate = expression.parent.kind === ts.SyntaxKind.NewExpression;
    if (!isCandidate) {
        return false;
    }

    return (
        state.context.types.getSymbolOfType(state.context.types.getTypeAtLocation(expression.parent)).name ===
        TsBuiltin.Set
    );
}
