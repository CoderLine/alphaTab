import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { API, DiagnosticCategory, type Program } from 'typescript/sync';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import csharpCreateEmit from '../src/csharp/CSharpEmitter';
import type { TranspilerDiagnostic } from '../src/Diagnostics';
import { ProjectLayout } from '../src/ProjectLayout';

const compilerOptions = {
    target: 'ES2022',
    module: 'preserve',
    moduleResolution: 'bundler',
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
    paths: { 'test/*': ['./test/*'] }
};

/**
 * Two projects with the same package-local `test/*` alias: `main` (the transpiled project) and `ext`,
 * whose `src/engine` and `test/engine` folders are additional source roots. `inferLoopCounters` is the
 * loop-counter inference switch of `main` and of the `src/engine` root.
 */
function createWorkspace(root: string, inferLoopCounters = true) {
    const write = (file: string, content: string) => {
        fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
        fs.writeFileSync(path.join(root, file), content);
    };
    for (const project of ['main', 'ext']) {
        write(`${project}/tsconfig.json`, JSON.stringify({ compilerOptions, include: ['src'] }));
    }
    const loop = 'public count(n: number): number { let s = 0; for (let i = 0; i < n; i++) { s += i; } return s; }';
    write('main/src/model/Score.ts', `/** @public */\nexport class Score { ${loop} }\n`);
    write('main/test/helpers/MainHelper.ts', '/** @internal */\nexport class MainHelper {}\n');
    write('ext/src/engine/Engine.ts', `/** @public */\nexport class Engine { ${loop} }\n`);
    write('ext/test/helpers/ExtHelper.ts', '/** @internal */\nexport class ExtHelper {}\n');
    write(
        'ext/test/engine/EngineProbe.ts',
        [
            "import { ExtHelper } from 'test/helpers/ExtHelper';",
            "import { Engine } from '../../src/engine/Engine';",
            '/** @internal */',
            'export class EngineProbe {',
            '    public helper: ExtHelper = new ExtHelper();',
            '    public engine: Engine = new Engine();',
            '}',
            ''
        ].join('\n')
    );

    const layout = new ProjectLayout(
        path.join(root, 'main'),
        [
            {
                dir: path.join(root, 'ext/src/engine'),
                projectPath: 'src/ext/engine',
                tsconfig: path.join(root, 'ext/tsconfig.json'),
                internal: true,
                inferLoopCounters
            },
            {
                dir: path.join(root, 'ext/test/engine'),
                projectPath: 'test/ext/engine',
                tsconfig: path.join(root, 'ext/tsconfig.json')
            },
            {
                dir: path.join(root, 'ext/test/helpers'),
                projectPath: 'test/ext/helpers',
                tsconfig: path.join(root, 'ext/tsconfig.json')
            }
        ],
        inferLoopCounters
    );
    return layout;
}

function createProgram(api: API, layout: ProjectLayout): Program {
    const parsed = api.parseConfigFile(path.join(layout.projectDir, 'tsconfig.json'));
    if (parsed.errors.length > 0) {
        throw new Error(parsed.errors.map(d => d.text).join('\n'));
    }
    return layout.createProgram(api, [...parsed.fileNames, ...layout.sourceRootFiles()], parsed.options);
}

/** The result of `use` on `program`, which is disposed afterwards. */
function withProgram<T>(program: Program, use: (program: Program) => T): T {
    try {
        return use(program);
    } finally {
        program.dispose();
    }
}

