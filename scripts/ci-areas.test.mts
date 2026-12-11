import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    type Area,
    allAreas,
    areaNames,
    areasOf,
    changedNpmPackages,
    ciOutputs,
    detectChanges,
    type Git,
    isWebsiteRelevant,
    lintWorkspaces,
    noAreas,
    nonDependabotAuthor,
    resolveBase,
    webJobs
} from './ci-areas.mts';

function only(...areas: Area[]) {
    const expected = noAreas();
    for (const a of areas) {
        expected[a] = true;
    }
    return expected;
}

const existing = [
    'packages/alphasynth',
    'packages/alphasynth-bench',
    'packages/alphatab',
    'packages/alphatex',
    'packages/csharp',
    'packages/kotlin',
    'packages/lsp',
    'packages/monaco',
    'packages/playground',
    'packages/tooling',
    'packages/transpiler',
    'packages/vite',
    'packages/webpack'
];

const published = ['alphatab', 'lsp', 'monaco', 'vite', 'webpack'];

class FakeGit implements Git {
    commits: Set<string>;
    remote: Set<string>;
    files: string[];
    fetched: string[] = [];
    /** The files of each commit not authored by dependabot, for base `since`. */
    featureFiles = new Map<string, string[]>();

    constructor(commits: string[], files: string[], remote: string[] = []) {
        this.commits = new Set(commits);
        this.remote = new Set(remote);
        this.files = files;
    }

    featureCommits() {
        return [...this.featureFiles.keys()];
    }

    filesOf(commits: readonly string[]) {
        return commits.flatMap(c => this.featureFiles.get(c) ?? []);
    }

    hasCommit(rev: string) {
        return this.commits.has(rev);
    }

    fetchCommit(sha: string) {
        this.fetched.push(sha);
        if (this.remote.has(sha)) {
            this.commits.add(sha);
            return true;
        }
        return false;
    }

    changedFiles() {
        return this.files;
    }
}

describe('areasOf', () => {
    it('website-only change', () => {
        assert.deepEqual(areasOf(['website/docs/intro.mdx', 'website/static/llms.txt']), only('website'));
    });

    it('csharp-only change', () => {
        assert.deepEqual(areasOf(['packages/csharp/src/AlphaTab/Platform/Foo.cs']), only('csharp'));
    });

    it('alphaTab core change', () => {
        assert.deepEqual(areasOf(['packages/alphatab/src/model/Score.ts']), only('core'));
        assert.deepEqual(areasOf(['packages/transpiler/src/TranspilerBase.ts']), only('core'));
    });

    it('alphaSynth change is core', () => {
        assert.deepEqual(areasOf(['packages/alphasynth/src/core/synthesis/Voice.ts']), only('core'));
        assert.deepEqual(areasOf(['packages/alphasynth-bench/budgets.json']), only('core'));
    });

    it('root markdown changes nothing', () => {
        assert.deepEqual(areasOf(['README.md', 'AGENTS.md', 'CONTRIBUTING.md']), noAreas());
    });

    it('lockfile change is core', () => {
        assert.deepEqual(areasOf(['package-lock.json']), only('core'));
    });

    it('workflow change is core', () => {
        assert.deepEqual(areasOf(['.github/workflows/build.yml']), only('core'));
        assert.deepEqual(areasOf(['.github/actions/prepare/action.yml']), only('core'));
    });

    it('github tooling', () => {
        assert.deepEqual(
            areasOf([
                '.github/scripts/triage.mjs',
                '.github/ISSUE_TEMPLATE/bug_report_form.yml',
                '.github/pull_request_template.md'
            ]),
            only('github')
        );
    });

    it('web packages, player and playground', () => {
        assert.deepEqual(
            areasOf(['packages/lsp/src/a.ts', 'packages/ui/src/b.tsx', 'packages/playground/c.ts']),
            only('webpkgs', 'player', 'playground')
        );
    });

    it('a root-level file named like a package directory is not a package change', () => {
        assert.deepEqual(areasOf(['packages']), noAreas());
    });
});

function eventAreas(git: Git, event: string, before: string, head: string) {
    return detectChanges(git, { base: 'event', event, before, head }).areas;
}

