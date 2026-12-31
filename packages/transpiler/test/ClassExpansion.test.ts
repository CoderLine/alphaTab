import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { API } from 'typescript/sync';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ClassExpansion } from '../src/ClassExpansion';
import type { TranspilerDiagnostic } from '../src/Diagnostics';
import { ProjectLayout } from '../src/ProjectLayout';

/** The errors the compiler reports for the expanded classes must point into the file as it was written. */
describe('ClassExpansion', () => {
    let api: API;
    let root: string;
    beforeAll(() => {
        api = new API();
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'alphatab-expansion-'));
    });
    afterAll(() => {
        api.close();
        fs.rmSync(root, { recursive: true, force: true });
    });

    /** `file:line: [first line of the covered text] message` of each error. */
    function errorsOf(files: Record<string, string>): string[] {
        const fileNames = Object.keys(files).map(f => path.join(root, f));
        for (const [name, content] of Object.entries(files)) {
            fs.writeFileSync(path.join(root, name), content);
        }
        const options = { strict: true, noEmit: true, noUnusedLocals: true, noImplicitOverride: true, types: [] };
        const expansion = ClassExpansion.expand(api, fileNames);
        const program = new ProjectLayout(root).createProgram(api, fileNames, options, expansion.fileSystem);
        const quote = (d: TranspilerDiagnostic) =>
            fs.readFileSync(d.fileName!, 'utf8').substring(d.pos, d.end).split('\n')[0];
        return expansion
            .toOriginal(program.getSemanticDiagnostics())
            .map(d => `${path.basename(d.fileName!)}:${d.startPosition!.line + 1}: [${quote(d)}] ${d.text}`)
            .sort();
    }

    const base = [
        'type Create<A> = new () => A;',
        '',
        '/** @expand */',
        'export abstract class Base<T> {',
        '    public item: T | null = null;',
        '    public static of<T, A extends Base<T>>(this: Create<A>, item: T): A {',
        '        const base = new this();',
        '        base.item = item;',
        '        return base;',
        '    }',
        '    public text(): string {',
        '        return this.item!;',
        '    }',
        '}',
        '',
        '/** Declared before its members: the copies move this class down. */',
        'export class Texts extends Base<string> {}',
        'export class Numbers extends Base<number> {',
        '    public own(): string {',
        '        return this.item;',
        '    }',
        '}'
    ].join('\n');

    it('reports errors at the original positions', () => {
        expect(errorsOf({ 'classes.ts': base })).toEqual([
            "classes.ts:12: [return] Type 'number' is not assignable to type 'string'.",
            "classes.ts:20: [return] Type 'number | null' is not assignable to type 'string'."
        ]);
    });

    it('takes in the abstract base of a base', () => {
        const classes = [
            '/** @target web',
            ' * @expand */',
            'export abstract class Storage<T extends string> {',
            '    private _item: T | null = null;',
            '    /** The item. */',
            '    public get(): T | null {',
            '        return this._item;',
            '    }',
            '    public copy(other: Storage<T>): void {',
            '        this._item = other._item;',
            '    }',
            '}',
            '/** @expand */',
            'export class List<T extends string> extends Storage<T> {',
            '    public constructor() {',
            '        super();',
            '    }',
            '    public override toString(): string {',
            "        return this.get() ?? '';",
            '    }',
            '    public same(): List<T> {',
            '        return this;',
            '    }',
            '}',
            'export class Texts extends List<string> {}',
            'export const text: number = new Texts().same().get();'
        ].join('\n');
        expect(errorsOf({ 'classes.ts': classes })).toEqual([
            "classes.ts:26: [text] Type 'string | null' is not assignable to type 'number'."
        ]);
    });

    it('derives methods without undefined for numbers', () => {
        const classes = [
            '/** @expand */',
            'export abstract class Base<T> {',
            '    private _items: T[] = [];',
            '    public first(): T | undefined {',
            '        if (this._items.length === 0) {',
            '            return undefined;',
            '        }',
            '        return this._items[0];',
            '    }',
            '    public last(): T | undefined {',
            '        return this._items.length === 0 ? undefined : this._items[0];',
            '    }',
            '    public find(test: (item: T) => boolean): T | undefined {',
            '        return this._items.find(i => test(i));',
            '    }',
            '    public clash(): T | undefined {',
            '        return undefined;',
            '    }',
            '    public clashOrThrow(): void {}',
            '}',
            'export class Texts extends Base<string> {}',
            'export class Numbers extends Base<number> {}'
        ].join('\n');
        const use = [
            "import { Numbers, Texts } from './classes';",
            'const numbers = new Numbers();',
            'export const right: number = numbers.firstOrThrow() + numbers.firstOrDefault(1);',
            'export const wrong = new Texts().firstOrThrow();'
        ].join('\n');
        const errors = errorsOf({ 'classes.ts': classes, 'use.ts': use });
        expect([...new Set(errors)]).toEqual([
            "classes.ts:11: [undefined] Type 'undefined' is not assignable to type 'number'.",
            "classes.ts:14: [return] Type 'number | undefined' is not assignable to type 'number'.",
            'classes.ts:16: [clash] Duplicate function implementation.',
            'classes.ts:19: [clashOrThrow] Duplicate function implementation.',
            "use.ts:4: [firstOrThrow] Property 'firstOrThrow' does not exist on type 'Texts'."
        ]);
    });

    it('leaves other files alone', () => {
        const other = "import { Texts } from './classes';\nexport const text: number = Texts.of('a').text();\n";
        const errors = errorsOf({ 'classes.ts': base, 'other.ts': other });
        expect(errors.filter(e => e.startsWith('other.ts'))).toEqual([
            "other.ts:2: [text] Type 'string' is not assignable to type 'number'."
        ]);
    });
});
