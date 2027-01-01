import { API } from 'typescript/sync';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiLines } from '../src/apiFile';

describe('apiLines', () => {
    let api: API;

    beforeAll(() => {
        api = new API();
    });

    afterAll(() => {
        api.close();
    });

    function lines(source: string) {
        return apiLines(api.createSourceFile('/index.d.ts', source).sourceFile);
    }

    it('lists one member per line without comments and private members', () => {
        expect(
            lines(`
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
`)
        ).toEqual([
            'export declare class Beat<T> extends Base {',
            '    readonly notes: Note[];',
            '    protected options: { name: string; size?: number; };',
            '    get index(): number;',
            '    private constructor();',
            '    finish(settings: Settings, force?: boolean): void;',
            '    finish(): void;',
            '}'
        ]);
    });

    it('sorts the declarations by name and keeps the order of members and overloads', () => {
        expect(
            lines(`
export declare function b(value: string): void;
export declare function b(value: number): void;
declare enum C {
    Z = 0,
    /** First letter. */
    A = 1
}
export declare const a: string;
export type D = {
    y: number;
    x: number;
};
import type { X } from 'x';
`)
        ).toEqual([
            "import type { X } from 'x';",
            'declare enum C {',
            '    Z = 0,',
            '    A = 1,',
            '}',
            'export type D = {',
            '    y: number;',
            '    x: number;',
            '};',
            'export declare const a: string;',
            'export declare function b(value: string): void;',
            'export declare function b(value: number): void;'
        ]);
    });

    it('shows namespaces and export names, and no empty export', () => {
        expect(
            lines(`
export declare namespace model {
    export {
        Score,
        Beat_2 as Beat
    }
}
export { Score as default };
export * from './other';
export {};
`)
        ).toEqual([
            "export * from './other';",
            'export {',
            '    Score as default,',
            '};',
            'export declare namespace model {',
            '    export {',
            '        Beat_2 as Beat,',
            '        Score,',
            '    }',
            '}'
        ]);
    });

    it('keeps the text of strings and template types', () => {
        expect(
            lines("export type A = 'a  // b' | `x  ${string /* c */}  /* y */ ${number}  z`;\nexport type B = {};\n")
        ).toEqual(["export type A = 'a  // b' | `x  ${string }  /* y */ ${number}  z`;", 'export type B = {', '};']);
    });
});