describe('resolveBase', () => {
    it('pull request diffs the merge commit against its first parent', () => {
        const git = new FakeGit(['HEAD', 'HEAD^1'], []);
        assert.equal(resolveBase(git, 'pull_request', '', 'HEAD'), 'HEAD^1');
    });

    it('pull request without the parent in the checkout falls back', () => {
        const git = new FakeGit(['HEAD'], []);
        assert.equal(resolveBase(git, 'pull_request', '', 'HEAD'), undefined);
    });

    it('push with an all-zero before falls back to everything', () => {
        const git = new FakeGit(['abc'], ['README.md']);
        assert.deepEqual(eventAreas(git, 'push', '0000000000000000000000000000000000000000', 'abc'), allAreas());
        assert.deepEqual(git.fetched, []);
    });

    it('push fetches a missing before commit', () => {
        const git = new FakeGit(['abc'], ['website/a.mdx'], ['def']);
        assert.deepEqual(eventAreas(git, 'push', 'def', 'abc'), only('website'));
        assert.deepEqual(git.fetched, ['def']);
    });

    it('push with an unreachable before falls back to everything', () => {
        const git = new FakeGit(['abc'], ['website/a.mdx']);
        assert.deepEqual(eventAreas(git, 'push', 'def', 'abc'), allAreas());
    });

    it('workflow_dispatch is everything', () => {
        const git = new FakeGit(['abc', 'def'], ['website/a.mdx']);
        assert.deepEqual(eventAreas(git, 'workflow_dispatch', 'def', 'abc'), allAreas());
    });
});

describe('detectChanges', () => {
    it('base all is everything', () => {
        const changes = detectChanges(new FakeGit([], []), { base: 'all', head: 'HEAD' });
        assert.deepEqual(changes.areas, allAreas());
        assert.equal(changes.files, undefined);
    });

    it('event keeps the changed files', () => {
        const git = new FakeGit(['HEAD', 'HEAD^1'], ['packages/lsp/src/a.ts']);
        const changes = detectChanges(git, { base: 'event', event: 'pull_request', head: 'HEAD' });
        assert.deepEqual(changes.files, ['packages/lsp/src/a.ts']);
        assert.equal(changes.websiteRelevant, undefined);
    });

    it('since counts the files of the commits not authored by dependabot', () => {
        const git = new FakeGit(['abc'], ['package-lock.json', 'packages/csharp/a.cs', 'website/a.mdx']);
        git.featureFiles.set('c1', ['packages/csharp/a.cs']);
        const changes = detectChanges(git, { base: 'since', since: 'abc', head: 'HEAD' });
        assert.deepEqual(changes.areas, only('csharp'));
        assert.deepEqual(changes.files, ['packages/csharp/a.cs']);
    });

    it('since checks the whole range for website changes', () => {
        const git = new FakeGit(['abc'], ['packages/kotlin/a.kt', 'website/docs/a.mdx']);
        git.featureFiles.set('c1', ['packages/kotlin/a.kt']);
        assert.equal(detectChanges(git, { base: 'since', since: 'abc', head: 'HEAD' }).websiteRelevant, true);
        git.files = ['packages/kotlin/a.kt'];
        assert.equal(detectChanges(git, { base: 'since', since: 'abc', head: 'HEAD' }).websiteRelevant, false);
    });

    it('since with only dependabot commits changes nothing', () => {
        const git = new FakeGit(['abc'], ['package-lock.json', 'website/package.json']);
        const changes = detectChanges(git, { base: 'since', since: 'abc', head: 'HEAD' });
        assert.deepEqual(changes, { areas: noAreas(), files: [], websiteRelevant: false });
    });

    it('since a commit missing from the checkout is everything', () => {
        const git = new FakeGit([], []);
        git.featureFiles.set('c1', ['website/a.mdx']);
        assert.deepEqual(detectChanges(git, { base: 'since', since: 'abc', head: 'HEAD' }).areas, allAreas());
        assert.deepEqual(detectChanges(git, { base: 'since', since: '', head: 'HEAD' }).areas, allAreas());
    });

    it('the author filter excludes dependabot only', () => {
        const pattern = new RegExp(nonDependabotAuthor);
        assert.ok(!pattern.test('dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>'));
        assert.ok(pattern.test('Daniel Kuschny <danielku15@coderline.net>'));
    });
});

describe('changedNpmPackages', () => {
    it('selects the published packages whose folder changed', () => {
        assert.deepEqual(
            changedNpmPackages(
                ['packages/vite/src/a.ts', 'packages/csharp/a.cs', 'packages/alphatab/src/a.ts', 'website/a.mdx'],
                published
            ),
            ['alphatab', 'vite']
        );
    });

    it('a root-level file named like a package directory is no package change', () => {
        assert.deepEqual(changedNpmPackages(['packages/alphatab'], published), []);
    });

    it('everything changed selects every published package', () => {
        assert.deepEqual(changedNpmPackages(undefined, published), published);
    });
});

