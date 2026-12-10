import path from 'node:path';
import url from 'node:url';
import ts from '@typescript/typescript6';
import { DiagnosticCategory } from 'typescript/sync';
import {
    createDiagnostic,
    createFileDiagnostic,
    reportDiagnostic,
    reportDiagnostics,
    type TranspilerDiagnostic
} from './Diagnostics';
import { ProjectLayout, type SourceRoot } from './ProjectLayout';

const __dirname = url.fileURLToPath(new URL('.', import.meta.url));
const packagesDir = path.resolve(__dirname, '../..');

/** The global numeric type aliases (`int32`, `uint8`, ...), which every transpiled program must see. */
export const numericTypesFile = path.join(packagesDir, 'transpiler', 'types', 'numeric.d.ts');

interface Emitter {
    name: string;
    emit(program: ts.Program, diagnostics: TranspilerDiagnostic[], layout: ProjectLayout): void;
}

/**
 * The sources transpiled together with alphaTab's project: alphaSynth's engine and player and their
 * tests, as `alphaTab.alphaSynth.*`. The engine and player are internal to alphaTab's assembly and
 * module.
 */
const alphaTabSourceRoots: SourceRoot[] = [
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
}));

/**
 * Transpiles a TypeScript project with the given emitters. Without `--project` on the command line,
 * the project is alphaTab's together with {@link alphaTabSourceRoots}.
 */
export default function (emitters: Emitter[], handleErrors: boolean) {
    console.log(`Parsing using typescript ${ts.version}...`);
    const commandLine = ts.parseCommandLine(ts.sys.args);
    let sourceRoots: SourceRoot[] = [];
    if (!commandLine.options.project) {
        commandLine.options.project = path.resolve(packagesDir, 'alphatab/tsconfig.json');
        sourceRoots = alphaTabSourceRoots;
    }

    const pretty = !!ts.sys.writeOutputIsTTY?.();

    const parseConfigFileHost: ts.ParseConfigFileHost = <any>ts.sys;
    parseConfigFileHost.onUnRecoverableConfigFileDiagnostic = diagnostic => {
        reportDiagnostic(fromCompilerDiagnostic(diagnostic), pretty);
        ts.sys.exit(ts.ExitStatus.InvalidProject_OutputsSkipped);
    };

    const parsedCommandLine = ts.getParsedCommandLineOfConfigFile(
        commandLine.options.project!,
        commandLine.options,
        parseConfigFileHost,
        /*extendedConfigCache*/ undefined,
        commandLine.watchOptions
    )!;

    const layout = new ProjectLayout(path.dirname(parsedCommandLine.options.configFilePath as string), sourceRoots);
    parsedCommandLine.fileNames = parsedCommandLine.fileNames
        .filter(f => (!f.includes('playground') && f.includes('src/')) || f.includes('test/'))
        .concat(layout.sourceRootFiles());
    if (!parsedCommandLine.fileNames.some(f => path.resolve(f) === numericTypesFile)) {
        parsedCommandLine.fileNames.push(numericTypesFile);
    }

    const program = ts.createProgram({
        rootNames: parsedCommandLine.fileNames,
        options: parsedCommandLine.options,
        projectReferences: parsedCommandLine.projectReferences,
        host: layout.createCompilerHost(parsedCommandLine.options)
    });

    const compilerDiagnostics: ts.Diagnostic[] = [];
    if (handleErrors) {
        compilerDiagnostics.push(...program.getConfigFileParsingDiagnostics());
        const syntacticDiagnostics = program.getSyntacticDiagnostics();
        if (syntacticDiagnostics.length) {
            compilerDiagnostics.push(...syntacticDiagnostics);
        } else {
            compilerDiagnostics.push(...program.getOptionsDiagnostics());
            compilerDiagnostics.push(...program.getGlobalDiagnostics());
            compilerDiagnostics.push(...program.getSemanticDiagnostics());
        }
    }
    const allDiagnostics = compilerDiagnostics.map(fromCompilerDiagnostic);

    program.getTypeChecker();

    for (const emitter of emitters) {
        console.log(`[${emitter.name}] Emitting...`);
        emitter.emit(program, allDiagnostics, layout);
    }

    if (handleErrors) {
        const { errorCount, warningCount } = reportDiagnostics(allDiagnostics, pretty);
        if (pretty) {
            reportDiagnostic(
                createDiagnostic(
                    `Compilation completed with ${errorCount} errors and ${warningCount} warnings${ts.sys.newLine}`,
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

        if (errorCount > 0) {
            ts.sys.exit(ts.ExitStatus.DiagnosticsPresent_OutputsGenerated);
        } else {
            ts.sys.exit(ts.ExitStatus.Success);
        }
    } else {
        console.log('Done transpiling');
    }
}

/** A compiler diagnostic in the transpiler's diagnostic shape. */
export function fromCompilerDiagnostic(d: ts.Diagnostic): TranspilerDiagnostic {
    const text = ts.flattenDiagnosticMessageText(d.messageText, ts.sys.newLine);
    const category = d.category as number as DiagnosticCategory;
    if (!d.file || d.start === undefined) {
        return createDiagnostic(text, category, d.code);
    }
    return createFileDiagnostic(d.file, d.start, d.start + (d.length ?? 0), text, category, d.code);
}
