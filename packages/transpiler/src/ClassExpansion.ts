import fs from 'node:fs';
import { createFileSystemLayer } from 'typescript/fs';
import type { RequestFileSystem } from 'typescript/proto';
import type { API, DiagnosticCategory } from 'typescript/sync';
import { createFileDiagnostic, type TranspilerDiagnostic } from './Diagnostics';
import { findAllTags, getTagComment, hasTag, JsDocTag } from './jsDocTags';
import * as ts from './typescript';

/** A piece of an expanded text. It was taken from the range `[start, end)` of the file or stands for it. */
interface TextPart {
    text: string;
    start: number;
    end: number;
}

/** The replacement of the range `[start, end)` of a source file. */
interface Edit {
    start: number;
    end: number;
    parts: TextPart[];
}

/** A class derived from a class tagged `@expand`. */
interface DerivedClass {
    declaration: ts.ClassDeclaration;
    /** The class with its own type parameters as a type: `DoubleObjectMap<V>`. */
    type: string;
    base: ts.ClassDeclaration;
    extendsClause: ts.HeritageClause;
    /** The written type arguments of the base class by the name of its type parameter. */
    typeArguments: ReadonlyMap<string, string>;
}

/** What the names of the variants add to the name of their method. */
export type VariantSuffix = 'OrThrow' | 'OrDefault';

/** The type `T` in the result `T | undefined` of a method. */
export function optionalResultOf(member: ts.ClassElement): ts.TypeNode | undefined {
    const types = ts.isMethodDeclaration(member) && member.type && ts.isUnionTypeNode(member.type) && member.type.types;
    return types && types.length === 2 && types[1].kind === ts.SyntaxKind.UndefinedKeyword ? types[0] : undefined;
}

type DerivedClasses = ReadonlyMap<ts.ClassDeclaration, DerivedClass>;

/**
 * Expands the classes derived from a class tagged `@expand`, in memory and before the program is
 * created: the members of the base class are copied into every derived class, with the type
 * arguments of its `extends` clause in place of the type parameters and its own name in place of
 * the base class. An abstract base class disappears, also under a class that is tagged itself. Its members keep
 * its `@target` tags.
 *
 * A method with the result `T | undefined`, where `T` stands for a number, gets two variants for Kotlin, which has
 * numbers that can be missing only as objects: `getOrThrow(key)` and `getOrDefault(key, defaultValue)` for `get(key)`.
 * They replace the statement `return undefined;`. Every other form of a missing result is an error of the compiler at
 * the position in the method.
 */
export class ClassExpansion {
    private readonly _files = new Map<string, { file: ts.SourceFile; parts: TextPart[] }>();

    public static expand(api: API, fileNames: readonly string[]): ClassExpansion {
        const expansion = new ClassExpansion();
        for (const fileName of fileNames) {
            // the tag is rare: only files that contain it are parsed
            if (fs.readFileSync(fileName, 'utf8').includes(`@${JsDocTag.expand}`)) {
                const lease = api.createSourceFileFromFile(fileName);
                expansion._expandFile(lease.sourceFile);
                lease.dispose();
            }
        }
        return expansion;
    }

    /** The expanded files as a layer over the real ones; `undefined` if nothing was expanded. */
    public get fileSystem(): RequestFileSystem | undefined {
        return this._files.size === 0
            ? undefined
            : createFileSystemLayer(
                  [...this._files].map(([fileName, { parts }]) => [fileName, parts.map(p => p.text).join('')])
              );
    }

    /**
     * `diagnostics` of the expanded program with the positions of the sources as written, without those about
     * declarations that expansion made unused.
     */
    public toOriginal(diagnostics: readonly TranspilerDiagnostic[]): TranspilerDiagnostic[] {
        return diagnostics.flatMap(d => {
            const expanded = d.fileName && this._files.get(d.fileName);
            if (!expanded) {
                return [d];
            }
            if (d.reportsUnnecessary) {
                return [];
            }
            const [start, startEnd] = ClassExpansion._locate(expanded.parts, d.pos);
            const [, end] = ClassExpansion._locate(expanded.parts, Math.max(d.pos, d.end - 1));
            const category = d.category as DiagnosticCategory;
            return [createFileDiagnostic(expanded.file, start, end > start ? end : startEnd, d.text, category, d.code)];
        });
    }