describe('ciOutputs', () => {
    function outputsOf(files: string[]) {
        return ciOutputs({ areas: areasOf(files), files }, existing, published);
    }

    it('csharp-only change needs dotnet only', () => {
        const outputs = outputsOf(['packages/csharp/src/AlphaTab/a.cs']);
        assert.equal(outputs.dotnet, 'true');
        assert.equal(outputs.kotlin, 'false');
        assert.equal(outputs.web, 'false');
        assert.equal(outputs.website, 'false');
        assert.equal(outputs.npm_packages, '[]');
    });

    it('kotlin-only change needs kotlin only', () => {
        const outputs = outputsOf(['packages/kotlin/src/a.kt']);
        assert.equal(outputs.dotnet, 'false');
        assert.equal(outputs.kotlin, 'true');
        assert.equal(outputs.web, 'false');
    });

    it('core change needs every platform', () => {
        const outputs = outputsOf(['packages/alphatab/src/model/Score.ts']);
        assert.equal(outputs.core, 'true');
        assert.equal(outputs.dotnet, 'true');
        assert.equal(outputs.kotlin, 'true');
        assert.equal(outputs.web, 'true');
        assert.equal(outputs.website, 'true');
        assert.equal(outputs.npm_packages, '["alphatab"]');
    });

    it('the website follows the web areas unless the base decided it', () => {
        assert.equal(outputsOf(['packages/vite/src/a.ts']).website, 'true');
        const since = ciOutputs(
            { areas: only('webpkgs'), files: ['packages/vite/src/a.ts'], websiteRelevant: false },
            existing,
            published
        );
        assert.equal(since.website, 'false');
        assert.equal(since.web, 'true');
        assert.equal(since.npm_packages, '["vite"]');
    });

    it('nothing changed needs nothing', () => {
        const outputs = ciOutputs({ areas: noAreas(), files: [], websiteRelevant: false }, existing, published);
        for (const key of ['lint', 'web', 'website', 'dotnet', 'kotlin', 'test_web_source', 'test_web_dist']) {
            assert.equal(outputs[key], 'false', key);
        }
        assert.equal(outputs.web_source_tests, '{"include":[]}');
        assert.equal(outputs.npm_packages, '[]');
    });

    it('everything changed publishes every npm package', () => {
        const outputs = ciOutputs({ areas: allAreas() }, existing, published);
        assert.equal(outputs.npm_packages, JSON.stringify(published));
        assert.equal(outputs.lint_workspaces, existing.map(ws => `-w ${ws}`).join(' '));
    });
});

describe('lintWorkspaces', () => {
    it('core lints every existing package workspace', () => {
        assert.deepEqual(lintWorkspaces(only('core'), existing), existing);
    });

    it('website and kotlin alone need no package lint', () => {
        assert.deepEqual(lintWorkspaces(only('website', 'kotlin', 'github'), existing), []);
    });

    it('csharp lints csharp and the generator inputs', () => {
        assert.deepEqual(lintWorkspaces(only('csharp'), existing), [
            'packages/alphatab',
            'packages/csharp',
            'packages/tooling',
            'packages/transpiler'
        ]);
    });

    it('playground lints the playground and the editor packages it builds on', () => {
        assert.deepEqual(lintWorkspaces(areasOf(['packages/playground/src/a.ts']), existing), [
            'packages/alphatab',
            'packages/alphatex',
            'packages/lsp',
            'packages/monaco',
            'packages/playground',
            'packages/tooling',
            'packages/transpiler'
        ]);
    });

    it('player skips packages that do not exist yet', () => {
        const ws = lintWorkspaces(only('player'), existing);
        assert.ok(!ws.includes('packages/react'));
        assert.ok(ws.includes('packages/playground'));
        assert.ok(lintWorkspaces(only('player'), [...existing, 'packages/ui']).includes('packages/ui'));
    });
});

