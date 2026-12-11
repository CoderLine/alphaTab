/**
 * Maps the files changed since a base to the areas of the repository that need verification, and to the platforms
 * and npm packages that need building, testing and publishing.
 *
 * Usage (in GitHub Actions, writes the outputs of `ciOutputs` to `$GITHUB_OUTPUT`):
 *
 *   node scripts/ci-areas.mts --base event --event <github.event_name> --before <github.event.before> --head <sha>
 *   node scripts/ci-areas.mts --base since --since <sha> [--head <sha>]
 *   node scripts/ci-areas.mts --base all
 *
 * `event`: pull requests diff the merge commit against its first parent and need a checkout with `fetch-depth: 2`.
 * Pushes diff `before` against `head` and fetch `before` on demand. Any event or range that cannot be diffed reports
 * every area as changed.
 *
 * `since` (publishing): the files of the commits in `since..head` not authored by dependabot, and a website redeploy
 * if the whole range changed something the website ships. Needs the full history (`fetch-depth: 0`).
 *
 * `all`: everything changed.
 *
 * Runs with plain `node` (no `npm ci`): only erasable TypeScript syntax and Node built-ins.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { parseArgs } from 'node:util';

export const areaNames = ['core', 'webpkgs', 'csharp', 'kotlin', 'player', 'website', 'playground', 'github'] as const;
export type Area = (typeof areaNames)[number];
export type Areas = Record<Area, boolean>;

const packageAreas: Record<string, Area> = {
    alphatab: 'core',
    // transpiled into the C# and Kotlin builds
    alphasynth: 'core',
    'alphasynth-bench': 'core',
    transpiler: 'core',
    alphatex: 'core',
    tooling: 'core',
    lsp: 'webpkgs',
    monaco: 'webpkgs',
    webpack: 'webpkgs',
    vite: 'webpkgs',
    csharp: 'csharp',
    kotlin: 'kotlin',
    react: 'player',
    ui: 'player',
    playground: 'playground'
};

const rootFileAreas: Record<string, Area> = {
    'package.json': 'core',
    'package-lock.json': 'core',
    'tsconfig.base.json': 'core',
    'biome.jsonc': 'core',
    '.github/pull_request_template.md': 'github'
};

const directoryAreas: [prefix: string, area: Area][] = [
    ['.github/workflows/', 'core'],
    ['.github/actions/', 'core'],
    ['scripts/', 'core'],
    ['website/', 'website'],
    ['.github/scripts/', 'github'],
    ['.github/ISSUE_TEMPLATE/', 'github']
];

/** Packages whose published or source state ends up in the deployed website. */
const websitePackages = new Set(['alphatab', 'lsp', 'monaco', 'webpack', 'react', 'ui']);

export function noAreas(): Areas {
    return Object.fromEntries(areaNames.map(a => [a, false])) as Areas;
}

export function allAreas(): Areas {
    return Object.fromEntries(areaNames.map(a => [a, true])) as Areas;
}

/** The area a repository-relative path belongs to, or `undefined` if no CI job verifies it. */
export function areaOf(file: string): Area | undefined {
    const parts = file.split('/');
    if (parts[0] === 'packages' && parts.length > 2) {
        return packageAreas[parts[1]];
    }
    const rootArea = rootFileAreas[file];
    if (rootArea) {
        return rootArea;
    }
    for (const [prefix, area] of directoryAreas) {
        if (file.startsWith(prefix)) {
            return area;
        }
    }
    return undefined;
}

export function areasOf(files: readonly string[]): Areas {
    const areas = noAreas();
    for (const file of files) {
        const area = areaOf(file);
        if (area) {
            areas[area] = true;
        }
    }
    return areas;
}

/** Whether a change to this path needs a website redeploy. */
export function isWebsiteRelevant(file: string): boolean {
    if (file === 'package-lock.json' || file.startsWith('website/')) {
        return true;
    }
    const parts = file.split('/');
    return parts[0] === 'packages' && parts.length > 2 && websitePackages.has(parts[1]);
}

const alwaysLinted = ['packages/alphatab', 'packages/transpiler', 'packages/tooling'];

