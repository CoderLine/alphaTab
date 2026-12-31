import path from 'node:path';
import url from 'node:url';
import { version } from 'typescript';
import { API, DiagnosticCategory, type Program } from 'typescript/sync';
import { ClassExpansion } from './ClassExpansion';
import { createDiagnostic, reportDiagnostic, reportDiagnostics, type TranspilerDiagnostic } from './Diagnostics';
import { ProjectLayout, type SourceRoot } from './ProjectLayout';
import { muteWarnings } from './Warnings';

const __dirname = url.fileURLToPath(new URL('.', import.meta.url));
const packagesDir = path.resolve(__dirname, '../..');

/** The global numeric type aliases (`int32`, `uint8`, ...), which every transpiled program must see. */
export const numericTypesFile = path.join(packagesDir, 'transpiler', 'types', 'numeric.d.ts');

/** The global type `NativeArray<T>`, used by the shared runtime. */
export const nativeTypesFile = path.join(packagesDir, 'transpiler', 'types', 'native.d.ts');

/**
 * Emits output for a program. The API and the program stay alive until every emitter has run, so
 * emitters can query the program's checker and print nodes through `api.printer`.
 */
export interface Emitter {
    name: string;
    emit(program: Program, diagnostics: TranspilerDiagnostic[], layout: ProjectLayout, api: API): void;
}

/**
 * The sources transpiled together with alphaTab's project: the shared runtime, whose folders are the namespaces of
 * its classes, with the tests all platforms have in common, and alphaSynth's engine and player and their tests, as
 * `alphaTab.alphaSynth.*`. The engine and player are internal to alphaTab's assembly and module.
 */
const alphaTabSourceRoots: SourceRoot[] = [
    {
        dir: path.join(packagesDir, 'runtime', 'src'),
        isRuntime: true,
        projectPath: 'src',
        tsconfig: path.join(packagesDir, 'runtime', 'tsconfig.json')
    },
    {
        dir: path.join(packagesDir, 'runtime', 'test', 'common'),
        projectPath: 'test/runtime',
        tsconfig: path.join(packagesDir, 'runtime', 'tsconfig.json')
    },
    ...[
        ['src/core', 'src/alphaSynth/core'],
        ['src/player', 'src/alphaSynth/player'],
        ['test/core', 'test/alphaSynth/core'],
        ['test/player', 'test/alphaSynth/player'],
        ['test/test-helpers', 'test/alphaSynth/test-helpers']
    ].map(([dir, projectPath]) => ({
        dir: path.join(packagesDir, 'alphasynth', dir),
        projectPath,
        tsconfig: path.join(packagesDir, 'alphasynth', 'tsconfig.json'),
        internal: dir.startsWith('src/')
    }))
];

/**
 * Transpiles a TypeScript project with the given emitters. Without `--project` on the command line,
 * the project is alphaTab's together with {@link alphaTabSourceRoots}.
 */
export default function (emitters: Emitter[], handleErrors: boolean) {
    console.log(`Parsing using typescript ${version}...`);
    const pretty = !!process.stdout.isTTY;
    const collectTiming = !!process.env.TRANSPILER_TIMING;
    const api = new API({ cwd: process.cwd(), collectTiming });
    let exitCode: number | undefined;
    try {
        exitCode = transpile(api, emitters, handleErrors, pretty);
        if (collectTiming) {
            const { requestCount, roundTripMs, serverTimeMs, transportOverheadMs } = api.getTimingInfo().totals;
            console.log(
                `TypeScript API: ${requestCount} requests, round trips ${roundTripMs.toFixed(0)} ms, server ${serverTimeMs.toFixed(0)} ms, transport ${transportOverheadMs.toFixed(0)} ms`
            );
        }
    } finally {
        api.close();
    }
    if (exitCode !== undefined) {
        process.exit(exitCode);
    }
}

/** Exit codes of `tsc`. */
enum ExitStatus {
    Success = 0,
    DiagnosticsPresent_OutputsGenerated = 2,
    InvalidProject_OutputsSkipped = 3
}

/** @returns the process exit code, or `undefined` to keep the process running. */
function transpile(api: API, emitters: Emitter[], handleErrors: boolean, pretty: boolean): number | undefined {
    const commandLine = api.parseCommandLine(process.argv.slice(2));
    let project: string | undefined = commandLine.options.project;
    let sourceRoots: SourceRoot[] = [];
    if (!project) {
        project = path.resolve(packagesDir, 'alphatab/tsconfig.json');
        sourceRoots = alphaTabSourceRoots;
    }

    const parsedCommandLine = api.parseConfigFile(path.resolve(project));
    if (parsedCommandLine.errors.some(e => e.category === DiagnosticCategory.Error)) {
        reportDiagnostics(parsedCommandLine.errors, pretty);
        return ExitStatus.InvalidProject_OutputsSkipped;
    }

    const layout = new ProjectLayout(path.dirname(parsedCommandLine.options.configFilePath!), sourceRoots);
    const rootFiles: string[] = [
        ...parsedCommandLine.fileNames.filter(f => layout.isProjectSource(f)),
        ...layout.sourceRootFiles()
    ];
    for (const typesFile of [numericTypesFile, nativeTypesFile]) {
        if (!rootFiles.some(f => path.resolve(f) === typesFile)) {
            rootFiles.push(typesFile);
        }
    }

    const expansion = ClassExpansion.expand(api, rootFiles);
    const program = layout.createProgram(api, rootFiles, parsedCommandLine.options, expansion.fileSystem);

    const allDiagnostics: TranspilerDiagnostic[] = [];
    if (handleErrors) {
        allDiagnostics.push(...parsedCommandLine.errors);
        const syntacticDiagnostics = program.getSyntacticDiagnostics();
        if (syntacticDiagnostics.length) {
            allDiagnostics.push(...syntacticDiagnostics);
        } else {
            allDiagnostics.push(...program.getProgramDiagnostics());
            allDiagnostics.push(...program.getGlobalDiagnostics());
            allDiagnostics.push(...program.getSemanticDiagnostics());
        }
    }

    for (const emitter of emitters) {
        console.log(`[${emitter.name}] Emitting...`);
        emitter.emit(program, allDiagnostics, layout, api);
    }

    if (!handleErrors) {
        console.log('Done transpiling');
        return undefined;
    }

    const { errorCount, warningCount } = reportDiagnostics(
        muteWarnings(api, rootFiles, expansion.toOriginal(allDiagnostics)),
        pretty
    );
    if (pretty) {
        reportDiagnostic(
            createDiagnostic(
                `Compilation completed with ${errorCount} errors and ${warningCount} warnings\n`,
                errorCount > 0
                    ? DiagnosticCategory.Error
                    : warningCount > 0
                      ? DiagnosticCategory.Warning
                      : DiagnosticCategory.Message,
                6194
            ),
            pretty
        );
    }

    console.log('Done transpiling');
    return errorCount > 0 ? ExitStatus.DiagnosticsPresent_OutputsGenerated : ExitStatus.Success;
}
