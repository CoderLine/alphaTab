import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { API } from 'typescript/sync';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiLines } from '../src/apiFile';

describe('apiLines', () => {
    let api: API;
    let root: string;

    beforeAll(() => {
        api = new API();
        root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'alphatab-api-')));
    });

    afterAll(() => {
        api.close();
        fs.rmSync(root, { recursive: true, force: true });
    });

    /** The API of a package with the given declaration files, each imported by its name. */
    function list(files: Record<string, string>) {
        const packageRoot = fs.mkdtempSync(path.join(root, 'package-'));
        const entries = Object.entries(files).map(([name, text]) => {
            const file = path.join(packageRoot, `${name}.d.ts`);
            fs.writeFileSync(file, text);
            return { file, importNames: [name] };
        });
        return apiLines(api, packageRoot, entries);
    }

    it('lists one member per line without comments and private members', () => {
        expect(
            list({
                lib: `
/** A beat. */
export declare class Beat<T> extends Base /* the base */ {
    /** The notes. */
    readonly notes: Note[]; // trailing
    private _index;
    private static _create;
    protected options: {
        /** Nested. */
        name: string;
        size?: number;
    };
    get index(): number;
    private constructor();
    finish(settings: Settings, /* inline */ force?: boolean): void;
    finish(): void;
}
`
            })
        ).toEqual([
            "// import from 'lib'",
            'class Beat<T> extends Base {',
            '    readonly notes: Note[];',
            '    protected options: { name: string; size?: number; };',
            '    get index(): number;',
            '    private constructor();',
            '    finish(settings: Settings, force?: boolean): void;',
            '    finish(): void;',
            '}'
        ]);
    });

    it('sorts the exports by name and keeps the order of members and overloads', () => {
        expect(
            list({
                lib: `
import type { X } from 'x';
export declare function b(value: string): void;
export declare function b(value: X): void;
export declare enum C {
    Z = 0,
    /** First letter. */
    A = 1
}
export declare const a: string;
export type D = {
    y: number;
    x: number;
};
`
            })
        ).toEqual([
            "// import from 'lib'",
            'enum C {',
            '    Z = 0,',
            '    A = 1,',
            '}',
            'type D = {',
            '    y: number;',
            '    x: number;',
            '};',
            'const a: string;',
            'function b(value: string): void;',
            'function b(value: X): void;'
        ]);
    });

    it('lists the exports in their namespace and under their public names', () => {
        expect(
            list({
                lib: `
declare interface Beat_2 {
    next: Beat_2 | null;
}
declare interface Score {
    beats: Beat_2[];
}
declare interface Hidden {
}
export declare namespace model {
    export {
        Score,
        Beat_2 as Beat
    }
}
export declare const version: string;
export {};
`
            })
        ).toEqual([
            "// import from 'lib'",
            'const version: string;',
            'namespace model {',
            '    interface Beat {',
            '        next: Beat | null;',
            '    }',
            '    interface Score {',
            '        beats: Beat[];',
            '    }',
            '}'
        ]);
    });

    it('refers to exports that are listed elsewhere or come from another package', () => {
        expect(
            list({
                lib: `
export * from './part';
export { plugin } from 'other-package';
declare const c: string;
export declare namespace first { export { c } }
export declare namespace second { export { c } }
`,
                part: 'export declare const b: string;'
            })
        ).toEqual([
            "// import from 'lib'",
            'const b: string;',
            "plugin = import('other-package').plugin;",
            'namespace first {',
            '    const c: string;',
            '}',
            'namespace second {',
            '    c = first.c;',
            '}',
            "// import from 'part'",
            "b = import('lib').b;"
        ]);
    });

    it('keeps the text of strings and template types', () => {
        expect(
            list({
                lib: "export type A = 'a  // b' | `x  ${string /* c */}  /* y */ ${number}  z`;\nexport type B = {};\n"
            })
        ).toEqual([
            "// import from 'lib'",
            "type A = 'a  // b' | `x  ${string }  /* y */ ${number}  z`;",
            'type B = {',
            '};'
        ]);
    });
});
