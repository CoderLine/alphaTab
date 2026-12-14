import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { API } from 'typescript/sync';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApiDtsFiles, numericFamilyTypeReferences, unresolvedRelativeImports } from '../src/typescript';

let api: API;
beforeAll(() => {
    api = new API();
});
afterAll(() => {
    api.close();
});

function parse(file: string, content: string) {
    return api.createSourceFile(file, content).sourceFile;
}

describe('createApiDtsFiles', () => {
    let projectDir = '';

    afterEach(() => {
        fs.rmSync(projectDir, { recursive: true, force: true });
    });

    async function run(entry: string, extraFiles: Record<string, string> = {}, sources: Record<string, string> = {}) {
        projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alphatab-dts-'));
        const typesDir = path.join(projectDir, 'types');
        fs.mkdirSync(typesDir);
        fs.mkdirSync(path.join(projectDir, 'src'));
        for (const [name, content] of Object.entries(sources)) {
            fs.writeFileSync(path.join(projectDir, 'src', name), content);
        }
        fs.writeFileSync(path.join(projectDir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true } }));
        const files: Record<string, string> = {
            'internal.d.ts':
                '/**\n * @internal\n */\nexport interface Hidden {\n}\n/**\n * @public\n */\nexport interface Shown {\n}\n',
            'entry.d.ts': entry,
            ...extraFiles
        };
        for (const [name, content] of Object.entries(files)) {
            fs.writeFileSync(path.join(typesDir, name), content);
        }

        const errors: string[] = [];
        const logger = { error: (m: string) => errors.push(m), info() {}, log() {}, warn() {} };
        await createApiDtsFiles(
            typesDir,
            Object.keys(files).map(name => path.join(typesDir, name)),
            projectDir,
            path.join(projectDir, 'out'),
            logger
        );
        return errors;
    }

    function written(name: string) {
        return fs.existsSync(path.join(projectDir, 'out', name));
    }

    it('rejects public declarations that reference a removed internal type', async () => {
        const errors = await run(
            "import type { Hidden } from './internal';\n/**\n * @public\n */\nexport declare function f(): Hidden[];\n"
        );
        expect(errors).toHaveLength(1);
        expect(errors[0]).toContain("'Hidden' is still referenced");
    });

    it('accepts public declarations that only reference public types', async () => {
        const errors = await run(
            "import type { Hidden, Shown } from './internal';\n/**\n * @public\n */\nexport declare function f(): Shown;\n/**\n * @internal\n */\nexport declare function g(): Hidden;\n"
        );
        expect(errors).toEqual([]);
        const out = fs.readFileSync(path.join(projectDir, 'out', 'entry.d.ts'), 'utf8');
        expect(out).toContain("import type { Shown } from './internal';");
        expect(out).not.toContain('Hidden');
    });

    it('drops files whose exports are all internal but keeps modules without exports', async () => {
        const errors = await run('/**\n * @public\n */\nexport declare function f(): void;\n', {
            'allInternal.d.ts':
                "import type { Plugin } from 'external';\ntype Local = Plugin;\n/**\n * @internal\n */\nexport type Hooks = Local;\nexport {};\n",
            'sideEffect.d.ts': 'export {};\n'
        });
        expect(errors).toEqual([]);
        expect(written('entry.d.ts')).toBe(true);
        expect(written('allInternal.d.ts')).toBe(false);
        expect(written('sideEffect.d.ts')).toBe(true);
    });

    it('drops files whose source exports only declarations stripped as internal', async () => {
        const errors = await run(
            '/**\n * @public\n */\nexport declare function f(): void;\n',
            { 'stripped.d.ts': 'export {};\n', 'sideEffect.d.ts': 'export {};\n' },
            {
                'stripped.ts': '/**\n * @internal\n */\nexport function g() {}\n',
                'sideEffect.ts': 'console.log(1);\nexport {};\n'
            }
        );
        expect(errors).toEqual([]);
        expect(written('stripped.d.ts')).toBe(false);
        expect(written('sideEffect.d.ts')).toBe(true);
    });

    it('removes private members', async () => {
        const errors = await run(
            '/**\n * @public\n */\nexport declare class C {\n    a: number;\n    private _b;\n    /** doc */\n    private _c;\n    d(): void;\n}\n'
        );
        expect(errors).toEqual([]);
        expect(fs.readFileSync(path.join(projectDir, 'out', 'entry.d.ts'), 'utf8')).toBe(
            '/**\n * @public\n */\nexport declare class C {\n    a: number;\n    d(): void;\n}\n'
        );
    });

    it('rejects public declarations that reference a declaration stripped at emit', async () => {
        const errors = await run(
            "import type { Stripped } from './stripped';\n/**\n * @public\n */\nexport declare function f(): Stripped;\n",
            { 'stripped.d.ts': 'export {};\n' }
        );
        expect(errors).toHaveLength(1);
        expect(errors[0]).toContain("'Stripped' is still referenced");
    });

    it('rejects relative imports of files that are not shipped', async () => {
        const errors = await run(
            "import type { Shown } from './internal';\nimport type { Other } from '../../other/src/types';\n/**\n * @public\n */\nexport declare function f(a: Other): Shown;\n"
        );
        expect(errors).toHaveLength(1);
        expect(errors[0]).toContain("'../../other/src/types' does not resolve to a declaration file of the package");
    });
});

describe('unresolvedRelativeImports', () => {
    let rootDir = '';

    afterEach(() => {
        fs.rmSync(rootDir, { recursive: true, force: true });
    });

    it('accepts package imports and relative imports of declaration files inside the root', () => {
        rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alphatab-dts-'));
        fs.mkdirSync(path.join(rootDir, 'sub'));
        fs.writeFileSync(path.join(rootDir, 'a.d.ts'), '');
        fs.writeFileSync(path.join(rootDir, 'sub', 'index.d.ts'), '');
        const content =
            "import type { A } from './a';\nexport * from './sub';\nexport type B = import('./a.js').B;\nimport type { C } from 'pkg/sub';\n";
        const file = path.join(rootDir, 'entry.d.ts');
        expect(unresolvedRelativeImports(file, parse(file, content), rootDir)).toEqual([]);
    });

    it('rejects relative imports that leave the root or point at nothing', () => {
        rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alphatab-dts-'));
        fs.writeFileSync(path.join(rootDir, 'source.ts'), '');
        const content =
            "import type { A } from '../outside';\nexport type B = import('./missing').B;\nimport type { C } from './source';\n";
        const file = path.join(rootDir, 'entry.d.ts');
        expect(unresolvedRelativeImports(file, parse(file, content), rootDir)).toEqual([
            '../outside',
            './missing',
            './source'
        ]);
    });
});

describe('numericFamilyTypeReferences', () => {
    it('reports type references to the numeric family aliases', () => {
        const content =
            'export declare class A {\n    count: int32;\n    items: Array<uint8>;\n    cb: (x: float32) => int | null;\n}\n';
        expect(numericFamilyTypeReferences(parse('/a.d.ts', content))).toEqual([
            'int32 (2:12)',
            'uint8 (3:18)',
            'float32 (4:13)',
            'int (4:25)'
        ]);
    });

    it('ignores comments, identifiers, qualified names and names the file declares', () => {
        const content =
            '/** an int32 value */\nexport declare class B<int16> {\n    int32: number;\n    a: int16;\n    b: ns.int8;\n}\ntype uint32 = string;\nexport declare const c: uint32;\n';
        expect(numericFamilyTypeReferences(parse('/b.d.ts', content))).toEqual([]);
    });
});