describe('ProjectLayout', () => {
    let api: API;
    beforeAll(() => {
        api = new API();
    });
    afterAll(() => {
        api?.close();
    });
    const roots: string[] = [];
    const tempWorkspace = () => {
        const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'alphatab-layout-')));
        roots.push(root);
        return root;
    };
    afterEach(() => {
        for (const root of roots.splice(0)) {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    it('takes only the src and test files of the project, whatever folders contain the checkout', () => {
        const projectDir = path.resolve('src', 'test', 'checkout', 'packages', 'main');
        const layout = new ProjectLayout(projectDir);

        expect(layout.isProjectSource(path.join(projectDir, 'src', 'model', 'Score.ts'))).toBe(true);
        expect(layout.isProjectSource(path.join(projectDir, 'test', 'model', 'Score.test.ts'))).toBe(true);
        expect(layout.isProjectSource(path.join(projectDir, 'scripts', 'src', 'Emitter.ts'))).toBe(false);
        expect(layout.isProjectSource(path.join(projectDir, 'vite.config.ts'))).toBe(false);
        expect(layout.isProjectSource(path.join(projectDir, '..', 'other', 'src', 'Other.ts'))).toBe(false);
    });

    it('maps source root files to their project path', () => {
        const root = tempWorkspace();
        const layout = createWorkspace(root);

        expect(layout.relativePath(path.join(root, 'main/src/model/Score.ts'))).toBe(
            path.join('src', 'model', 'Score.ts')
        );
        expect(layout.relativePath(path.join(root, 'ext/src/engine/Engine.ts'))).toBe(
            path.join('src', 'ext', 'engine', 'Engine.ts')
        );
        expect(layout.namespaceFolders(path.join(root, 'ext/test/engine/EngineProbe.ts'))).toEqual(['ext', 'engine']);
        expect(layout.namespaceFolders(path.join(root, 'main/src/model/Score.ts'))).toEqual(['model']);
        expect(layout.sourceRootOf(path.join(root, 'ext/src/Other.ts'))).toBeUndefined();
        expect(layout.sourceRootFiles().map(f => path.relative(root, f))).toEqual([
            path.join('ext', 'src', 'engine', 'Engine.ts'),
            path.join('ext', 'test', 'engine', 'EngineProbe.ts'),
            path.join('ext', 'test', 'helpers', 'ExtHelper.ts')
        ]);
    });

    it('resolves imports of source root files with the compiler options of their own project', () => {
        const root = tempWorkspace();
        withProgram(createProgram(api, createWorkspace(root)), program => {
            const diagnostics = [
                ...program.getSyntacticDiagnostics(),
                ...program.getProgramDiagnostics(),
                ...program.getGlobalDiagnostics(),
                ...program.getSemanticDiagnostics()
            ].map(d => d.text);
            expect(diagnostics).toEqual([]);
            expect(program.getSourceFile(path.join(root, 'ext/test/helpers/ExtHelper.ts'))).toBeDefined();
            expect(program.getSourceFile(path.join(root, 'main/test/helpers/MainHelper.ts'))).toBeUndefined();
        });
    });

    it('derives namespaces, output paths and root visibility from the project layout', () => {
        const root = tempWorkspace();
        const layout = createWorkspace(root);
        const srcOut = path.join(root, 'out/src');
        const testOut = path.join(root, 'out/test');

        const diagnostics: TranspilerDiagnostic[] = [];
        withProgram(createProgram(api, layout), program =>
            csharpCreateEmit(srcOut, testOut)(program, diagnostics, layout, api)
        );

        expect(diagnostics.filter(d => d.category === DiagnosticCategory.Error)).toEqual([]);
        const score = fs.readFileSync(path.join(srcOut, 'model/Score.cs'), 'utf8');
        expect(score).toContain('namespace AlphaTab.Model');
        expect(score).toContain('public class Score');
        const engine = fs.readFileSync(path.join(srcOut, 'ext/engine/Engine.cs'), 'utf8');
        expect(engine).toContain('namespace AlphaTab.Ext.Engine');
        expect(engine).toContain('internal class Engine');
        const probe = fs.readFileSync(path.join(testOut, 'ext/engine/EngineProbe.cs'), 'utf8');
        expect(probe).toContain('namespace AlphaTab.Ext.Engine');
        expect(probe).toContain('AlphaTab.Ext.Helpers.ExtHelper');
        expect(score).toContain('for (int i = 0;');
        expect(engine).toContain('for (int i = 0;');
    });

    it('infers loop counters only where the layout enables it', () => {
        const root = tempWorkspace();
        const layout = createWorkspace(root, false);
        expect(layout.infersLoopCounters(path.join(root, 'main/src/model/Score.ts'))).toBe(false);
        expect(layout.infersLoopCounters(path.join(root, 'ext/src/engine/Engine.ts'))).toBe(false);
        expect(layout.infersLoopCounters(path.join(root, 'ext/test/engine/EngineProbe.ts'))).toBe(true);

        const srcOut = path.join(root, 'out/src');
        const diagnostics: TranspilerDiagnostic[] = [];
        withProgram(createProgram(api, layout), program =>
            csharpCreateEmit(srcOut, path.join(root, 'out/test'))(program, diagnostics, layout, api)
        );

        expect(diagnostics.filter(d => d.category === DiagnosticCategory.Error)).toEqual([]);
        expect(fs.readFileSync(path.join(srcOut, 'model/Score.cs'), 'utf8')).toContain('for (double i = 0;');
        expect(fs.readFileSync(path.join(srcOut, 'ext/engine/Engine.cs'), 'utf8')).toContain('for (double i = 0;');
    });
});