    /** The original range of the character at `position` of the expanded text. */
    private static _locate(parts: readonly TextPart[], position: number): [number, number] {
        let offset = position;
        let index = 0;
        while (index < parts.length - 1 && offset >= parts[index].text.length) {
            offset -= parts[index].text.length;
            index++;
        }
        const { text, start, end } = parts[index];
        const isVerbatim = text.length === end - start;
        return isVerbatim ? [start + offset, start + offset + 1] : [start, end];
    }

    private _expandFile(file: ts.SourceFile): void {
        const classes = file.statements.filter(ts.isClassDeclaration).filter(c => c.name);
        const bases = new Map(classes.filter(c => hasTag(c, JsDocTag.expand)).map(c => [c.name!.text, c]));
        const derived = new Map(
            classes.flatMap(c => ClassExpansion._derivedClass(c, bases) ?? []).map(d => [d.declaration, d])
        );
        const edits: Edit[] = [...bases.values()]
            .filter(c => ClassExpansion._modifier(c, ts.SyntaxKind.AbstractKeyword))
            .map(c => ({ start: c.pos, end: c.end, parts: [] }));
        edits.push(...[...derived.values()].flatMap(c => ClassExpansion._expandClass(c, derived)));
        if (edits.length > 0) {
            this._files.set(file.fileName, { file, parts: ClassExpansion._apply(file, 0, file.text.length, edits) });
        }
    }

    private static _derivedClass(
        declaration: ts.ClassDeclaration,
        bases: ReadonlyMap<string, ts.ClassDeclaration>
    ): DerivedClass | undefined {
        const extendsClause = declaration.heritageClauses?.find(h => h.token === ts.SyntaxKind.ExtendsKeyword);
        const parent = extendsClause?.types[0];
        const base =
            parent && ts.isExpressionWithTypeArguments(parent) ? bases.get(parent.expression.getText()) : undefined;
        const name = declaration.name!.text;
        if (!extendsClause || !parent || !base) {
            return undefined;
        }
        // a class that is a base itself stays a generic class, derived from the other if that one stays
        if (bases.has(name) && !ClassExpansion._modifier(base, ts.SyntaxKind.AbstractKeyword)) {
            return undefined;
        }
        const typeParameters = declaration.typeParameters?.map(p => p.name.text).join(', ');
        return {
            declaration,
            type: typeParameters ? `${name}<${typeParameters}>` : name,
            base,
            extendsClause,
            typeArguments: new Map(
                base.typeParameters?.map((p, i) => [
                    p.name.text,
                    ClassExpansion._textOf(parent.typeArguments?.[i] ?? p.name)
                ])
            )
        };
    }

    private static _expandClass(derived: DerivedClass, all: DerivedClasses): Edit[] {
        const { declaration, extendsClause } = derived;
        const bases = ClassExpansion._basesOf(derived, all);
        const inherited = new Map<string, { member: ts.ClassElement; from: DerivedClass }>();
        for (const from of bases) {
            for (const member of from.base.members) {
                inherited.set(ClassExpansion._nameOf(member), { member, from });
            }
        }
        const edits: Edit[] = [];
        for (const member of declaration.members) {
            edits.push(...ClassExpansion._withoutBase(member, derived, all));
            inherited.delete(ClassExpansion._nameOf(member));
        }
        edits.push({
            start: extendsClause.pos,
            end: extendsClause.end,
            parts: bases.flatMap(from =>
                (from.base.heritageClauses ?? [])
                    .filter(h => h !== all.get(from.base)?.extendsClause)
                    .flatMap(h => ClassExpansion._copy(h, from, all))
            )
        });
        // in front of the own members, as the fields of a base class are initialized first
        edits.push({
            start: declaration.members.pos,
            end: declaration.members.pos,
            parts: [...inherited.values()]
                .filter(i => !ClassExpansion._modifier(i.member, ts.SyntaxKind.AbstractKeyword))
                .flatMap(i => [
                    ...ClassExpansion._copy(i.member, i.from, all),
                    ...ClassExpansion._variants(i.member, i.from, all)
                ])
        });
        return edits;
    }

