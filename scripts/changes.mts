/**
 * The npm workspaces a change affects: those containing a changed file and every workspace depending on them, directly
 * or transitively, through `dependencies` or `devDependencies`. A change to a global file affects every workspace.
 *
 * Usage (in GitHub Actions, writes `affected`, a sorted JSON array of workspace directories, to `$GITHUB_OUTPUT`):
 *
 *   node scripts/changes.mts --base event --event <github.event_name> --before <github.event.before> --head <sha>
 *   node scripts/changes.mts --base since --since <sha> [--head <sha>]
 *   node scripts/changes.mts --base all
 *
 * `event`: pull requests diff the merge commit against its first parent and need a checkout with `fetch-depth: 2`.
 * Pushes diff `before` against `head` and fetch `before` on demand. An event or range that cannot be diffed affects
 * every workspace. `since` (publishing): the files of the commits in `since..head` not authored by dependabot; needs
 * the full history (`fetch-depth: 0`). `all`: every workspace.
 *
 * Runs with plain `node` (no `npm ci`): only erasable TypeScript syntax and Node built-ins.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { parseArgs } from 'node:util';

/** Files, and folders ending in `/`, whose changes affect every workspace. */
const globalPaths = [
    'package.json',
    'package-lock.json',
    'tsconfig.base.json',
    'biome.jsonc',
    'scripts/',
    '.github/',
    'api/',
    // the vite and vitest configs of every workspace import it by relative path
    'packages/tooling/'
];

export interface Workspace {
    /** The repository-relative directory, e.g. `packages/alphatab`. */
    dir: string;
    name: string;
    /** The package names in `dependencies` and `devDependencies`. */
    dependencies: string[];
}

function readPackageJson(dir: string) {
    return JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf-8'));
}

/** The workspaces of the root `package.json` in `root`, sorted by directory. */
export function readWorkspaces(root: string): Workspace[] {
    const dirs = (readPackageJson(root).workspaces as string[]).flatMap(pattern =>
        pattern.endsWith('/*')
            ? readdirSync(path.join(root, pattern.slice(0, -2))).map(name => `${pattern.slice(0, -1)}${name}`)
            : [pattern]
    );
    return dirs
        .filter(dir => existsSync(path.join(root, dir, 'package.json')))
        .sort()
        .map(dir => {
            const pkg = readPackageJson(path.join(root, dir));
            return { dir, name: pkg.name, dependencies: Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }) };
        });
}

/** The directories of the workspaces the files affect, in the order of `workspaces`; `undefined` affects all. */
export function affectedWorkspaces(workspaces: readonly Workspace[], files: readonly string[] | undefined): string[] {
    const isGlobal = (file: string) => globalPaths.some(p => (p.endsWith('/') ? file.startsWith(p) : file === p));
    if (files === undefined || files.some(isGlobal)) {
        return workspaces.map(w => w.dir);
    }
    const affected = new Set(workspaces.filter(w => files.some(f => f.startsWith(`${w.dir}/`))).map(w => w.name));
    let size: number;
    do {
        size = affected.size;
        for (const w of workspaces) {
            if (w.dependencies.some(d => affected.has(d))) {
                affected.add(w.name);
            }
        }
    } while (affected.size > size);
    return workspaces.filter(w => affected.has(w.name)).map(w => w.dir);
}

export interface Git {
    hasCommit(rev: string): boolean;
    fetchCommit(sha: string): boolean;
    changedFiles(base: string, head: string): string[];
    /** The commits in `since..head` not authored by dependabot. */
    featureCommits(since: string, head: string): string[];
    /** The files the given commits change. */
    filesOf(commits: readonly string[]): string[];
}

/** Matches every `git log --author` line but those of dependabot (a Perl and JavaScript regular expression). */
export const nonDependabotAuthor = '^((?!dependabot).*)$';

/** The diff base of the event, or `undefined` if the event has no diffable range in the checkout. */
export function eventBase(git: Git, event: string, before: string, head: string): string | undefined {
    if (event === 'pull_request') {
        return git.hasCommit(`${head}^1`) ? `${head}^1` : undefined;
    }
    if (event !== 'push' || !before || /^0+$/.test(before)) {
        return undefined;
    }
    return git.hasCommit(before) || (git.fetchCommit(before) && git.hasCommit(before)) ? before : undefined;
}

export type ChangeOptions = { base: string; event?: string; before?: string; since?: string; head: string };

/** The changed files, or `undefined` when everything counts as changed. */
export function changedFiles(git: Git, { base, event = '', before = '', since = '', head }: ChangeOptions) {
    switch (base) {
        case 'event': {
            const from = eventBase(git, event, before, head);
            if (from === undefined) {
                console.info(`No diffable range for event '${event}' (before: '${before}'), everything changed`);
                return undefined;
            }
            const files = git.changedFiles(from, head);
            console.info(`Changed files ${from}..${head}:`, files);
            return files;
        }
        case 'since': {
            if (!since || !git.hasCommit(since)) {
                console.info(`Base commit '${since}' is not in the checkout, everything changed`);
                return undefined;
            }
            const commits = git.featureCommits(since, head);
            console.info(`Commits ${since}..${head} not authored by dependabot:`, commits);
            const files = commits.length > 0 ? git.filesOf(commits) : [];
            console.info('Changed files of these commits:', files);
            return files;
        }
        case 'all':
            return undefined;
        default:
            throw new Error(`Unknown base '${base}', expected event, since or all`);
    }
}

function git(...args: string[]): string[] {
    const output = execFileSync('git', args, { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] });
    return output.split('\n').filter(l => l.length > 0);
}

function succeeds(...args: string[]): boolean {
    try {
        git(...args);
        return true;
    } catch {
        return false;
    }
}

export const processGit: Git = {
    hasCommit: rev => succeeds('cat-file', '-e', `${rev}^{commit}`),
    fetchCommit: sha => succeeds('fetch', '--no-tags', '--depth=1', 'origin', sha),
    changedFiles: (base, head) => git('diff', '--name-only', base, head),
    featureCommits: (since, head) =>
        git('log', '--format=%H', '--perl-regexp', `--author=${nonDependabotAuthor}`, `${since}..${head}`),
    filesOf: commits => [...new Set(git('show', '--name-only', '--format=', ...commits))]
};

export const repositoryRoot = path.resolve(import.meta.dirname, '..');

if (process.argv[1] && path.resolve(process.argv[1]) === url.fileURLToPath(import.meta.url)) {
    const { values } = parseArgs({
        options: {
            base: { type: 'string', default: 'event' },
            event: { type: 'string', default: process.env.GITHUB_EVENT_NAME ?? '' },
            before: { type: 'string', default: '' },
            since: { type: 'string', default: '' },
            head: { type: 'string', default: 'HEAD' }
        }
    });
    const files = changedFiles(processGit, values as ChangeOptions);
    const output = `affected=${JSON.stringify(affectedWorkspaces(readWorkspaces(repositoryRoot), files))}`;
    console.info(output);
    if (process.env.GITHUB_OUTPUT) {
        appendFileSync(process.env.GITHUB_OUTPUT, `${output}\n`);
    }
}
