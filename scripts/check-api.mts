/**
 * Lists the public API of the built npm packages in `api/pending`, compares it with the checked-in `api/next` and
 * reports the differences. Fails if there are any.
 *
 * Usage (after building the web packages):
 *
 *   node scripts/check-api.mts            writes api/pending, including the Markdown report api/pending/report.md
 *   node scripts/check-api.mts --accept   makes the last api/pending the new api/next
 *
 * The report also has the changes since the last release: the `api/next` of its tag compared with the one of today.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { parseArgs } from 'node:util';
import {
    collectFiles,
    expandExport,
    exportedTypes,
    isDeclarationFile,
    type PackageJson,
    publishedWorkspaces
} from './check-published-types.mts';

const repositoryRoot = path.resolve(import.meta.dirname, '..');
const nextDir = 'api/next/web';
const pendingDir = 'api/pending/web';
const reportFile = 'api/pending/report.md';

/** A job summary can have 1 MiB, and only the two diffs of the largest package come near this length. */
const maxDiffLength = 100_000;

/** The API of a package: the declarations of each typings file users can import, below a comment with its name. */
export async function packageApi(packageRoot: string): Promise<string> {
    // loaded on demand, because the tests of this script run without installed packages
    const { API } = await import('typescript/sync');
    const { apiLines } = await import('../packages/tooling/src/apiFile.ts');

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

    const lines: string[] = [];
    const api = new API({ cwd: packageRoot });
    try {
        for (const [file, names] of importNames) {
            // the prepack script of alphatab copies the forwarding typings in `bundler` to `dist`
            const source = existsSync(file) ? file : path.join(packageRoot, 'bundler', path.basename(file));
            const declarations = apiLines(api.createSourceFile(file, readFileSync(source, 'utf-8')).sourceFile);
            if (declarations.length > 0) {
                const name = path.relative(packageRoot, file).replaceAll('\\', '/');
                lines.push(`// ${name}, imported as ${[...names].map(n => `'${n}'`).join(', ')}`, ...declarations);
            }
        }
    } finally {
        api.close();
    }
    return `${lines.join('\n')}\n`;
}

/** Changed lines next to each other, with the types and namespaces around them. */
interface Change {
    context: string[];
    lines: string[];
}

/** The changes of each file in a git diff with full context. */
function parseDiff(diff: string): Map<string, Change[]> {
    const files = new Map<string, Change[]>();
    for (const fileDiff of diff.split(/^diff --git .*\/(?=[^/\n]+\.api$)/m).slice(1)) {
        const changes: Change[] = [];
        const parents: { indent: number; text: string }[] = [];
        let current: Change | undefined;
        const body = fileDiff.substring(fileDiff.indexOf('\n', fileDiff.search(/^@@/m)) + 1);
        for (const line of body.split('\n').filter(l => l)) {
            const text = line.substring(1);
            const indent = text.startsWith('//') ? -1 : text.search(/\S/);
            while (parents.length > 0 && parents.at(-1)!.indent >= indent) {
                parents.pop();
            }
            if (line.startsWith(' ')) {
                current = undefined;
            } else {
                if (!current) {
                    current = { context: parents.map(p => p.text), lines: [] };
                    changes.push(current);
                }
                current.lines.push(line);
            }
            parents.push({ indent, text });
        }
        files.set(fileDiff.substring(0, fileDiff.indexOf('.api')), changes);
    }
    return files;
}

function diffBlock(title: string, changes: Change[]): string {
    if (changes.length === 0) {
        return '';
    }
    const lines: string[] = [];
    let shown: string[] = [];
    for (const { context, lines: changed } of changes) {
        const firstNew = context.findIndex((text, i) => text !== shown[i]);
        if (firstNew >= 0) {
            lines.push(...context.slice(firstNew).map(text => ` ${text}`));
        }
        shown = context;
        lines.push(...changed);
    }
    let text = lines.join('\n');
    let note = '';
    if (text.length > maxDiffLength) {
        text = text.substring(0, text.lastIndexOf('\n', maxDiffLength));
        note = '\nThe list is too long and was cut here.\n';
    }
    return `\n${title}\n\n\`\`\`diff\n${text}\n\`\`\`\n${note}`;
}