    /** `derived` for its base class, behind the same for the classes this base class takes its members from. */
    private static _basesOf(derived: DerivedClass, all: DerivedClasses): DerivedClass[] {
        const parent = all.get(derived.base);
        if (!parent) {
            return [derived];
        }
        const typeArguments = new Map(
            [...parent.typeArguments].map(([name, type]) => [name, derived.typeArguments.get(type) ?? type])
        );
        return [...ClassExpansion._basesOf({ ...derived, base: parent.base, typeArguments }, all), derived];
    }

    /** `super()` or `override` in `member`, if the class of the member has no base class any more. */
    private static _withoutBase(member: ts.ClassElement, { base }: DerivedClass, all: DerivedClasses): Edit[] {
        if (!all.has(base) && base.heritageClauses?.some(h => h.token === ts.SyntaxKind.ExtendsKeyword)) {
            return [];
        }
        const first = ts.isConstructorDeclaration(member) ? member.body?.statements[0] : undefined;
        const superCall = first?.getText().startsWith('super(') ? first : undefined;
        const node = superCall ?? ClassExpansion._modifier(member, ts.SyntaxKind.OverrideKeyword);
        return node ? [{ start: node.pos, end: node.end, parts: [] }] : [];
    }

    /** The `@target` tags of the base class for its member `node`, at the end of the comment of the member. */
    private static _targets(node: ts.Node, base: ts.ClassDeclaration): Edit[] {
        const tags = findAllTags(base, JsDocTag.target).map(t => ` * @target ${getTagComment(t)}\n`);
        if (tags.length === 0 || !ts.isClassElement(node) || hasTag(node, JsDocTag.target)) {
            return [];
        }
        const text = node.getSourceFile().text;
        const start = node.getStart();
        const end = text.lastIndexOf('*/', start);
        const at = end > node.pos ? end : start;
        const lines = `\n${tags.join('')} `;
        return [{ start: at, end: at, parts: [{ text: at === end ? lines : `/**${lines}*/ `, start: at, end: at }] }];
    }

    /** The type `T` in the result `T | undefined` of a method, if it is a number in the derived class. */
    private static _numberOf(member: ts.ClassElement, derived: DerivedClass): ts.TypeNode | undefined {
        const result = optionalResultOf(member);
        const name = result?.getText() ?? '';
        return /^(number|u?int(8|16|32)?|float32)$/.test(derived.typeArguments.get(name) ?? name) ? result : undefined;
    }

    /** `getOrThrow` and `getOrDefault` of the method `get`: each `return undefined;` throws or returns the default. */
    private static _variants(member: ts.ClassElement, derived: DerivedClass, all: DerivedClasses): TextPart[] {
        const number = ClassExpansion._numberOf(member, derived);
        if (!number) {
            return [];
        }
        const method = member as ts.MethodDeclaration;
        const name = method.name.getText();
        const last = method.parameters[method.parameters.length - 1];
        const variant = (suffix: VariantSuffix, contract: string, parameter: string, missing: string): TextPart[] => {
            const edits: Edit[] = [];
            const replace = (start: number, end: number, text: string) =>
                edits.push({ start, end, parts: [{ text, start, end }] });
            const visit = (node: ts.Node): void => {
                if (ts.isReturnStatement(node) && node.expression?.getText() === 'undefined') {
                    replace(node.getStart(), node.end, missing);
                } else if (!ts.isFunctionLike(node)) {
                    node.forEachChild(visit);
                }
            };
            replace(
                method.pos,
                method.name.getStart(),
                `\n\n    /**\n     * {@link ${name}}, but ${contract} if there is no value.\n     * @target kotlin\n     * @internal\n     */\n    public `
            );
            replace(method.name.end, method.name.end, suffix);
            const end = last?.end ?? method.parameters.pos;
            replace(end, end, last && parameter ? `, ${parameter}` : parameter);
            replace(number.end, method.type!.end, '');
            method.body?.forEachChild(visit);
            return ClassExpansion._copy(method, derived, all, edits);
        };
        const type = derived.typeArguments.get(number.getText()) ?? number.getText();
        return [
            ...variant('OrThrow', 'a `RangeError`', '', "throw new RangeError('There is no value');"),
            ...variant('OrDefault', '`defaultValue`', `defaultValue: ${type}`, 'return defaultValue;')
        ];
    }

