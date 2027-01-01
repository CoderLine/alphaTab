import type AstTransformer from '../AstTransformer';
import * as cs from '../ir/Ir';
import * as csf from '../ir/IrFactory';
import { hasTag, JsDocTag } from '../jsDocTags';
import { createLazyTypeRef, getVisibility, shouldSkip, visitDocumentationAttributes } from '../TransformerHelpers';
import type TypeQueries from '../TypeQueries';
import * as ts from '../typescript';
import { visitInterfaceElement, visitMethodParameter } from './Members';
import { visitDiscriminatedUnion, visitRecordDeclaration } from './RecordDecls';

export function visitEnumDeclaration(state: AstTransformer, node: ts.EnumDeclaration) {
    const csEnum: cs.EnumDeclaration = {
        visibility: getVisibility(state.context, node),
        name: node.name.text,
        nodeType: cs.SyntaxKind.EnumDeclaration,
        parent: state.csharpFile.namespace,
        members: [],
        tsNode: node,
        partial: false,
        skipEmit: shouldSkip(node, false, state.context.targetTag),
        tsSymbol: state.context.symbols.getSymbolForDeclaration(node),
        hasVirtualMembersOrSubClasses: false
    };

    if (node.name) {
        csEnum.documentation = visitDocumentation(state, node.name);
    }

    visitDocumentationAttributes(state.context, state.attributeNames, csEnum, node);

    for (const m of node.members) {
        visitEnumMember(state, csEnum, m);
    }

    state.csharpFile.namespace.declarations.push(csEnum);
    state.context.symbols.register(csEnum);
}

export function visitEnumMember(state: AstTransformer, parent: cs.EnumDeclaration, enumMember: ts.EnumMember) {
    const csEnumMember: cs.EnumMember = {
        parent: parent,
        tsNode: enumMember,
        nodeType: cs.SyntaxKind.EnumMember,
        name: enumMember.name.getText(),
        skipEmit: shouldSkip(enumMember, false, state.context.targetTag)
    };

    if (enumMember.initializer) {
        csEnumMember.initializer = state.visitExpression(csEnumMember, enumMember.initializer) ?? undefined;
    }

    if (enumMember.name) {
        csEnumMember.documentation = visitDocumentation(state, enumMember.name);
    }

    visitDocumentationAttributes(state.context, state.attributeNames, csEnumMember, enumMember);

    parent.members.push(csEnumMember);
    state.context.symbols.register(csEnumMember);
}

export function visitTypeAliasDeclaration(state: AstTransformer, node: ts.TypeAliasDeclaration) {
    const _skip = shouldSkip(node, false, state.context.targetTag);
    const isExported = node.modifiers && !!node.modifiers.find(m => m.kind === ts.SyntaxKind.ExportKeyword);
    if (ts.isFunctionTypeNode(node.type)) {
        visitFunctionTypeAliasDeclaration(state, node);
    } else if (ts.isTypeLiteralNode(node.type)) {
        visitTypeLiteralAliasDeclaration(state, node);
    } else if (state.context.isDiscriminatedUnion(node)) {
        visitDiscriminatedUnion(state, node);
    } else if (isExported && !_skip) {
        state.context.addTsNodeDiagnostics(
            node,
            `Unsupported type alias declaration, found ${ts.SyntaxKind[node.type.kind]}`,
            ts.DiagnosticCategory.Error
        );
    } else {
        // non exported type aliases can be replaced by local
        // using statements

        // the type definition has an alias symbol set, we need to handle it sepcial
        // to avoid this type referring to this alias definition itself.

        const using: cs.UsingDeclaration = {
            nodeType: cs.SyntaxKind.UsingDeclaration,
            name: node.name.text,
            parent: state.csharpFile,
            tsNode: node,
            skipEmit: shouldSkip(node, false, state.context.targetTag),
            alias: createLazyTypeRef(state.context, null, node.type, state.context.types.getTypeAtLocation(node.type))
        };
        (using.alias as cs.LazyTypeRef).skipAliasSymbolOnResolve = true;
        state.csharpFile.usings.push(using);
        state.context.symbols.register(using);
    }
}

