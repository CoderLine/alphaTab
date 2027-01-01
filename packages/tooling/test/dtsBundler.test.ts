import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { bundleDts } from '../src/dtsBundler';

describe('bundleDts', () => {
    let projectDir = '';

    afterEach(() => {
        fs.rmSync(projectDir, { recursive: true, force: true });
    });

    function bundle(files: Record<string, string>, externalTypes: (string | RegExp)[] = []) {
        projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alphatab-bundle-'));
        const tsconfigPath = path.join(projectDir, 'tsconfig.json');
        fs.writeFileSync(
            tsconfigPath,
            JSON.stringify({
                compilerOptions: {
                    strict: true,
                    module: 'preserve',
                    moduleResolution: 'bundler',
                    target: 'es2022',
                    lib: ['es2022', 'dom'],
                    types: [],
                    skipLibCheck: true,
                    paths: { '@src/*': ['./src/*'] }
                },
                include: ['types', 'src']
            })
        );
        for (const [name, content] of Object.entries(files)) {
            const file = path.join(projectDir, name);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, content);
        }
        const outFile = path.join(projectDir, 'out', 'index.d.ts');
        bundleDts([{ entry: path.join(projectDir, 'types', 'index.d.ts'), outFile }], {
            tsconfigPath,
            externalTypes
        });
        return fs.readFileSync(outFile, 'utf8');
    }

    it('turns namespace re-exports into namespaces of top-level declarations', () => {
        const output = bundle({
            'types/index.d.ts': "export * as model from './model';\nexport { Score } from './score';\n",
            'types/model.d.ts': "export { Score } from './score';\nexport { Track } from './track';\n",
            'types/score.d.ts':
                "import type { Track } from './track';\n/**\n * A score.\n */\nexport declare class Score {\n    tracks: Track[];\n}\n",
            'types/track.d.ts': '/** A track. */\nexport interface Track {\n    name: string;\n}\n'
        });
        expect(output).toBe(
            [
                'export declare namespace model {',
                '    export {',
                '        Score,',
                '        Track',
                '    }',
                '}',
                '',
                '/**',
                ' * A score.',
                ' */',
                'export declare class Score {',
                '    tracks: Track[];',
                '}',
                '',
                '/** A track. */',
                'declare interface Track {',
                '    name: string;',
                '}',
                '',
                'export { }',
                ''
            ].join('\n')
        );
    });

    it('exports only the namespaces that the entry exports', () => {
        const output = bundle({
            'types/index.d.ts': "export * as importer from './importer';\n",
            'types/importer.d.ts': "export * as tex from './tex';\n",
            'types/tex.d.ts': 'export interface Parser {\n    name: string;\n}\n'
        });
        expect(output).toBe(
            [
                'export declare namespace importer {',
                '    export {',
                '        tex',
                '    }',
                '}',
                '',
                'declare interface Parser {',
                '    name: string;',
                '}',
                '',
                'declare namespace tex {',
                '    export {',
                '        Parser',
                '    }',
                '}',
                '',
                'export { }',
                ''
            ].join('\n')
        );
    });

    it('renames declarations that collide with another declaration or a global', () => {
        const output = bundle({
            'types/index.d.ts':
                "export { Item } from './a';\nexport { PropertyDefinition } from './property';\nexport { make } from './b';\n",
            'types/a.d.ts': 'export interface Item {\n    a: number;\n}\n',
            'types/b.d.ts':
                "import type { PropertyDefinition } from './property';\ninterface Item {\n    b: PropertyDefinition;\n}\nexport declare function make(): Item;\n",
            'types/property.d.ts': 'export interface PropertyDefinition {\n    name: string;\n}\n'
        });
        expect(output).toBe(
            [
                'export declare interface Item {',
                '    a: number;',
                '}',
                '',
                'declare interface Item_2 {',
                '    b: PropertyDefinition_2;',
                '}',
                '',
                'export declare function make(): Item_2;',
                '',
                'declare interface PropertyDefinition_2 {',
                '    name: string;',
                '}',
                'export { PropertyDefinition_2 as PropertyDefinition }',
                '',
                'export { }',
                ''
            ].join('\n')
        );
    });

    it('keeps all declarations of merged and overloaded symbols', () => {
        const output = bundle({
            'types/index.d.ts':
                '/** first */\nexport declare function f(a: string): void;\n/** second */\nexport declare function f(a: number): void;\nexport interface M {\n    a: number;\n}\nexport interface M {\n    b: string;\n}\n'
        });
        expect(output).toBe(
            [
                '/** first */',
                'export declare function f(a: string): void;',
                '',
                '/** second */',
                'export declare function f(a: number): void;',
                '',
                'export declare interface M {',
                '    a: number;',
                '}',
                '',
                'export declare interface M {',
                '    b: string;',
                '}',
                '',
                'export { }',
                ''
            ].join('\n')
        );
    });

    it('includes the declarations of typeof references', () => {
        const output = bundle({
            'types/index.d.ts':
                '/** The implementation. */\ndeclare const impl: {\n    run(): void;\n};\nexport declare const api: typeof impl, other: number;\nexport {};\n'
        });
        expect(output).toBe(
            [
                'export declare const api: typeof impl;',
                '',
                '/** The implementation. */',
                'declare const impl: {',
                '    run(): void;',
                '};',
                '',
                'export declare const other: number;',
                '',
                'export { }',
                ''
            ].join('\n')
        );
    });

    it('keeps modules outside of the bundle as imports', () => {
        const output = bundle(
            {
                'types/index.d.ts':
                    "import type { Plugin } from 'some-package';\nimport * as lib from '@src/lib';\nexport declare function plugin(lib: lib.Options): Plugin;\nexport type Elem = import('other-package').Node.Element;\n",
                'src/lib.ts': 'export interface Options {}\n'
            },
            ['@src/lib']
        );
        expect(output).toBe(
            [
                "import * as lib from '@src/lib';",
                "import { Node as Node_2 } from 'other-package';",
                "import type { Plugin as Plugin_2 } from 'some-package';",
                '',
                'export declare type Elem = Node_2.Element;',
                '',
                'export declare function plugin(lib: lib.Options): Plugin_2;',
                '',
                'export { }',
                ''
            ].join('\n')
        );
    });

    it('rejects declarations that would inline a TypeScript source', () => {
        expect(() =>
            bundle({
                'types/index.d.ts':
                    "import type { Options } from '@src/lib';\nexport declare function f(o: Options): void;\n",
                'src/lib.ts': 'export interface Options {}\n'
            })
        ).toThrow(/import TypeScript sources, list published packages in externalTypes:\n'@src\/lib' in /);
    });

    it('rejects externalTypes that no declaration imports', () => {
        expect(() =>
            bundle({ 'types/index.d.ts': 'export declare function f(): void;\n' }, ['@src/unused', /^@src\/other\//])
        ).toThrow('externalTypes @src/unused, /^@src\\/other\\// never matched an import of the declarations');
    });

    it('rejects references to declarations stripped from the module they are imported from', () => {
        expect(() =>
            bundle({
                'types/index.d.ts': "import type { Hidden } from './hidden';\nexport declare function f(): Hidden;\n",
                'types/hidden.d.ts': 'export {};\n'
            })
        ).toThrow("'Hidden' does not resolve to a declaration");
    });
});
