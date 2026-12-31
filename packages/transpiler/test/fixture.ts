import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import {
    type API,
    ModuleDetectionKind,
    ModuleKind,
    ModuleResolutionKind,
    type Program,
    type RawCompilerOptions,
    ScriptTarget,
    type Snapshot
} from 'typescript/sync';

import { ClassExpansion } from '../src/ClassExpansion';
import csharpCreateEmit from '../src/csharp/CSharpEmitter';
import type { TranspilerDiagnostic } from '../src/Diagnostics';
import kotlinCreateEmit from '../src/kotlin/KotlinEmitter';
import { ProjectLayout } from '../src/ProjectLayout';
import { muteWarnings } from '../src/Warnings';

const __dirname = url.fileURLToPath(new URL('.', import.meta.url));

export type Target = 'csharp' | 'kotlin';

const FIXTURES_DIR = path.resolve(__dirname, 'fixtures');

/** The global numeric type aliases and `NativeArray`, part of every fixture program as they are of every transpiled program. */
const TYPES_FILES = ['numeric.d.ts', 'native.d.ts'].map(f => path.resolve(__dirname, '..', 'types', f));

/** Discover fixture directories: each subdir of test/fixtures with an input.ts. */
export function discoverFixtures(): { name: string; dir: string }[] {
    if (!fs.existsSync(FIXTURES_DIR)) {
        return [];
    }
    const out: { name: string; dir: string }[] = [];
    function rec(dir: string, relName: string) {
        for (const entry of fs.readdirSync(dir)) {
            const abs = path.join(dir, entry);
            const stat = fs.statSync(abs);
            if (!stat.isDirectory()) {
                continue;
            }
            const rel = relName ? `${relName}/${entry}` : entry;
            if (fs.existsSync(path.join(abs, 'input.ts'))) {
                out.push({ name: rel, dir: abs });
            } else {
                rec(abs, rel);
            }
        }
    }
    rec(FIXTURES_DIR, '');
    return out.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Compiler options matching tsconfig.base.json. Inlined here so fixtures
 * don't need a tsconfig.json and don't reach back into the main alphaTab
 * source tree for path aliases.
 */
function fixtureCompilerOptions(): RawCompilerOptions {
    return {
        moduleResolution: ModuleResolutionKind.Bundler,
        target: ScriptTarget.ES2022,
        module: ModuleKind.Preserve,
        lib: [
            'lib.es2015.d.ts',
            'lib.es2016.d.ts',
            'lib.es2017.d.ts',
            'lib.es2021.d.ts',
            'lib.es2022.regexp.d.ts',
            'lib.es2022.error.d.ts',
            'lib.es2024.promise.d.ts',
            'lib.esnext.disposable.d.ts',
            'lib.webworker.d.ts',
            'lib.dom.d.ts',
            'lib.dom.iterable.d.ts',
            'lib.es2017.arraybuffer.d.ts',
            'lib.es2024.arraybuffer.d.ts'
        ],
        isolatedModules: true,
        moduleDetection: ModuleDetectionKind.Force,
        noEmit: true,
        strict: true,
        allowSyntheticDefaultImports: true,
        strictNullChecks: true,
        strictPropertyInitialization: true,
        emitDecoratorMetadata: false,
        noImplicitAny: true,
        noImplicitThis: true,
        noImplicitReturns: true,
        noUnusedLocals: false, // fixtures may have unused locals for clarity
        noImplicitOverride: true,
        skipLibCheck: true,
        resolveJsonModule: true
    };
}

export interface FixtureRunResult {
    /** Absolute path of the temp directory that holds the emitted output. */
    tempRoot: string;
    /** TS semantic + syntactic diagnostics from the fixture program. */
    tsDiagnostics: TranspilerDiagnostic[];
    /** Diagnostics produced by the emitter (errors / warnings on the fixture). */
    emitDiagnostics: TranspilerDiagnostic[];
    /** Map of POSIX-relative path -> file contents for everything emitted. */
    files: Map<string, string>;
}

/**
 * The programs of a set of fixtures, one per fixture directory, rooted at every `.ts` file of the
 * directory. They are created in one snapshot, which lets them share the parsed lib files.
 */
export class FixturePrograms {
    private readonly _snapshot: Snapshot;
    private readonly _programs = new Map<string, Program>();
    /** The classes tagged `@expand` of all fixtures. */
    public readonly expansion: ClassExpansion;

    public constructor(api: API, dirs: readonly string[]) {
        const createPrograms = dirs.map(dir => {
            if (!fs.existsSync(path.join(dir, 'input.ts'))) {
                throw new Error(`Fixture missing input.ts: ${dir}`);
            }
            const compilerOptions = fixtureCompilerOptions();
            // The transformer reads `compilerOptions.configFilePath` to compute the
            // emitted file's relative path. Point it at a virtual tsconfig inside the
            // fixture dir so `path.relative(dir, input.ts)` resolves to `input.ts`.
            compilerOptions.configFilePath = path.join(dir, 'tsconfig.json');
            return { rootFiles: [...collectFixtureSources(dir), ...TYPES_FILES], compilerOptions };
        });
        this.expansion = ClassExpansion.expand(api, [...new Set(createPrograms.flatMap(p => p.rootFiles))]);
        this._snapshot = api.createSnapshot({ createPrograms, fileSystem: this.expansion.fileSystem });
        const programs = this._snapshot.operation.createdPrograms ?? [];
        for (let i = 0; i < programs.length; i++) {
            this._programs.set(dirs[i], programs[i]);
        }
    }

    /** The program of the fixture in `dir`. */
    public get(dir: string): Program {
        const program = this._programs.get(dir);
        if (!program) {
            throw new Error(`No program for fixture ${dir}`);
        }
        return program;
    }

    public dispose(): void {
        this._snapshot.dispose();
    }
}

/**
 * Runs the chosen emitter on the program of the fixture in `dir` into a temp directory, and returns the resulting
 * file map alongside any diagnostics. Caller is responsible for cleaning up `tempRoot`.
 */
export function runFixture(api: API, programs: FixturePrograms, dir: string, target: Target): FixtureRunResult {
    const program = programs.get(dir);
    const tsDiagnostics: TranspilerDiagnostic[] = [
        ...program.getSyntacticDiagnostics(),
        ...program.getProgramDiagnostics(),
        ...program.getGlobalDiagnostics(),
        ...program.getSemanticDiagnostics()
    ];

    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), `alphatab-fixture-${target}-`));
    const srcOut = path.join(tempRoot, 'main');
    const testOut = path.join(tempRoot, 'test');
    const { expansion } = programs;
    const emitDiagnostics: TranspilerDiagnostic[] = [];

    const factory = target === 'csharp' ? csharpCreateEmit : kotlinCreateEmit;
    factory(srcOut, testOut)(program, emitDiagnostics, fixtureLayout(dir), api);

    const files = readAllFiles(tempRoot);
    return {
        tempRoot,
        tsDiagnostics: expansion.toOriginal(tsDiagnostics),
        emitDiagnostics: muteWarnings(api, collectFixtureSources(dir), expansion.toOriginal(emitDiagnostics)),
        files
    };
}