export function visitFunctionTypeAliasDeclaration(state: AstTransformer, node: ts.TypeAliasDeclaration) {
    const type = node.type as ts.FunctionTypeNode;
    const signature = state.context.types.getSignatureFromDeclaration(type);
    const returnType = state.context.types.getReturnTypeOfSignature(signature!);

    const typeDeclaration: cs.DelegateDeclaration = {
        visibility: getVisibility(state.context, node),
        name: node.name.text,
        nodeType: cs.SyntaxKind.DelegateDeclaration,
        parent: state.csharpFile.namespace,
        parameters: [],
        tsNode: node,
        skipEmit: shouldSkip(node, false, state.context.targetTag),
        partial: false,
        tsSymbol: state.context.symbols.getSymbolForDeclaration(node),
        hasVirtualMembersOrSubClasses: false,
        isStatic: false,
        returnType: createLazyTypeRef(state.context, null, type.type, returnType)
    };

    if (node.name) {
        typeDeclaration.documentation = visitDocumentation(state, node.name);
    }

    visitDocumentationAttributes(state.context, state.attributeNames, typeDeclaration, node);

    if (node.typeParameters) {
        typeDeclaration.typeParameters = node.typeParameters.map(p =>
            visitTypeParameterDeclaration(state, typeDeclaration, p)
        );
    }

    if (!typeDeclaration.skipEmit) {
        for (const m of type.parameters) {
            visitMethodParameter(state, typeDeclaration, m);
        }
    }

    state.csharpFile.namespace.declarations.push(typeDeclaration);
    state.context.symbols.register(typeDeclaration);
}

export function visitTypeLiteralAliasDeclaration(state: AstTransformer, node: ts.TypeAliasDeclaration) {
    visitRecordDeclaration(state, node);
}

export { visitDiscriminatedUnion } from './RecordDecls';

export function visitInterfaceDeclaration(state: AstTransformer, node: ts.InterfaceDeclaration) {
    if (state.context.isRecord(node)) {
        visitRecordDeclaration(state, node);
        return;
    }

    let extendsClauses: ts.HeritageClauseElement[] = [];

    if (node.heritageClauses) {
        for (const c of node.heritageClauses) {
            if (c.token === ts.SyntaxKind.ExtendsKeyword) {
                extendsClauses = c.types.slice();
            }
        }
    }

    const csInterface: cs.InterfaceDeclaration = {
        visibility: getVisibility(state.context, node),
        name: node.name.text,
        nodeType: cs.SyntaxKind.InterfaceDeclaration,
        parent: state.csharpFile.namespace,
        members: [],
        tsNode: node,
        skipEmit: shouldSkip(node, false, state.context.targetTag),
        partial: hasTag(node, JsDocTag.partial),
        tsSymbol: state.context.symbols.getSymbolForDeclaration(node),
        hasVirtualMembersOrSubClasses: false
    };

    if (node.name) {
        csInterface.documentation = visitDocumentation(state, node.name);
    }

    visitDocumentationAttributes(state.context, state.attributeNames, csInterface, node);

    if (node.typeParameters) {
        csInterface.typeParameters = node.typeParameters.map(p => visitTypeParameterDeclaration(state, csInterface, p));
    }

    if (extendsClauses && extendsClauses.length > 0) {
        csInterface.interfaces = extendsClauses.map(n => {
            const inter = createLazyTypeRef(state.context, csInterface, n);
            if (n.typeArguments) {
                inter.typeArguments = n.typeArguments.map(a => createLazyTypeRef(state.context, csInterface, a));
            } else {
                inter.typeArguments = undefined;
            }

            return inter;
        });
    }

    if (!csInterface.skipEmit) {
        for (const m of node.members) {
            visitInterfaceElement(state, csInterface, m);
        }
    }

    state.csharpFile.namespace.declarations.push(csInterface);
    state.context.symbols.register(csInterface);
}

export { visitRecordDeclaration } from './RecordDecls';

export function visitTypeParameterDeclaration(
    state: AstTransformer,
    parent: cs.Node,
    p: ts.TypeParameterDeclaration
): cs.TypeParameterDeclaration {
    const csTypeParameter: cs.TypeParameterDeclaration = {
        nodeType: cs.SyntaxKind.TypeParameterDeclaration,
        name: p.name.text,
        parent: parent,
        tsNode: p
    };

    if (p.constraint) {
        const constraintType = ts.isUnionTypeNode(p.constraint) ? p.constraint.types[0] : p.constraint;
        csTypeParameter.constraint = createLazyTypeRef(state.context, csTypeParameter, constraintType);
    }

    state.context.symbols.register(csTypeParameter);

    state.typeParameterProcessor?.(csTypeParameter, p);

    return csTypeParameter;
}

