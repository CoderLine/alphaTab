import path from 'node:path';
import url from 'node:url';
import { createDiagnosticReporter } from '@coderline/alphatab-tooling/typescript';
import ts from '@typescript/typescript6';
import { ProjectLayout, type SourceRoot } from './ProjectLayout';

const __dirname = url.fileURLToPath(new URL('.', import.meta.url));
const packagesDir = path.resolve(__dirname, '../..');

/** The global numeric type aliases (`int32`, `uint8`, ...), which every transpiled program must see. */
export const numericTypesFile = path.join(packagesDir, 'transpiler', 'types', 'numeric.d.ts');

interface Emitter {
    name: string;
    emit(program: ts.Program, diagnostics: ts.Diagnostic[], layout: ProjectLayout): void;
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

    let reportDiagnostic = createDiagnosticReporter(false, console);

    const parseConfigFileHost: ts.ParseConfigFileHost = <any>ts.sys;
    parseConfigFileHost.onUnRecoverableConfigFileDiagnostic = diagnostic => {
        reportDiagnostic(diagnostic);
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

    const pretty = !!ts.sys.writeOutputIsTTY?.();
    if (pretty) {
        reportDiagnostic = createDiagnosticReporter(true, console);
    }

    const program = ts.createProgram({
        rootNames: parsedCommandLine.fileNames,
        options: parsedCommandLine.options,
        projectReferences: parsedCommandLine.projectReferences,
        host: layout.createCompilerHost(parsedCommandLine.options)
    });

    let allDiagnostics: ts.Diagnostic[] = [];
    if (handleErrors) {
        allDiagnostics = program.getConfigFileParsingDiagnostics().slice();
        const syntacticDiagnostics = program.getSyntacticDiagnostics();
        if (syntacticDiagnostics.length) {
            allDiagnostics.push(...syntacticDiagnostics);
        } else {
            allDiagnostics.push(...program.getOptionsDiagnostics());
            allDiagnostics.push(...program.getGlobalDiagnostics());
            allDiagnostics.push(...program.getSemanticDiagnostics());
        }
    }

    program.getTypeChecker();

    for (const emitter of emitters) {
        console.log(`[${emitter.name}] Emitting...`);
        emitter.emit(program, allDiagnostics, layout);
    }

    if (handleErrors) {
        const diagnostics = ts.sortAndDeduplicateDiagnostics(allDiagnostics);
        let errorCount = 0;
        let warningCount = 0;
        for (const d of diagnostics) {
            switch (d.category) {
                case ts.DiagnosticCategory.Error:
                    errorCount++;
                    break;
                case ts.DiagnosticCategory.Warning:
                    warningCount++;
                    break;
            }
            reportDiagnostic(d);
        }

        if (pretty) {
            reportDiagnostic({
                file: undefined,
                start: undefined,
                length: undefined,
                code: 6194,
                messageText: `Compilation completed with ${errorCount} errors and ${warningCount} warnings${ts.sys.newLine}`,
                category:
                    errorCount > 0
                        ? ts.DiagnosticCategory.Error
                        : warningCount > 0
                          ? ts.DiagnosticCategory.Warning
                          : ts.DiagnosticCategory.Message
            });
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
