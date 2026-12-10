import fs from 'node:fs';
import path from 'node:path';
import { API } from 'typescript/sync';

function escapeRegExp(input: string): string {
    return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The nearest `tsconfig.json` in `dir` or one of its ancestors. */
function findTsconfig(dir: string): string | undefined {
    let current = path.resolve(dir);
    for (;;) {
        const candidate = path.join(current, 'tsconfig.json');
        if (fs.existsSync(candidate)) {
            return candidate;
        }
        const parent = path.dirname(current);
        if (parent === current) {
            return undefined;
        }
        current = parent;
    }
}

/**
 * Builds Vite `resolve.alias` entries from the project's `tsconfig.json`
 * `compilerOptions.paths`. `tsconfig.base.json` is the single source of truth;
 * the compiler's config parsing handles the `extends` chain and the
 * `${configDir}` template substitution.
 */
export function buildTsconfigAliases(projectDir: string): Array<{ find: RegExp; replacement: string }> {
    const tsconfigPath = findTsconfig(projectDir);
    if (!tsconfigPath) {
        return [];
    }
    const api = new API({ cwd: path.dirname(tsconfigPath) });
    let paths: Record<string, string[]> | undefined;
    try {
        paths = api.parseConfigFile(tsconfigPath).options.paths;
    } finally {
        api.close();
    }
    const aliases: Array<{ find: RegExp; replacement: string }> = [];
    for (const [pattern, targets] of Object.entries(paths ?? {})) {
        const target = targets?.[0];
        if (!target) {
            continue;
        }
        if (pattern.endsWith('/*') && target.endsWith('/*')) {
            aliases.push({
                find: new RegExp(`^${escapeRegExp(pattern.slice(0, -2))}/(.*)$`),
                replacement: `${target.slice(0, -2)}/$1`
            });
        } else {
            aliases.push({ find: new RegExp(`^${escapeRegExp(pattern)}$`), replacement: target });
        }
    }
    return aliases;
}
