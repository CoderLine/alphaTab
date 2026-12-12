import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
    affectedWorkspaces,
    changedFiles,
    type Git,
    nonDependabotAuthor,
    readWorkspaces,
    repositoryRoot,
    type Workspace
} from './changes.mts';

function workspace(dir: string, name: string, ...dependencies: string[]): Workspace {
    return { dir, name, dependencies };
}

// lib <- mid <- app <- website, and a leaf nothing depends on
const graph = [
    workspace('packages/app', 'app', 'mid'),
    workspace('packages/leaf', 'leaf', 'external'),
    workspace('packages/lib', 'lib'),
    workspace('packages/mid', 'mid', 'lib', 'external'),
    workspace('packages/tooling', 'tooling'),
    workspace('website', 'site', 'app', 'leaf')
];
const everyWorkspace = graph.map(w => w.dir);

describe('affectedWorkspaces', () => {
    it('a file affects its workspace', () => {
        assert.deepEqual(affectedWorkspaces(graph, ['packages/leaf/src/a.ts']), ['packages/leaf', 'website']);
        assert.deepEqual(affectedWorkspaces(graph, ['website/docs/a.mdx']), ['website']);
        assert.deepEqual(affectedWorkspaces(graph, ['packages/app/package.json']), ['packages/app', 'website']);
    });

    it('global files affect every workspace', () => {
        for (const file of [
            'package.json',
            'package-lock.json',
            'tsconfig.base.json',
            'biome.jsonc',
            'scripts/publish.mts',
            '.github/workflows/build.yml',
            '.github/ISSUE_TEMPLATE/bug_report_form.yml',
            'packages/tooling/src/vite.ts'
        ]) {
            assert.deepEqual(affectedWorkspaces(graph, ['README.md', file]), everyWorkspace, file);
        }
    });

    it('files outside the workspaces affect nothing', () => {
        const files = ['README.md', 'AGENTS.md', 'LICENSE', 'packages', 'packages/libx/a.ts', 'website.md'];
        assert.deepEqual(affectedWorkspaces(graph, files), []);
        assert.deepEqual(affectedWorkspaces(graph, []), []);
    });

    it('includes the transitive dependents, not the dependencies', () => {
        assert.deepEqual(affectedWorkspaces(graph, ['packages/lib/src/a.ts']), [
            'packages/app',
            'packages/lib',
            'packages/mid',
            'website'
        ]);
        assert.deepEqual(affectedWorkspaces(graph, ['packages/mid/src/a.ts']), [
            'packages/app',
            'packages/mid',
            'website'
        ]);
    });

    it('undefined files affect every workspace', () => {
        assert.deepEqual(affectedWorkspaces(graph, undefined), everyWorkspace);
    });
});

class FakeGit implements Git {
    commits: Set<string>;
    remote: Set<string>;
    files: string[];
    /** The files of each commit not authored by dependabot. */
    featureFiles = new Map<string, string[]>();
    diffs: string[] = [];

    constructor(commits: string[], files: string[], remote: string[] = []) {
        this.commits = new Set(commits);
        this.remote = new Set(remote);
        this.files = files;
    }

    hasCommit(rev: string) {
        return this.commits.has(rev);
    }

    fetchCommit(sha: string) {
        if (this.remote.has(sha)) {
            this.commits.add(sha);
            return true;
        }
        return false;
    }

    changedFiles(base: string, head: string) {
        this.diffs.push(`${base}..${head}`);
        return this.files;
    }

    featureCommits() {
        return [...this.featureFiles.keys()];
    }

    filesOf(commits: readonly string[]) {
        return commits.flatMap(c => this.featureFiles.get(c) ?? []);
    }
}