const lintedWithArea: Record<Exclude<Area, 'core' | 'kotlin' | 'website' | 'github'>, string[]> = {
    webpkgs: [
        'packages/alphatex',
        'packages/lsp',
        'packages/monaco',
        'packages/webpack',
        'packages/vite',
        'packages/playground'
    ],
    csharp: ['packages/csharp'],
    player: [
        'packages/alphatex',
        'packages/lsp',
        'packages/monaco',
        'packages/react',
        'packages/ui',
        'packages/playground'
    ],
    playground: ['packages/alphatex', 'packages/lsp', 'packages/monaco', 'packages/playground']
};

/**
 * The workspaces the lint job installs, lints and typechecks, restricted to `existing`. Empty when no package
 * workspace is affected. The website is linted in its own job, against the built packages.
 */
export function lintWorkspaces(areas: Areas, existing: readonly string[]): string[] {
    const selected = new Set<string>();
    if (areas.core) {
        for (const ws of existing) {
            selected.add(ws);
        }
    }
    for (const [area, workspaces] of Object.entries(lintedWithArea) as [Area, string[]][]) {
        if (areas[area]) {
            for (const ws of workspaces) {
                selected.add(ws);
            }
        }
    }
    if (selected.size === 0) {
        return [];
    }
    for (const ws of alwaysLinted) {
        selected.add(ws);
    }
    return existing.filter(ws => selected.has(ws));
}

/** One leg of a web test matrix: `install`, `build` and `test` are `-w <workspace>` arguments. */
export interface WebTestLeg {
    id: string;
    name: string;
    install: string;
    build: string;
    test: string;
}

interface WebTestLegDefinition {
    id: string;
    name: string;
    /** The areas whose changes this leg verifies. */
    areas: Area[];
    /**
     * Whether the tests consume the packages built by `build_web` (its `web-dist` artifact). The other legs test the
     * sources through the tsconfig path aliases and do not wait for `build_web`.
     */
    webDist: boolean;
    install: string[];
    /** The workspaces the leg builds itself before testing, because a test imports them by package name. */
    build?: string[];
    /** The workspaces whose `test-web` script runs. */
    test: string[];
}

const webTestLegs: WebTestLegDefinition[] = [
    {
        id: 'alphatab',
        name: 'alphaTab',
        areas: ['core', 'webpkgs'],
        webDist: false,
        install: [
            'packages/alphatab',
            'packages/alphatex',
            'packages/transpiler',
            'packages/tooling',
            'packages/vite',
            'packages/webpack'
        ],
        // the bundler shim test of alphatab imports @coderline/alphatab-vite and -webpack
        build: ['packages/vite', 'packages/webpack'],
        test: ['packages/alphatab', 'packages/alphatex', 'packages/transpiler', 'packages/tooling']
    },
    {
        id: 'alphasynth',
        name: 'alphaSynth',
        areas: ['core'],
        install: ['packages/alphatab', 'packages/transpiler', 'packages/tooling', 'packages/alphasynth'],
        webDist: false,
        test: ['packages/alphasynth']
    },
    {
        id: 'bundlers',
        name: 'Bundlers',
        areas: ['core', 'webpkgs'],
        // the test projects bundle the built @coderline/alphatab
        webDist: true,
        install: ['packages/alphatab', 'packages/transpiler', 'packages/tooling', 'packages/vite', 'packages/webpack'],
        test: ['packages/vite', 'packages/webpack']
    },
    {
        id: 'editor',
        name: 'Editor and Player',
        areas: ['core', 'webpkgs', 'player'],
        webDist: false,
        install: [
            'packages/alphatab',
            'packages/alphatex',
            'packages/transpiler',
            'packages/tooling',
            'packages/lsp',
            'packages/monaco',
            'packages/react',
            'packages/ui'
        ],
        test: ['packages/lsp', 'packages/monaco', 'packages/react', 'packages/ui']
    }
];

export interface WebJobs {
    /** Whether `build_web` produces the `web-dist` artifact. */
    buildWeb: boolean;
    buildWebsite: boolean;
    /** The `test_web_source` matrix legs to run, empty to skip the job. */
    sourceTests: WebTestLeg[];
    /** The `test_web_dist` matrix legs to run after `build_web`, empty to skip the job. */
    distTests: WebTestLeg[];
}