/** The Markdown for a git diff of API files with full context, empty without changes. */
export function describeDiff(diff: string): string {
    let result = '';
    for (const [name, changes] of parseDiff(diff)) {
        const isAddition = (change: Change) => change.lines.every(l => l.startsWith('+'));
        result += `\n### ${name}\n`;
        result += diffBlock(
            'Removed or changed:',
            changes.filter(c => !isAddition(c))
        );
        result += diffBlock('Added:', changes.filter(isAddition));
    }
    return result;
}

const diffOptions = ['--unified=1000000', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/'];

function git(...args: string[]): string {
    return execFileSync('git', args, { encoding: 'utf-8', maxBuffer: 1 << 28 });
}

/** The differences between two folders, whether git knows their files or not. */
export function diffFolders(from: string, to: string): string {
    const result = spawnSync('git', ['diff', '--no-index', ...diffOptions, from, to], {
        encoding: 'utf-8',
        maxBuffer: 1 << 28
    });
    // 1 stands for differences
    if (result.status !== 0 && result.status !== 1) {
        throw result.error ?? new Error(result.stderr);
    }
    return result.stdout;
}

function changesSinceRelease(): string {
    // releases are tagged on main, which reaches develop only later, so the newest tag need not be an ancestor
    const tag = git('tag', '--list', 'v[0-9]*', '--sort=-version:refname').split('\n')[0];
    if (!tag) {
        return 'There is no release tag to compare with.\n';
    }
    if (!git('ls-tree', tag, nextDir)) {
        return `The last release ${tag} has no API files to compare with.\n`;
    }
    const changes = describeDiff(git('diff', ...diffOptions, tag, '--', nextDir));
    return changes
        ? `<details>\n<summary>Changes since the last release ${tag}</summary>\n${changes}\n</details>\n`
        : `No changes since the last release ${tag}.\n`;
}

async function check() {
    rmSync('api/pending', { recursive: true, force: true });
    mkdirSync(pendingDir, { recursive: true });
    mkdirSync(nextDir, { recursive: true });
    for (const workspace of publishedWorkspaces) {
        const pkg = JSON.parse(readFileSync(path.join(workspace, 'package.json'), 'utf-8'));
        if (!pkg.private) {
            const file = path.join(pendingDir, `${path.basename(pkg.name)}.api`);
            writeFileSync(file, await packageApi(path.resolve(workspace)));
        }
    }

    const changes = describeDiff(diffFolders(nextDir, pendingDir));
    const intro = changes
        ? 'The public API differs from the files in `api/next`. If this is intended, build the web packages, run `npm run check-api` and `npm run accept-api`, and commit the files.\n'
        : 'The public API is the one in `api/next`.\n';
    writeFileSync(reportFile, `## Public API of the web packages\n\n${intro}${changes}\n${changesSinceRelease()}`);
    if (changes) {
        console.info(changes);
        console.error(`The public API differs from ${nextDir}, see ${reportFile}.`);
        console.error("If this is intended, run 'npm run accept-api' and commit the files.");
        process.exitCode = 1;
    } else {
        console.info(`The public API is the one in ${nextDir}.`);
    }
}

function accept() {
    if (!existsSync(pendingDir)) {
        throw new Error("There is nothing to accept. Build the web packages and run 'npm run check-api' first.");
    }
    rmSync(nextDir, { recursive: true, force: true });
    cpSync(pendingDir, nextDir, { recursive: true });
}

if (process.argv[1] && path.resolve(process.argv[1]) === url.fileURLToPath(import.meta.url)) {
    process.chdir(repositoryRoot);
    const { values } = parseArgs({ options: { accept: { type: 'boolean', default: false } } });
    if (values.accept) {
        accept();
    } else {
        await check();
    }
}
