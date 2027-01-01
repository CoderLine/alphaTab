/**
 * Compares the lists of the public API in `api/pending` with the checked-in ones in `api/next` and reports the
 * differences. Fails if there are any. The `generate-api-*` scripts write `api/pending` from the builds of a platform.
 *
 * Usage:
 *
 *   node scripts/check-api.mts                       writes the Markdown report api/pending/report.md
 *   node scripts/check-api.mts --accept              moves the files of api/pending to api/next
 *   node scripts/check-api.mts --accept --run <id>   does so with the files of a CI run, needs the GitHub CLI
 *
 * A file without a counterpart in `api/pending` belongs to a package that was not built. It is neither compared nor
 * removed.
 *
 * The report also has the changes since the last release: the `api/next` of its tag compared with the one of today.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { parseArgs } from 'node:util';

const repositoryRoot = path.resolve(import.meta.dirname, '..');

/** The platforms with the names of their folders. */
const platforms = { web: 'Web', dotnet: '.NET', kotlin: 'Kotlin' };

/** A job summary can have 1 MiB, and only the diffs of one package per platform come near this length. */
const maxDiffLength = 75_000;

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
        result += `\n#### ${name}\n`;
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

/** The differences between two folders, whether git knows their files or not, without the files missing in `to`. */
export function diffFolders(from: string, to: string): string {
    const result = spawnSync('git', ['diff', '--no-index', '--diff-filter=d', ...diffOptions, from, to], {
        encoding: 'utf-8',
        maxBuffer: 1 << 28
    });
    // 1 stands for differences
    if (result.status !== 0 && result.status !== 1) {
        throw result.error ?? new Error(result.stderr);
    }
    return result.stdout;
}

function changesSinceRelease(nextDir: string): string {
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

function apiFiles(dir: string): string[] {
    return existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.api')) : [];
}

/** The Markdown for the changes of a platform, empty without changes, and for what could not be compared. */
export function comparePlatform(nextDir: string, pendingDir: string): { changes: string; skipped: string } {
    const pending = apiFiles(pendingDir);
    if (pending.length === 0) {
        return { changes: '', skipped: 'Not compared, because its API was not listed.\n' };
    }
    mkdirSync(nextDir, { recursive: true });
    const missing = apiFiles(nextDir).filter(f => !pending.includes(f));
    return {
        changes: describeDiff(diffFolders(nextDir, pendingDir)),
        skipped: missing.map(f => `\`${f}\` was not compared, because its API was not listed.\n`).join('')
    };
}

function check() {
    let sections = '';
    let changed = false;
    for (const [platform, title] of Object.entries(platforms)) {
        const nextDir = `api/next/${platform}`;
        const { changes, skipped } = comparePlatform(nextDir, `api/pending/${platform}`);
        changed ||= changes !== '';
        sections += `\n### ${title}\n\n${skipped}${changes}\n${changesSinceRelease(nextDir)}`;
    }

    const run = process.env.GITHUB_RUN_ID;
    const intro = changed
        ? `The public API differs from the files in \`api/next\`. If this is intended, run \`npm run accept-api${run ? ` -- --run ${run}` : ''}\` and commit the files.\n`
        : 'No differences from the files in `api/next`.\n';
    const report = `## Public API\n\n${intro}${sections}`;
    mkdirSync('api/pending', { recursive: true });
    writeFileSync('api/pending/report.md', report);
    console.info(report);
    process.exitCode = changed ? 1 : 0;
}

/** Moves the API files of all platforms in `pendingDir` to `nextDir`, and returns their paths in there. */
export function accept(nextDir: string, pendingDir: string): string[] {
    const accepted = Object.keys(platforms).flatMap(platform =>
        apiFiles(path.join(pendingDir, platform)).map(file => path.join(platform, file))
    );
    for (const file of accepted) {
        mkdirSync(path.dirname(path.join(nextDir, file)), { recursive: true });
        copyFileSync(path.join(pendingDir, file), path.join(nextDir, file));
    }
    // accepted later again, they would undo newer changes
    rmSync(pendingDir, { recursive: true, force: true });
    return accepted;
}

if (process.argv[1] && path.resolve(process.argv[1]) === url.fileURLToPath(import.meta.url)) {
    process.chdir(repositoryRoot);
    const { values } = parseArgs({
        options: { accept: { type: 'boolean', default: false }, run: { type: 'string' } }
    });
    if (values.run) {
        rmSync('api/pending', { recursive: true, force: true });
        execFileSync('gh', ['run', 'download', values.run, '--name', 'api-files', '--dir', 'api/pending'], {
            stdio: 'inherit'
        });
    }
    if (values.accept) {
        const accepted = accept('api/next', 'api/pending');
        console.info(
            accepted.length > 0 ? `Updated in api/next:\n${accepted.join('\n')}` : 'There is nothing to accept.'
        );
    } else {
        check();
    }
}
