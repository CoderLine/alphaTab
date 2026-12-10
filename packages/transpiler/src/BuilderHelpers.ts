import path from 'node:path';
import * as ts from './typescript';

const ignoredFiles = [/rollup.*/];

/** Whether the root file `file` is transpiled: declaration files (e.g. the numeric aliases) only declare types. */
export function transpileFilter(file: string): boolean {
    const fileName = path.basename(file);
    return !fileName.endsWith('.d.ts') && !ignoredFiles.find(e => e.exec(fileName));
}

export function isPrimitiveType(type: ts.Type | null) {
    if (!type) {
        return false;
    }

    return (
        hasFlag(type, ts.TypeFlags.Number) ||
        hasFlag(type, ts.TypeFlags.String) ||
        hasFlag(type, ts.TypeFlags.Boolean) ||
        hasFlag(type, ts.TypeFlags.BigInt) ||
        hasFlag(type, ts.TypeFlags.Unknown)
    );
}

export function isNumberType(type: ts.Type | null) {
    return !!type && hasFlag(type, ts.TypeFlags.Number);
}

/** Whether `type` is an enum or one of its members. */
export function isEnumType(type: ts.Type) {
    if (hasFlag(type, ts.TypeFlags.Enum) || hasFlag(type, ts.TypeFlags.EnumLiteral)) {
        return true;
    }
    return type.getSymbol()?.valueDeclaration?.kind === ts.SyntaxKind.EnumDeclaration;
}

export function hasFlag(type: ts.Type, flag: ts.TypeFlags): boolean {
    return (type.flags & flag) === flag;
}
