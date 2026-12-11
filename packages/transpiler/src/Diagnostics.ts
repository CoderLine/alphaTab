import {
    type Diagnostic,
    DiagnosticCategory,
    type FormatDiagnosticsHost,
    formatDiagnostics,
    formatDiagnosticsWithColorAndContext,
    sortAndDeduplicateDiagnostics
} from 'typescript/sync';

/**
 * A diagnostic of the transpiler or the compiler, in the data shape of the TypeScript 7 API
 * (`pos`/`end` span the reported range, positions are zero-based).
 */
export type TranspilerDiagnostic = Diagnostic;

/** The part of a source file a diagnostic needs to locate and quote its range. */
export interface DiagnosticSource {
    readonly fileName: string;
    readonly text: string;
    getLineAndCharacterOfPosition(position: number): { readonly line: number; readonly character: number };
    getLineStarts(): readonly number[];
}

/** Lines quoted for a range spanning more lines than this show only its first and last two lines. */
const maxQuotedLines = 5;

/** A diagnostic without a source location. */
export function createDiagnostic(text: string, category: DiagnosticCategory, code: number): TranspilerDiagnostic {
    return { pos: 0, end: 0, code, category, text };
}

/** A diagnostic for the range `[start, end)` of `file`, quoting the affected source lines. */
export function createFileDiagnostic(
    file: DiagnosticSource,
    start: number,
    end: number,
    text: string,
    category: DiagnosticCategory,
    code: number
): TranspilerDiagnostic {
    const startPosition = file.getLineAndCharacterOfPosition(start);
    const endPosition = file.getLineAndCharacterOfPosition(end);
    const lineStarts = file.getLineStarts();
    const sourceLines: { line: number; text: string }[] = [];
    for (let line = startPosition.line; line <= endPosition.line; line++) {
        const lineCount = endPosition.line - startPosition.line + 1;
        if (lineCount > maxQuotedLines && line > startPosition.line + 1 && line < endPosition.line - 1) {
            continue;
        }
        const lineEnd = line + 1 < lineStarts.length ? lineStarts[line + 1] : file.text.length;
        sourceLines.push({ line, text: file.text.substring(lineStarts[line], lineEnd).replace(/\r?\n$/, '') });
    }
    return {
        fileName: file.fileName as Diagnostic['fileName'],
        pos: start,
        end,
        startPosition: { line: startPosition.line, character: startPosition.character },
        endPosition: { line: endPosition.line, character: endPosition.character },
        sourceLines,
        code,
        category,
        text
    };
}

const formatHost: FormatDiagnosticsHost = {
    getCurrentDirectory: () => process.cwd(),
    getCanonicalFileName: fileName => fileName,
    getNewLine: () => '\n'
};

const consoleMethod: Record<DiagnosticCategory, 'warn' | 'error' | 'info' | 'log'> = {
    [DiagnosticCategory.Warning]: 'warn',
    [DiagnosticCategory.Error]: 'error',
    [DiagnosticCategory.Message]: 'info',
    [DiagnosticCategory.Suggestion]: 'log'
};

/**
 * Writes `diagnostics` to the console, sorted and without duplicates, each through the console
 * method of its category. `pretty` adds colors and the quoted source lines.
 *
 * @returns the number of errors and warnings written.
 */
export function reportDiagnostics(
    diagnostics: readonly TranspilerDiagnostic[],
    pretty: boolean
): { errorCount: number; warningCount: number } {
    let errorCount = 0;
    let warningCount = 0;
    for (const d of sortAndDeduplicateDiagnostics(diagnostics)) {
        switch (d.category) {
            case DiagnosticCategory.Error:
                errorCount++;
                break;
            case DiagnosticCategory.Warning:
                warningCount++;
                break;
        }
        reportDiagnostic(d, pretty);
    }
    return { errorCount, warningCount };
}

/** Writes one diagnostic to the console through the console method of its category. */
export function reportDiagnostic(diagnostic: TranspilerDiagnostic, pretty: boolean): void {
    const text = pretty
        ? formatDiagnosticsWithColorAndContext([diagnostic], formatHost) + formatHost.getNewLine()
        : formatDiagnostics([diagnostic], formatHost);
    console[consoleMethod[diagnostic.category as DiagnosticCategory]](text);
}