function workspaceArgs(workspaces: readonly string[], existing: readonly string[]): string {
    return workspaces
        .filter(ws => existing.includes(ws))
        .map(ws => `-w ${ws}`)
        .join(' ');
}

/** The web jobs the areas need, with workspace arguments restricted to `existing`. */
export function webJobs(areas: Areas, existing: readonly string[]): WebJobs {
    const legs = webTestLegs.filter(leg => leg.areas.some(a => areas[a]));
    const toLeg = (leg: WebTestLegDefinition): WebTestLeg => ({
        id: leg.id,
        name: leg.name,
        install: workspaceArgs(leg.install, existing),
        build: workspaceArgs(leg.build ?? [], existing),
        test: workspaceArgs(leg.test, existing)
    });
    const sourceTests = legs.filter(leg => !leg.webDist).map(toLeg);
    const distTests = legs.filter(leg => leg.webDist).map(toLeg);
    const buildWebsite = areas.core || areas.webpkgs || areas.player || areas.website;
    return { buildWeb: buildWebsite || distTests.length > 0, buildWebsite, sourceTests, distTests };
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

const zeroSha = /^0+$/;

/** Matches every `git log --author` line but those of dependabot (a Perl and JavaScript regular expression). */
export const nonDependabotAuthor = '^((?!dependabot).*)$';

/** The diff base for the event, or `undefined` if every area has to be treated as changed. */
export function resolveBase(git: Git, event: string, before: string, head: string): string | undefined {
    switch (event) {
        case 'pull_request': {
            const base = `${head}^1`;
            return git.hasCommit(base) ? base : undefined;
        }
        case 'push': {
            if (!before || zeroSha.test(before)) {
                return undefined;
            }
            if (git.hasCommit(before) || (git.fetchCommit(before) && git.hasCommit(before))) {
                return before;
            }
            return undefined;
        }
        default:
            return undefined;
    }
}

export type Base = 'event' | 'since' | 'all';
export const baseNames: readonly Base[] = ['event', 'since', 'all'];

export interface DetectOptions {
    base: Base;
    event?: string;
    before?: string;
    since?: string;
    head: string;
}

export interface Changes {
    areas: Areas;
    /** The changed files; `undefined` when everything counts as changed. */
    files?: string[];
    /** Whether the website redeploys, set for base `since`; the other bases build it whenever a web area changed. */
    websiteRelevant?: boolean;
}

const everything: Changes = { areas: allAreas() };

export function detectChanges(git: Git, options: DetectOptions): Changes {
    switch (options.base) {
        case 'event': {
            const event = options.event ?? '';
            const before = options.before ?? '';
            const base = resolveBase(git, event, before, options.head);
            if (base === undefined) {
                console.info(
                    `No diffable range for event '${event}' (before: '${before}'), treating everything as changed`
                );
                return everything;
            }
            const files = git.changedFiles(base, options.head);
            console.info(`Changed files ${base}..${options.head}:`, files);
            return { areas: areasOf(files), files };
        }
        case 'since': {
            const since = options.since ?? '';
            if (!since || !git.hasCommit(since)) {
                console.info(`Base commit '${since}' is not in the checkout, treating everything as changed`);
                return everything;
            }
            const commits = git.featureCommits(since, options.head);
            console.info(`Commits ${since}..${options.head} not authored by dependabot:`, commits);
            if (commits.length === 0) {
                return { areas: noAreas(), files: [], websiteRelevant: false };
            }
            const files = git.filesOf(commits);
            console.info('Changed files of these commits:', files);
            // the whole range, so changes that only arrive through merge commits are included
            const websiteFiles = git.changedFiles(since, options.head).filter(isWebsiteRelevant);
            console.info('Website relevant changes:', websiteFiles);
            return { areas: areasOf(files), files, websiteRelevant: websiteFiles.length > 0 };
        }
        case 'all':
            return everything;
    }
}

/** The npm packages (folder names under `packages/`) among `published` that the changed files touch. */
export function changedNpmPackages(files: readonly string[] | undefined, published: readonly string[]): string[] {
    if (files === undefined) {
        return [...published];
    }
    const touched = new Set(
        files
            .map(f => f.split('/'))
            .filter(p => p[0] === 'packages' && p.length > 2)
            .map(p => p[1])
    );
    return published.filter(p => touched.has(p));
}

/** The `$GITHUB_OUTPUT` entries the CI and publish workflows read. */
export function ciOutputs(
    changes: Changes,
    existing: readonly string[],
    published: readonly string[]
): Record<string, string> {
    const { areas } = changes;
    const workspaces = lintWorkspaces(areas, existing);
    const web = webJobs(areas, existing);
    return {
        core: `${areas.core}`,
        github: `${areas.github}`,
        lint: `${workspaces.length > 0 || areas.github}`,
        lint_workspaces: workspaceArgs(workspaces, existing),
        web: `${web.buildWeb}`,
        website: `${changes.websiteRelevant ?? web.buildWebsite}`,
        test_web_source: `${web.sourceTests.length > 0}`,
        web_source_tests: JSON.stringify({ include: web.sourceTests }),
        test_web_dist: `${web.distTests.length > 0}`,
        web_dist_tests: JSON.stringify({ include: web.distTests }),
        dotnet: `${areas.core || areas.csharp}`,
        kotlin: `${areas.core || areas.kotlin}`,
        npm_packages: JSON.stringify(changedNpmPackages(changes.files, published))
    };
}

function gitCommand(args: string[]): string {
    return execFileSync('git', args, { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function lines(output: string): string[] {
    return output.split('\n').filter(l => l.length > 0);
}

export const processGit: Git = {
    hasCommit(rev) {
        try {
            gitCommand(['cat-file', '-e', `${rev}^{commit}`]);
            return true;
        } catch {
            return false;
        }
    },
    fetchCommit(sha) {
        try {
            gitCommand(['fetch', '--no-tags', '--depth=1', 'origin', sha]);
            return true;
        } catch {
            return false;
        }
    },
    changedFiles(base, head) {
        return lines(gitCommand(['diff', '--name-only', base, head]));
    },
    featureCommits(since, head) {
        return lines(
            gitCommand(['log', '--format=%H', '--perl-regexp', `--author=${nonDependabotAuthor}`, `${since}..${head}`])
        );
    },
    filesOf(commits) {
        return [...new Set(lines(gitCommand(['show', '--name-only', '--format=', ...commits])))];
    }
};

const repositoryRoot = path.resolve(import.meta.dirname, '..');

export function existingPackageWorkspaces(): string[] {
    return readdirSync(path.join(repositoryRoot, 'packages'), { withFileTypes: true })
        .filter(e => e.isDirectory() && existsSync(path.join(repositoryRoot, 'packages', e.name, 'package.json')))
        .map(e => `packages/${e.name}`)
        .sort();
}

/** The folder names of the package workspaces published to npm: those not marked `private`. */
export function publishedNpmPackages(existing: readonly string[]): string[] {
    return existing
        .filter(ws => JSON.parse(readFileSync(path.join(repositoryRoot, ws, 'package.json'), 'utf-8')).private !== true)
        .map(ws => ws.substring('packages/'.length));
}

function main() {
    const args = parseArgs({
        options: {
            base: { type: 'string', default: 'event' },
            event: { type: 'string', default: process.env.GITHUB_EVENT_NAME ?? '' },
            before: { type: 'string', default: '' },
            since: { type: 'string', default: '' },
            head: { type: 'string', default: 'HEAD' }
        },
        strict: true
    }).values;

    const base = args.base as Base;
    if (!baseNames.includes(base)) {
        throw new Error(`Unknown base '${args.base}', expected one of ${baseNames.join(', ')}`);
    }
    const changes = detectChanges(processGit, {
        base,
        event: args.event,
        before: args.before,
        since: args.since,
        head: args.head!
    });
    const existing = existingPackageWorkspaces();
    const outputs = ciOutputs(changes, existing, publishedNpmPackages(existing));

    const entries = Object.entries(outputs).map(([key, value]) => `${key}=${value}`);
    console.info(entries.join('\n'));
    if (process.env.GITHUB_OUTPUT) {
        appendFileSync(process.env.GITHUB_OUTPUT, `${entries.join('\n')}\n`);
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === url.fileURLToPath(import.meta.url)) {
    main();
}
