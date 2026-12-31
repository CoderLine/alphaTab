import path from 'node:path';
import type { LanguageDescriptor } from '../AstTransformer';
import type EmitterContextBase from '../EmitterContextBase';
import type { HandlerRegistry } from '../HandlerRegistry';
import * as cs from '../ir/Ir';
import { createLazyTypeRef } from '../TransformerHelpers';
import { getFamilyMapTypes, getNarrowingFilterTypes, getPromiseRejectResultType } from '../transforms/Calls';
import * as Decls from '../transforms/Declarations';
import * as Exprs from '../transforms/Expressions';
import * as Stmts from '../transforms/Statements';
import * as Tests from '../transforms/Tests';
import * as ts from '../typescript';

export const CSharpLanguage: LanguageDescriptor = {
    fileExtension: '.cs',

    attributeNames: {
        testClassAttribute: 'alphaTab.test.TestClass',
        testMethodAttribute: 'alphaTab.test.TestMethod',
        snapshotFileAttribute: 'alphaTab.test.SnapshotFile',
        deprecatedAttributeName: 'system.ObsoleteAttribute'
    },

    buildFileName(fileName: string, context: EmitterContextBase, isTestFile: boolean): string {
        const ext = '.cs';
        const firstDir = fileName.indexOf(path.sep);
        const base = fileName.substring(firstDir + 1).replace(/\.[^/.]+$/, '');
        return path.join(isTestFile ? context.testOutDir : context.srcOutDir, base + ext);
    },

    registerHandlers(registry: HandlerRegistry): void {
        // ── Expressions ───────────────────────────────────────────────────────
        registry.register(ts.SyntaxKind.PrefixUnaryExpression, Exprs.visitPrefixUnaryExpression);
        registry.register(ts.SyntaxKind.PostfixUnaryExpression, Exprs.visitPostfixUnaryExpression);
        registry.register(ts.SyntaxKind.NullKeyword, Exprs.visitNullLiteral);
        registry.register(ts.SyntaxKind.TrueKeyword, Exprs.visitBooleanLiteral);
        registry.register(ts.SyntaxKind.FalseKeyword, Exprs.visitBooleanLiteral);
        registry.register(ts.SyntaxKind.ThisKeyword, Exprs.visitThisExpression);
        registry.register(ts.SyntaxKind.SuperKeyword, Exprs.visitSuperLiteralExpression);
        registry.register(ts.SyntaxKind.TypeOfExpression, Exprs.visitTypeOfExpression);
        registry.register(ts.SyntaxKind.AwaitExpression, Exprs.visitAwaitExpression);
        registry.register(ts.SyntaxKind.BinaryExpression, Exprs.visitBinaryExpression);
        registry.register(ts.SyntaxKind.ConditionalExpression, Exprs.visitConditionalExpression);
        registry.register(ts.SyntaxKind.FunctionExpression, Exprs.visitFunctionExpression);
        registry.register(ts.SyntaxKind.ArrowFunction, Exprs.visitArrowExpression);
        registry.register(ts.SyntaxKind.RegularExpressionLiteral, Exprs.visitRegularExpressionLiteral);
        registry.register(ts.SyntaxKind.NumericLiteral, Exprs.visitNumericLiteral);
        registry.register(ts.SyntaxKind.BigIntLiteral, Exprs.visitBigIntLiteral);
        registry.register(ts.SyntaxKind.TemplateExpression, Exprs.visitTemplateExpression);
        registry.register(ts.SyntaxKind.NoSubstitutionTemplateLiteral, Exprs.visitNoSubstitutionTemplateLiteral);
        registry.register(ts.SyntaxKind.TypeAssertionExpression, Exprs.visitTypeAssertionExpression);
        registry.register(ts.SyntaxKind.ParenthesizedExpression, Exprs.visitParenthesizedExpression);
        registry.register(ts.SyntaxKind.ArrayLiteralExpression, Exprs.visitArrayLiteralExpression);
        registry.register(ts.SyntaxKind.PropertyAccessExpression, Exprs.visitPropertyAccessExpression);
        registry.register(ts.SyntaxKind.ObjectLiteralExpression, Exprs.visitObjectLiteralExpression);
        registry.register(ts.SyntaxKind.ElementAccessExpression, Exprs.visitElementAccessExpression);
        registry.register(ts.SyntaxKind.CallExpression, (t, p, n) => {
            const call = n as ts.CallExpression;
            if (ts.isIdentifier(call.expression) && call.expression.text === 'describe') {
                Tests.visitTestClass(t, call);
                return null;
            }
            const invocation = Exprs.visitCallExpression(t, p, call);
            const promiseResult =
                invocation && cs.isInvocationExpression(invocation) && getPromiseRejectResultType(t, call);
            if (promiseResult) {
                // the result type comes from the call's context, which C# does not infer from
                (invocation as cs.InvocationExpression).typeArguments = [
                    createLazyTypeRef(t.context, invocation, call, promiseResult)
                ];
            }
            const narrowing = invocation && cs.isInvocationExpression(invocation) && getNarrowingFilterTypes(t, call);
            if (narrowing) {
                // TypeHelper.Filter<T, TResult> casts the matches to the narrowed type
                (invocation as cs.InvocationExpression).typeArguments = [
                    createLazyTypeRef(t.context, invocation, call, narrowing.source),
                    createLazyTypeRef(t.context, invocation, call, narrowing.narrowed)
                ];
            }
            const familyMap = invocation && cs.isInvocationExpression(invocation) && getFamilyMapTypes(t, call);
            if (familyMap) {
                familyMap.source.parent = invocation;
                familyMap.result.parent = invocation;
                (invocation as cs.InvocationExpression).typeArguments = [familyMap.source, familyMap.result];
            }
            return invocation;
        });
        registry.register(ts.SyntaxKind.NewExpression, Exprs.visitNewExpression);
        registry.register(ts.SyntaxKind.AsExpression, Exprs.visitAsExpression);
        registry.register(ts.SyntaxKind.NonNullExpression, Exprs.visitNonNullExpression);
        registry.register(ts.SyntaxKind.Identifier, Exprs.visitIdentifier);
        registry.register(ts.SyntaxKind.StringLiteral, Exprs.visitStringLiteral);
        registry.register(ts.SyntaxKind.SpreadElement, Exprs.visitSpreadElement);
        registry.register(ts.SyntaxKind.YieldExpression, Exprs.visitYieldExpression);

        // ── Statements ────────────────────────────────────────────────────────
        // The main statement routing switch lives in Stmts.visitStatement, which
        // applies the @target skip filter. Statements registered via specialised
        // handlers must perform the same skip check themselves; otherwise nodes
        // with /*@target web*/ markers leak through and emit on non-web targets.
        registry.register(ts.SyntaxKind.Block, (t, p, n) => Stmts.visitStatement(t, p, n as ts.Statement));
        registry.register(ts.SyntaxKind.VariableStatement, (t, p, n) => Stmts.visitStatement(t, p, n as ts.Statement));
        registry.register(ts.SyntaxKind.ExpressionStatement, (t, p, n) =>
            Stmts.visitStatement(t, p, n as ts.Statement)
        );
        registry.register(ts.SyntaxKind.IfStatement, (t, p, n) => Stmts.visitStatement(t, p, n as ts.Statement));
        registry.register(ts.SyntaxKind.DoStatement, (t, p, n) => Stmts.visitStatement(t, p, n as ts.Statement));
        registry.register(ts.SyntaxKind.WhileStatement, (t, p, n) => Stmts.visitStatement(t, p, n as ts.Statement));
        registry.register(ts.SyntaxKind.ForStatement, (t, p, n) => Stmts.visitStatement(t, p, n as ts.Statement));
        registry.register(ts.SyntaxKind.ForOfStatement, (t, p, n) => Stmts.visitStatement(t, p, n as ts.Statement));
        registry.register(ts.SyntaxKind.ForInStatement, (t, p, n) => Stmts.visitStatement(t, p, n as ts.Statement));
        registry.register(ts.SyntaxKind.BreakStatement, (t, p, n) => Stmts.visitStatement(t, p, n as ts.Statement));
        registry.register(ts.SyntaxKind.ContinueStatement, (t, p, n) => Stmts.visitStatement(t, p, n as ts.Statement));
        registry.register(ts.SyntaxKind.ReturnStatement, (t, p, n) => {
            const statement = Stmts.visitStatement(t, p, n as ts.Statement);
            const value = statement && cs.isReturnStatement(statement) && statement.expression;
            if (value && cs.isNullLiteral(value)) {
                const result = ts.findAncestor(n, ts.isFunctionLike)?.type;
                const types = result && ts.isUnionTypeNode(result) ? result.types : [];
                if (types.some(r => t.context.types.isTypeParameter(t.context.types.getTypeFromTypeNode(r)))) {
                    // a type parameter can be a number, which has no `null`
                    (value as cs.Node).nodeType = cs.SyntaxKind.DefaultExpression;
                }
            }
            return statement;
        });
        registry.register(ts.SyntaxKind.WithStatement, (t, p, n) => Stmts.visitStatement(t, p, n as ts.Statement));
        registry.register(ts.SyntaxKind.SwitchStatement, (t, p, n) => Stmts.visitStatement(t, p, n as ts.Statement));
        registry.register(ts.SyntaxKind.LabeledStatement, (t, p, n) => Stmts.visitStatement(t, p, n as ts.Statement));
        registry.register(ts.SyntaxKind.ThrowStatement, (t, p, n) => Stmts.visitStatement(t, p, n as ts.Statement));
        registry.register(ts.SyntaxKind.TryStatement, (t, p, n) => Stmts.visitStatement(t, p, n as ts.Statement));
        registry.register(ts.SyntaxKind.FunctionDeclaration, Exprs.visitFunctionDeclaration);

        // ── Class elements ────────────────────────────────────────────────────
        registry.register(ts.SyntaxKind.Constructor, (t, p, n) => {
            return Decls.visitConstructorDeclaration(t, p as any, n as ts.ConstructorDeclaration);
        });
        registry.register(ts.SyntaxKind.MethodSignature, (t, p, n) => {
            return Decls.visitMethodSignature(t, p as any, n as ts.MethodSignatureDeclaration);
        });
        registry.register(ts.SyntaxKind.MethodDeclaration, (t, p, n) => {
            return Decls.visitMethodDeclaration(t, p as any, n as ts.MethodDeclaration);
        });
        registry.register(ts.SyntaxKind.PropertySignature, (t, p, n) => {
            Decls.visitPropertySignature(t, p as any, n as ts.PropertySignatureDeclaration);
            return null;
        });
        registry.register(ts.SyntaxKind.PropertyDeclaration, (t, p, n) => {
            return Decls.visitPropertyDeclaration(t, p as any, n as ts.PropertyDeclaration);
        });
        registry.register(ts.SyntaxKind.GetAccessor, (t, p, n) => {
            Decls.visitGetAccessor(t, p as any, n as ts.GetAccessorDeclaration);
            return null;
        });
        registry.register(ts.SyntaxKind.SetAccessor, (t, p, n) => {
            Decls.visitSetAccessor(t, p as any, n as ts.SetAccessorDeclaration);
            return null;
        });

        registry.register(ts.SyntaxKind.IndexSignature, (t, p, n) => {
            Decls.visitIndexSignature(t, p as any, n as ts.IndexSignatureDeclaration);
            return null;
        });

        // ── Top-level declarations ────────────────────────────────────────────
        registry.register(ts.SyntaxKind.ClassDeclaration, (t, _p, n) => {
            Decls.visitClassDeclaration(
                t,
                n as ts.ClassDeclaration,
                t._pendingNestedExports,
                t._pendingNestedNonExports,
                t._pendingGlobalStatements
            );
            return null;
        });
        registry.register(ts.SyntaxKind.EnumDeclaration, (t, _p, n) => {
            Decls.visitEnumDeclaration(t, n as ts.EnumDeclaration);
            return null;
        });
        registry.register(ts.SyntaxKind.InterfaceDeclaration, (t, _p, n) => {
            Decls.visitInterfaceDeclaration(t, n as ts.InterfaceDeclaration);
            return null;
        });
        registry.register(ts.SyntaxKind.TypeAliasDeclaration, (t, _p, n) => {
            Decls.visitTypeAliasDeclaration(t, n as ts.TypeAliasDeclaration);
            return null;
        });
    }
};