describe('changedFiles', () => {
    const files = ['packages/csharp/a.cs'];

    it('a pull request diffs the merge commit against its first parent', () => {
        const git = new FakeGit(['HEAD', 'HEAD^1'], files);
        assert.deepEqual(changedFiles(git, { base: 'event', event: 'pull_request', head: 'HEAD' }), files);
        assert.deepEqual(git.diffs, ['HEAD^1..HEAD']);
        const shallow = new FakeGit(['HEAD'], files);
        assert.equal(changedFiles(shallow, { base: 'event', event: 'pull_request', head: 'HEAD' }), undefined);
    });

    it('a push diffs before against head and fetches a missing before', () => {
        const push = { base: 'event', event: 'push', head: 'HEAD' };
        assert.deepEqual(changedFiles(new FakeGit(['abc'], files), { ...push, before: 'abc' }), files);
        assert.deepEqual(changedFiles(new FakeGit([], files, ['abc']), { ...push, before: 'abc' }), files);
        assert.equal(changedFiles(new FakeGit([], files), { ...push, before: 'abc' }), undefined);
        assert.equal(changedFiles(new FakeGit(['abc'], files), { ...push, before: '0000000' }), undefined);
        assert.equal(changedFiles(new FakeGit(['abc'], files), push), undefined);
    });

    it('other events change everything', () => {
        const git = new FakeGit(['HEAD', 'HEAD^1', 'abc'], files);
        const options = { base: 'event', event: 'workflow_dispatch', before: 'abc', head: 'HEAD' };
        assert.equal(changedFiles(git, options), undefined);
    });

    it('since takes the files of the commits not authored by dependabot', () => {
        const git = new FakeGit(['abc'], ['package-lock.json', ...files]);
        assert.deepEqual(changedFiles(git, { base: 'since', since: 'abc', head: 'HEAD' }), []);
        git.featureFiles.set('c1', files);
        assert.deepEqual(changedFiles(git, { base: 'since', since: 'abc', head: 'HEAD' }), files);
    });

    it('since a commit missing from the checkout changes everything', () => {
        const git = new FakeGit([], files);
        git.featureFiles.set('c1', files);
        assert.equal(changedFiles(git, { base: 'since', since: 'abc', head: 'HEAD' }), undefined);
        assert.equal(changedFiles(git, { base: 'since', since: '', head: 'HEAD' }), undefined);
    });

    it('all changes everything, other bases throw', () => {
        assert.equal(changedFiles(new FakeGit([], files), { base: 'all', head: 'HEAD' }), undefined);
        assert.throws(() => changedFiles(new FakeGit([], files), { base: 'nightly', head: 'HEAD' }));
    });

    it('the author filter excludes dependabot only', () => {
        const pattern = new RegExp(nonDependabotAuthor);
        assert.ok(!pattern.test('dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>'));
        assert.ok(pattern.test('Daniel Kuschny <danielku15@coderline.net>'));
    });
});

const scannedFolders = new Set(['src', 'test', 'scripts']);
const skippedFolders = new Set(['node_modules', 'dist', 'build', 'Generated']);
const scannedFile = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|json)$/;

/** The source, test, script and config files of a workspace. */
function* workspaceFiles(dir: string, root = true): Generator<string> {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (!skippedFolders.has(entry.name) && (!root || scannedFolders.has(entry.name))) {
                yield* workspaceFiles(file, false);
            }
        } else if (scannedFile.test(entry.name) && !(root && entry.name === 'package.json')) {
            yield file;
        }
    }
}

describe('workspace dependencies', () => {
    const workspaces = readWorkspaces(repositoryRoot);
    const names = new Set(workspaces.map(w => w.name));
    // global, every workspace is affected by its changes
    names.delete(workspaces.find(w => w.dir === 'packages/tooling')!.name);

    it('are read from the package.json files', () => {
        assert.ok(workspaces.some(w => w.dir === 'website'));
        const csharp = workspaces.find(w => w.dir === 'packages/csharp')!;
        assert.ok(csharp.dependencies.includes(workspaces.find(w => w.dir === 'packages/alphatab')!.name));
    });

    for (const { dir, name } of workspaces) {
        it(`${dir} declares the workspaces it imports`, () => {
            const pkg = JSON.parse(readFileSync(path.join(repositoryRoot, dir, 'package.json'), 'utf-8'));
            const declared = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies };
            const undeclared = new Set<string>();
            for (const file of workspaceFiles(path.join(repositoryRoot, dir))) {
                for (const [, imported] of readFileSync(file, 'utf-8').matchAll(/['"](@coderline\/[\w-]+)/g)) {
                    if (names.has(imported) && imported !== name && !(imported in declared)) {
                        undeclared.add(`${imported} (${path.relative(repositoryRoot, file)})`);
                    }
                }
            }
            assert.deepEqual([...undeclared], []);
        });
    }
});
