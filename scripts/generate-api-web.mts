/**
 * Lists the public API of the built npm packages in `api/pending/web`, one file per package, for `check-api.mts`.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { API } from 'typescript/sync';
import { apiLines } from '../packages/tooling/src/apiFile.ts';
import {
    collectFiles,
    expandExport,
    exportedTypes,
    isDeclarationFile,
    type PackageJson,
    publishedWorkspaces
} from './check-published-types.mts';

const pendingDir = 'api/pending/web';

function packageApi(packageRoot: string): string {
    const pkg = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf-8')) as PackageJson;
    const distDir = path.join(packageRoot, 'dist');
    const shipped = collectFiles(distDir, isDeclarationFile)
        .filter(f => !f.startsWith(path.join(distDir, 'types', path.sep)))
        .sort();
    const importNames = new Map<string, Set<string>>();
    for (const [subpath, types] of exportedTypes(pkg)) {
        for (const [specifier, file] of expandExport(packageRoot, subpath, types, shipped)) {
            const names = importNames.get(file) ?? new Set();
            importNames.set(file, names.add(path.posix.join(pkg.name, specifier)));
        }
    }
    const entries = [...importNames].map(([file, names]) => ({
        // the prepack script of alphatab copies the forwarding typings in `bundler` to `dist`
        file: existsSync(file) ? file : path.join(packageRoot, 'bundler', path.basename(file)),
        importNames: [...names]
    }));

    const api = new API({ cwd: packageRoot });
    try {
        return `${apiLines(api, packageRoot, entries).join('\n')}\n`;
    } finally {
        api.close();
    }
}

process.chdir(path.resolve(import.meta.dirname, '..'));
rmSync(pendingDir, { recursive: true, force: true });
mkdirSync(pendingDir, { recursive: true });
for (const workspace of publishedWorkspaces) {
    const pkg = JSON.parse(readFileSync(path.join(workspace, 'package.json'), 'utf-8'));
    if (!pkg.private) {
        writeFileSync(path.join(pendingDir, `${path.basename(pkg.name)}.api`), packageApi(path.resolve(workspace)));
    }
}
