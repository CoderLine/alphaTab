import fs from 'node:fs';
import { type API, DiagnosticCategory } from 'typescript/sync';
import { createFileDiagnostic, type TranspilerDiagnostic } from './Diagnostics';
import type * as ts from './typescript';

/** The names of the warnings, for `// transpiler-ignore <name>: <reason>`, with the codes of their diagnostics. */
export const warningCodes = {
    'boxed-number': 4001,
    'mixed-union': 4002,
    'promise-union': 4003,
    'unknown-type': 4004,
    'named-function': 4005,
    'sort-without-comparison': 4006
};

export type WarningName = keyof typeof warningCodes;

const ignoreComment = '// transpiler-ignore';

/**
 * Removes the warnings muted by a comment `// transpiler-ignore <name>: <reason>`. It applies to the statement or other
 * node behind it, with everything inside. Comments that are wrong or mute nothing become warnings themselves.
 * @param diagnostics with the positions of the sources as written
 */
export function muteWarnings(
    api: API,
    fileNames: readonly string[],
    diagnostics: readonly TranspilerDiagnostic[]
): TranspilerDiagnostic[] {
    let result = [...diagnostics];
    for (const fileName of fileNames) {
        const text = fs.readFileSync(fileName, 'utf8');
        if (!text.includes(ignoreComment)) {
            continue;
        }
        const lease = api.createSourceFileFromFile(fileName);
        const file = lease.sourceFile;
        for (const match of text.matchAll(/^[ \t]*(\/\/ transpiler-ignore\b.*)$/gm)) {
            const end = match.index + match[0].length;
            const start = end - match[1].length;
            const report = (problem: string) =>
                result.push(createFileDiagnostic(file, start, end, problem, DiagnosticCategory.Warning, 4000));
            const [, name, reason] = /^([^:]*):?(.*)$/
                .exec(match[1].substring(ignoreComment.length))!
                .map(p => p.trim());
            if (!Object.keys(warningCodes).includes(name)) {
                report(`There is no warning '${name}'. Known are: ${Object.keys(warningCodes).join(', ')}`);
            } else if (!reason) {
                report(`The reason is missing: ${ignoreComment} ${name}: <reason>`);
            } else {
                const node = nodeBehind(file, start, end);
                const isMuted = (d: TranspilerDiagnostic) =>
                    d.fileName === file.fileName &&
                    d.code === warningCodes[name as WarningName] &&
                    !!node &&
                    d.pos >= end &&
                    d.pos < node.end;
                const count = result.length;
                result = result.filter(d => !isMuted(d));
                if (result.length === count) {
                    report(`The comment mutes nothing, there is no warning '${name}' behind it`);
                }
            }
        }
        lease.dispose();
    }
    return result;
}

/** The largest node with the comment `[start, end)` in front of it. */
function nodeBehind(parent: ts.Node, start: number, end: number): ts.Node | undefined {
    return parent.forEachChild(child => {
        if (child.pos > start || child.end <= end) {
            return undefined;
        }
        return child.getStart() >= end ? child : nodeBehind(child, start, end);
    });
}