    /** The text of `node`, a part of the base class, as it reads in the derived class. */
    private static _copy(
        node: ts.Node,
        derived: DerivedClass,
        all: DerivedClasses,
        changes?: readonly Edit[]
    ): TextPart[] {
        const file = derived.base.getSourceFile();
        const types = new Map(derived.typeArguments);
        const edits: Edit[] = [...(changes ?? ClassExpansion._targets(node, derived.base))];
        const parent = all.get(derived.base);
        if (parent && ts.isClassElement(node)) {
            edits.push(...ClassExpansion._withoutBase(node, parent, all));
        }
        const replace = (start: number, end: number, text: string) =>
            edits.push({ start, end, parts: [{ text, start, end }] });
        // `static of<E, A extends Base<E>>(this: Constructor<A>, x: E): A` -> `static of(x: E): Derived`
        if (ts.isMethodDeclaration(node) && node.typeParameters && node.parameters[0]?.name.getText() === 'this') {
            const [self, next] = node.parameters;
            for (const p of node.typeParameters) {
                types.set(p.name.text, types.get(p.name.text) ?? derived.type);
            }
            replace(node.name.end, file.text.indexOf('(', node.typeParameters.end), '');
            replace(self.pos, next?.pos ?? self.end, '');
        }
        const visit = (n: ts.Node): void => {
            if (edits.some(e => n.pos >= e.start && n.end <= e.end)) {
                return;
            }
            const name = ts.isTypeReferenceNode(n)
                ? n.typeName
                : ts.isExpressionWithTypeArguments(n) || ts.isNewExpression(n) || ts.isPropertyAccessExpression(n)
                  ? n.expression
                  : undefined;
            const typeArguments = (n as ts.TypeReferenceNode).typeArguments;
            const type = name && ClassExpansion._replacement(n, name.getText(), typeArguments, types, derived, all);
            if (type) {
                const end = typeArguments ? file.text.indexOf('>', typeArguments.end) + 1 : name.end;
                replace(name.getStart(file), end, type);
            }
            n.forEachChild(visit);
        };
        node.forEachChild(visit);
        return ClassExpansion._apply(file, node.pos, node.end, edits);
    }

    /** What takes the place of `name` and its type arguments in `node`, if anything. */
    private static _replacement(
        node: ts.Node,
        name: string,
        typeArguments: ts.NodeArray<ts.TypeNode> | undefined,
        types: ReadonlyMap<string, string>,
        derived: DerivedClass,
        all: DerivedClasses
    ): string | undefined {
        const baseName = derived.base.name!.text;
        if (typeArguments) {
            // only `Base<T>` with the type parameters unchanged is the derived class, `Base<string>` is another one
            const parameters = [...derived.typeArguments.keys()].join();
            if (typeArguments.map(a => a.getText()).join() !== parameters) {
                return undefined;
            }
            const written = [...derived.typeArguments.values()].join();
            return name === baseName
                ? derived.type
                : [...all.values()].find(
                      d => d.base.name!.text === name && [...d.typeArguments.values()].join() === written
                  )?.type;
        }
        if (ts.isPropertyAccessExpression(node)) {
            return name === baseName ? derived.declaration.name!.text : undefined;
        }
        return ts.isNewExpression(node) ? (name === 'this' ? derived.type : undefined) : types.get(name);
    }

    private static _textOf(typeArgument: ts.Node): string {
        const text = typeArgument.getText();
        // `T[]` with `string | null` for `T` is `(string | null)[]`
        return ts.isUnionTypeNode(typeArgument) || ts.isFunctionTypeNode(typeArgument) ? `(${text})` : text;
    }

    private static _nameOf(member: ts.ClassElement): string {
        return ts.isConstructorDeclaration(member)
            ? 'constructor'
            : ((member as ts.NamedDeclaration).name?.getText() ?? '');
    }

    private static _modifier(node: ts.Node, kind: ts.SyntaxKind): ts.Node | undefined {
        return node.getModifiers()?.find(m => m.kind === kind);
    }

    /** The range `[start, end)` of `file` with `edits` applied. */
    private static _apply(file: ts.SourceFile, start: number, end: number, edits: readonly Edit[]): TextPart[] {
        const parts: TextPart[] = [];
        let position = start;
        for (const edit of [...edits, { start: end, end, parts: [] }].sort((a, b) => a.start - b.start)) {
            if (edit.start > position) {
                parts.push({ text: file.text.substring(position, edit.start), start: position, end: edit.start });
            }
            parts.push(...edit.parts);
            position = edit.end;
        }
        return parts;
    }
}