export { visitTestClass, visitTestClassMethod, visitTestClassProperty, visitTestMethod } from './Tests';

export function visitClassDeclaration(
    state: AstTransformer,
    node: ts.ClassDeclaration,
    _additionalNestedExportDeclarations?: ts.Declaration[],
    _additionalNestedNonExportsDeclarations?: ts.Declaration[],
    globalStatements?: ts.Statement[]
) {
    let extendsClause: ts.HeritageClauseElement | null = null;
    let implementsClauses: ts.HeritageClauseElement[] = [];

    if (node.heritageClauses) {
        for (const c of node.heritageClauses) {
            if (c.token === ts.SyntaxKind.ExtendsKeyword) {
                extendsClause = c.types[0] ?? null;
            }
            if (c.token === ts.SyntaxKind.ImplementsKeyword) {
                implementsClauses = c.types.slice();
            }
        }
    }

    const csClass: cs.ClassDeclaration = csf.classDeclaration(
        state.csharpFile.namespace,
        {
            visibility: getVisibility(state.context, node),
            name: node.name!.text,
            isAbstract: !!node.modifiers && !!node.modifiers.find(m => m.kind === ts.SyntaxKind.AbstractKeyword),
            partial: hasTag(node, JsDocTag.partial),
            members: [],
            skipEmit: shouldSkip(node, false, state.context.targetTag),
            tsSymbol: state.context.symbols.getSymbolForDeclaration(node),
            hasVirtualMembersOrSubClasses: hasTag(node, JsDocTag.open)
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

    if (extendsClause) {
        const ex = extendsClause as ts.HeritageClauseElement;
        const baseClass = createLazyTypeRef(state.context, csClass, ex);
        if (ex.typeArguments) {
            baseClass.typeArguments = ex.typeArguments.map(a => createLazyTypeRef(state.context, csClass, a));
        } else {
            baseClass.typeArguments = [];
        }
        csClass.baseClass = baseClass;
    }

    if (implementsClauses && implementsClauses.length > 0) {
        csClass.interfaces = implementsClauses.map(n => {
            const inter = createLazyTypeRef(state.context, csClass, n);
            if (n.typeArguments) {
                inter.typeArguments = n.typeArguments.map(a => createLazyTypeRef(state.context, csClass, a));
            } else {
                inter.typeArguments = undefined;
            }

            return inter;
        });
    }

    if (!csClass.skipEmit) {
        for (const m of node.members) {
            state.visitClassElement(csClass, m);
        }

        if (globalStatements && globalStatements.length > 0) {
            const staticConstructor = csf.constructorDeclaration(
                csClass,
                {
                    isStatic: true,
                    name: 'cctor',
                    parameters: [],
                    visibility: cs.Visibility.None,
                    body: csf.block(null!, [])
                },
                node
            );

            for (const s of globalStatements) {
                const st = state.visitStatement(staticConstructor.body!, s)!;
                if (st) {
                    (staticConstructor.body as cs.Block).statements.push(st);
                }
            }

            csClass.members.push(staticConstructor);
        }
    }

    state.csharpFile.namespace.declarations.push(csClass);
    state.context.symbols.register(csClass);
}

/**
 * The documentation of the symbol declared by `node`: the comment text of the JSDoc blocks of all
 * its declarations, joined by line breaks, with members without documentation inheriting it from
 * the same-named member of their base types (the rules of the TypeScript language service).
 * Carriage returns are dropped.
 */
export function visitDocumentation(state: AstTransformer, node: ts.Node): cs.DocumentationPart[] | undefined {
    const symbol = state.context.types.getSymbolAtLocation(node);
    if (!symbol) {
        return undefined;
    }

    const documentation: cs.DocumentationPart[] = [];
    for (const part of documentationOfSymbol(state.context.types, symbol)) {
        if (part.link) {
            documentation.push(documentationLink(state.context.types, part.link));
        } else {
            const text = part.text.split('\r').join('');
            if (text.length > 0) {
                documentation.push(text);
            }
        }
    }
    return documentation.length > 0 ? documentation : undefined;
}

type JSDocLinkNode = ts.JSDocLink | ts.JSDocLinkCode | ts.JSDocLinkPlain;

/**
 * The target and label of `{@link name}`, `{@link name label}`, `{@link name | label}` and of the
 * URL forms `{@link https://...}`; for `{@link import('module').name}` the name after the import.
 */
function documentationLink(types: TypeQueries, link: JSDocLinkNode): cs.DocumentationLink {
    const name = link.name ? entityNameText(link.name) : '';
    const url = /^:\/\/\S+/.exec(link.text);
    if (url && (name === 'http' || name === 'https')) {
        return { target: name + url[0], label: linkLabel(link.text.substring(url[0].length)), isUrl: true };
    }
    const imported = /^\(\s*(['"]).*?\1\s*\)\.([\w$.]+)/.exec(link.text);
    if (imported && name === 'import') {
        return { target: imported[2], label: linkLabel(link.text.substring(imported[0].length)), isUrl: false };
    }
    return {
        tsSymbol: link.name ? types.getSymbolAtLocation(link.name) : undefined,
        target: name,
        label: linkLabel(link.text),
        isUrl: false
    };
}

function linkLabel(text: string): string | undefined {
    return text.replace(/^\s*\|/, '').trim() || undefined;
}

function entityNameText(name: ts.EntityName): string {
    return ts.isIdentifier(name) ? name.text : `${entityNameText(name.left)}.${name.right.text}`;
}

interface DocPart {
    kind: 'text' | 'lineBreak' | 'link';
    text: string;
    link?: JSDocLinkNode;
}

const lineBreakPart: DocPart = { kind: 'lineBreak', text: '\n' };

function documentationOfSymbol(types: TypeQueries, symbol: ts.Symbol): DocPart[] {
    return documentationOfDeclarations(types, symbol.name, types.getDeclarations(symbol));
}

function documentationOfDeclarations(
    types: TypeQueries,
    name: string,
    declarations: readonly ts.Declaration[] | undefined
): DocPart[] {
    if (!declarations) {
        return [];
    }
    let doc = commentPartsOfDeclarations(declarations);
    if (doc.length === 0 || declarations.some(hasInheritDocTag)) {
        const seenSymbols = new Set<ts.Symbol>();
        for (const declaration of declarations) {
            const inherited = forEachBaseMember(types, declaration, name, baseMember => {
                if (seenSymbols.has(baseMember)) {
                    return undefined;
                }
                seenSymbols.add(baseMember);
                return ts.isGetAccessorDeclaration(declaration) || ts.isSetAccessorDeclaration(declaration)
                    ? accessorDocumentation(types, baseMember, declaration)
                    : documentationOfSymbol(types, baseMember);
            });
            if (inherited) {
                doc = doc.length === 0 ? inherited.slice() : inherited.concat(lineBreakPart, doc);
            }
        }
    }
    return doc;
}

/** The documentation of the accessors of `member` of the same kind as `accessor`, falling back to all its declarations. */
function accessorDocumentation(
    types: TypeQueries,
    member: ts.Symbol,
    accessor: ts.GetAccessorDeclaration | ts.SetAccessorDeclaration
): DocPart[] {
    const sameKind = types.getDeclarations(member)?.filter(d => d.kind === accessor.kind);
    const doc = documentationOfDeclarations(types, member.name, sameKind);
    return doc.length > 0 ? doc : documentationOfSymbol(types, member);
}

function hasInheritDocTag(declaration: ts.Declaration): boolean {
    return ts.getJSDocTags(declaration).some(t => t.tagName.text === 'inheritDoc' || t.tagName.text === 'inheritdoc');
}

/** The comment parts of the JSDoc of each distinct declaration, deduplicated and separated by line breaks. */
function commentPartsOfDeclarations(declarations: readonly ts.Declaration[]): DocPart[] {
    const lists: DocPart[][] = [];
    for (const declaration of new Set(declarations)) {
        for (const jsDoc of ts.getJSDocCommentsAndTags(declaration)) {
            const inheritDoc = ts.isJSDoc(jsDoc)
                ? jsDoc.tags?.find(
                      t =>
                          t.kind === ts.SyntaxKind.JSDocUnknownTag &&
                          (t.tagName.text === 'inheritDoc' || t.tagName.text === 'inheritdoc')
                  )
                : undefined;
            const hasComment = !!jsDoc.comment && jsDoc.comment.length > 0;
            if ((!hasComment && !inheritDoc) || isTypedefOnlyJSDoc(jsDoc)) {
                continue;
            }
            let parts = hasComment ? commentParts(jsDoc.comment!) : [];
            if (inheritDoc?.comment && inheritDoc.comment.length > 0) {
                parts = parts.concat(commentParts(inheritDoc.comment));
            }
            if (!lists.some(l => areIdenticalParts(l, parts))) {
                lists.push(parts);
            }
        }
    }
    return lists.flatMap((l, i) => (i === 0 ? l : [lineBreakPart, ...l]));
}

/** A JSDoc block declaring typedefs or callbacks, which documents those instead of the host declaration. */
function isTypedefOnlyJSDoc(jsDoc: ts.JSDoc | ts.JSDocTag): boolean {
    return (
        ts.isJSDoc(jsDoc) &&
        !!jsDoc.tags &&
        jsDoc.tags.some(t => ts.isJSDocTypedefTag(t) || ts.isJSDocCallbackTag(t)) &&
        !jsDoc.tags.some(t => ts.isJSDocParameterTag(t) || ts.isJSDocReturnTag(t))
    );
}

/** The parts of a comment, without trailing whitespace. */
function commentParts(comment: ts.NodeArray<ts.JSDocComment>): DocPart[] {
    const parts: DocPart[] = comment.map(c =>
        c.kind === ts.SyntaxKind.JSDocText
            ? { kind: 'text', text: c.text }
            : { kind: 'link', text: c.getSourceFile().text.substring(c.pos, c.end), link: c }
    );
    const last = parts[parts.length - 1];
    if (last?.kind === 'text') {
        last.text = last.text.trimEnd();
    }
    return parts;
}

function areIdenticalParts(a: readonly DocPart[], b: readonly DocPart[]): boolean {
    return a.length === b.length && a.every((p, i) => p.kind === b[i].kind && p.text === b[i].text);
}

/**
 * Calls `callback` with the member named `name` of each base type of the class or interface
 * declaring `declaration` (constructor parameters belong to the class), in heritage order, until it
 * returns a value.
 */
function forEachBaseMember<T>(
    types: TypeQueries,
    declaration: ts.Declaration,
    name: string,
    callback: (member: ts.Symbol) => T | undefined
): T | undefined {
    const owner =
        declaration.parent?.kind === ts.SyntaxKind.Constructor ? declaration.parent.parent : declaration.parent;
    if (!owner) {
        return undefined;
    }
    const isStatic = !!declaration.getModifiers()?.some(m => m.kind === ts.SyntaxKind.StaticKeyword);
    for (const baseTypeNode of baseTypeNodes(owner)) {
        const baseType = types.getTypeAtLocation(baseTypeNode);
        const baseSymbol = types.getSymbolOfType(baseType);
        const type = isStatic && baseSymbol ? types.getTypeOfSymbol(baseSymbol) : baseType;
        const member = types.getPropertyOfType(type, name);
        const result = member ? callback(member) : undefined;
        if (result !== undefined) {
            return result;
        }
    }
    return undefined;
}

/** The `extends` types of an interface; the first `extends` type and the `implements` types of a class. */
function baseTypeNodes(node: ts.Node): readonly ts.HeritageClauseElement[] {
    const clauseTypes = (clauses: ts.NodeArray<ts.HeritageClause> | undefined, token: ts.SyntaxKind) =>
        clauses?.find(c => c.token === token)?.types ?? [];
    if (ts.isInterfaceDeclaration(node)) {
        return clauseTypes(node.heritageClauses, ts.SyntaxKind.ExtendsKeyword);
    }
    if (ts.isClassLike(node)) {
        return [
            ...clauseTypes(node.heritageClauses, ts.SyntaxKind.ExtendsKeyword).slice(0, 1),
            ...clauseTypes(node.heritageClauses, ts.SyntaxKind.ImplementsKeyword)
        ];
    }
    return [];
}

export {
    applyMethodOverride,
    applyPropertyOverride,
    makeParameter,
    visitConstructorDeclaration,
    visitGetAccessor,
    visitIndexSignature,
    visitInterfaceElement,
    visitMethodDeclaration,
    visitMethodParameter,
    visitMethodSignature,
    visitPropertyDeclaration,
    visitPropertySignature,
    visitSetAccessor
} from './Members';
export { _collectMembers, createDiscriminatedUnionBaseInterface, createDiscriminatedUnionClass } from './RecordDecls';