describe('webJobs', () => {
    const withPlayer = [...existing, 'packages/react', 'packages/ui'].sort();

    function jobsOf(files: string[]) {
        const jobs = webJobs(areasOf(files), withPlayer);
        return {
            buildWeb: jobs.buildWeb,
            buildWebsite: jobs.buildWebsite,
            sourceTests: jobs.sourceTests.map(t => t.id),
            distTests: jobs.distTests.map(t => t.id)
        };
    }

    it('core runs every leg and the website', () => {
        assert.deepEqual(jobsOf(['packages/alphatab/src/model/Score.ts']), {
            buildWeb: true,
            buildWebsite: true,
            sourceTests: ['alphatab', 'alphasynth', 'editor'],
            distTests: ['bundlers']
        });
    });

    it('web packages run every leg but alphaSynth and the website', () => {
        assert.deepEqual(jobsOf(['packages/vite/src/a.ts']), {
            buildWeb: true,
            buildWebsite: true,
            sourceTests: ['alphatab', 'editor'],
            distTests: ['bundlers']
        });
    });

    it('ui-only change runs the editor leg and the website', () => {
        assert.deepEqual(jobsOf(['packages/ui/src/a.tsx']), {
            buildWeb: true,
            buildWebsite: true,
            sourceTests: ['editor'],
            distTests: []
        });
    });

    it('react-only change runs the editor leg and the website', () => {
        assert.deepEqual(jobsOf(['packages/react/src/a.tsx']), {
            buildWeb: true,
            buildWebsite: true,
            sourceTests: ['editor'],
            distTests: []
        });
    });

    it('playground-only change needs no web job', () => {
        assert.deepEqual(jobsOf(['packages/playground/src/a.ts']), {
            buildWeb: false,
            buildWebsite: false,
            sourceTests: [],
            distTests: []
        });
    });

    it('ui and core changes run every leg', () => {
        assert.deepEqual(jobsOf(['packages/ui/src/a.tsx', 'packages/alphatab/src/a.ts']), {
            buildWeb: true,
            buildWebsite: true,
            sourceTests: ['alphatab', 'alphasynth', 'editor'],
            distTests: ['bundlers']
        });
    });

    it('playground and website changes build the website without tests', () => {
        assert.deepEqual(jobsOf(['packages/playground/src/a.ts', 'website/docs/a.mdx']), {
            buildWeb: true,
            buildWebsite: true,
            sourceTests: [],
            distTests: []
        });
    });

    it('csharp, kotlin and github changes need no web job', () => {
        assert.deepEqual(jobsOf(['packages/csharp/a.cs', 'packages/kotlin/a.kt', '.github/scripts/a.mjs']), {
            buildWeb: false,
            buildWebsite: false,
            sourceTests: [],
            distTests: []
        });
    });

    it('the alphaSynth leg runs the alphaSynth tests', () => {
        const leg = webJobs(only('core'), existing).sourceTests.find(t => t.id === 'alphasynth')!;
        assert.equal(leg.install, '-w packages/alphatab -w packages/transpiler -w packages/tooling -w packages/alphasynth');
        assert.equal(leg.test, '-w packages/alphasynth');
    });

    it('legs carry workspace arguments for existing packages only', () => {
        const editor = webJobs(only('player'), existing).sourceTests[0];
        assert.equal(editor.name, 'Editor and Player');
        assert.equal(
            editor.install,
            '-w packages/alphatab -w packages/alphatex -w packages/transpiler -w packages/tooling ' +
                '-w packages/lsp -w packages/monaco'
        );
        assert.equal(editor.build, '');
        assert.equal(editor.test, '-w packages/lsp -w packages/monaco');
    });

    it('the alphaTab leg builds the bundler plugins it imports by package name', () => {
        const alphaTab = webJobs(only('core'), existing).sourceTests.find(t => t.id === 'alphatab')!;
        assert.equal(alphaTab.build, '-w packages/vite -w packages/webpack');
        for (const ws of ['packages/vite', 'packages/webpack']) {
            assert.ok(alphaTab.install.includes(`-w ${ws}`), ws);
        }
    });

    it('legs waiting for web-dist build nothing themselves', () => {
        for (const leg of webJobs(allAreas(), withPlayer).distTests) {
            assert.equal(leg.build, '', leg.id);
        }
    });
});

describe('isWebsiteRelevant', () => {
    it('matches website, website-consumed packages and the lockfile', () => {
        for (const f of [
            'website/docs/a.mdx',
            'packages/alphatab/src/a.ts',
            'packages/lsp/src/a.ts',
            'packages/monaco/src/a.ts',
            'packages/webpack/src/a.ts',
            'packages/react/src/a.tsx',
            'packages/ui/src/a.tsx',
            'package-lock.json'
        ]) {
            assert.ok(isWebsiteRelevant(f), f);
        }
    });

    it('ignores other packages and root files', () => {
        for (const f of ['packages/csharp/src/a.cs', 'packages/kotlin/a.kt', 'README.md', 'package.json']) {
            assert.ok(!isWebsiteRelevant(f), f);
        }
    });
});

it('area names are unique', () => {
    assert.equal(new Set(areaNames).size, areaNames.length);
});