/** A fixture with `core/Positions.ts` stands for the shared runtime. */
function fixtureLayout(dir: string): ProjectLayout {
    const isRuntime = fs.existsSync(path.join(dir, 'core', 'Positions.ts'));
    const tsconfig = path.join(dir, 'tsconfig.json');
    return new ProjectLayout(dir, isRuntime ? [{ dir, projectPath: '', tsconfig, isRuntime }] : []);
}

function collectFixtureSources(dir: string): string[] {
    const sources: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const abs = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            sources.push(...collectFixtureSources(abs));
        } else if (entry.name.endsWith('.ts')) {
            sources.push(abs);
        }
    }
    return sources.sort();
}

function readAllFiles(root: string): Map<string, string> {
    const out = new Map<string, string>();
    if (!fs.existsSync(root)) {
        return out;
    }
    function rec(dir: string, rel: string) {
        for (const name of fs.readdirSync(dir)) {
            const abs = path.join(dir, name);
            const r = rel ? `${rel}/${name}` : name;
            const stat = fs.statSync(abs);
            if (stat.isDirectory()) {
                rec(abs, r);
            } else {
                out.set(r, fs.readFileSync(abs, 'utf8'));
            }
        }
    }
    rec(root, '');
    return out;
}

/** Where the golden file for a target lives. */
export function goldenPath(dir: string, target: Target): string {
    return path.join(dir, target === 'csharp' ? 'expected.cs' : 'expected.kt');
}

/** Where the negative-fixture error listing lives. */
export function errorsPath(dir: string): string {
    return path.join(dir, 'errors.txt');
}

/**
 * Produce a normalized, deterministic listing of emitter diagnostics suitable
 * for use as a golden file in negative fixtures. One line per diagnostic,
 * sorted lexicographically:
 *
 *   <basename>:<line>:<col>: <message>
 *
 * Diagnostics without a file/position degrade gracefully to just the message.
 */
export function formatEmitDiagnostics(diags: TranspilerDiagnostic[]): string {
    const lines = diags.map(d => {
        if (d.fileName && d.startPosition) {
            const { line, character } = d.startPosition;
            return `${path.basename(d.fileName)}:${line + 1}:${character + 1}: ${d.text}`;
        }
        return d.text;
    });
    lines.sort();
    return lines.join('\n');
}

/**
 * Pick the emitted source files that represent the fixture. The
 * transformer routes `input.ts` to either `main/...` or `test/...`
 * depending on whether the source path contains `/test/`. Since fixture
 * dirs live under `test/fixtures/...` they end up in the test bucket,
 * which we accept here.
 *
 * Returns a single string. If multiple files were emitted (rare for
 * fixtures), they are concatenated in path order with `// === path ===`
 * markers so a single golden file can cover them.
 */
export function pickEmittedSource(files: Map<string, string>): string {
    const entries = Array.from(files.entries()).sort(([a], [b]) => a.localeCompare(b));
    if (entries.length === 0) {
        return '';
    }
    if (entries.length === 1) {
        return entries[0][1];
    }
    return entries.map(([p, c]) => `// === ${p} ===\n${c}`).join('\n');
}

export const UPDATE_FIXTURES = process.env.UPDATE_FIXTURES === '1';
