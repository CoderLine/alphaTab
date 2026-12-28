import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import {
    commentSigns,
    composeClaMessage,
    evaluateCla,
    hasSigned,
    parseRevision,
    recordSignature,
    requiredSigners,
    setClaStatus,
    unsignedSigners
} from './cla.mjs';
import triage, { closeReasons } from './triage.mjs';
import { closeMessage, cla, labels } from './triage-config.mjs';

const owner = 'CoderLine';
const repo = 'alphaTab';
const b64 = text => Buffer.from(text, 'utf8').toString('base64');

const maintainer = { id: 1, login: 'maint', revision: null, source: 'maintainer', url: null, signedAt: 'x' };
const bot = { id: 2, login: 'dependabot[bot]', revision: null, source: 'bot', url: null, signedAt: 'x' };
const alice = (revision = 1) => ({ id: 10, login: 'alice', revision, source: 'comment', url: null, signedAt: 'x' });
const baseSha = '0123456789abcdef0123456789abcdef01234567';
const permalink = `https://github.com/CoderLine/alphaTab/blob/${baseSha}/CLA.md`;

function fakeCore() {
    const infos = [];
    const raw = [];
    const summary = {
        addHeading: () => summary,
        addRaw: text => {
            raw.push(text);
            return summary;
        },
        write: async () => {}
    };
    return {
        infos,
        info: m => infos.push(m),
        warning: m => infos.push(m),
        summary,
        violations: () => {
            const line = raw.join('').match(/Violations: (.*)/)[1];
            return line === 'none' ? [] : line.split(', ');
        }
    };
}

// Fake contents API backed by one in-memory store file; `conflicts` makes the
// first n writes fail with a stale-sha error after a concurrent writer added
// `concurrent` to the file.
function fakeGithub({ claText = '# CLA\n\nRevision: 1\n', signatures = [], hasStore = true, hasBranch = true, conflicts = 0, concurrent = null, commits = [], comments = [] } = {}) {
    let store = hasStore ? { signatures: [...signatures] } : null;
    let version = 1;
    let pendingConflicts = conflicts;
    const calls = [];
    const record = (name, result = {}) => async params => {
        calls.push({ name, params });
        return { data: result };
    };
    const list = data => Object.assign(async () => ({ data }), { data });
    return {
        calls,
        called: name => calls.filter(c => c.name === name),
        get store() {
            return store;
        },
        rest: {
            repos: {
                getContent: async params => {
                    calls.push({ name: 'getContent', params });
                    if (params.path === cla.file && params.ref === baseSha && claText !== null) {
                        return { data: { type: 'file', sha: 'c', content: b64(claText) } };
                    }
                    if (!store || params.ref !== cla.signaturesBranch) {
                        throw Object.assign(new Error('Not Found'), { status: 404 });
                    }
                    return { data: { type: 'file', sha: `v${version}`, content: b64(JSON.stringify(store)) } };
                },
                createOrUpdateFileContents: async params => {
                    calls.push({ name: 'put', params });
                    if (pendingConflicts > 0) {
                        pendingConflicts--;
                        if (concurrent && !store.signatures.some(x => x.id === concurrent.id)) {
                            store = { signatures: [...store.signatures, concurrent] };
                            version++;
                        }
                        throw Object.assign(new Error('conflict'), { status: 409 });
                    }
                    if (params.sha !== `v${version}`) {
                        throw Object.assign(new Error('stale'), { status: 422 });
                    }
                    store = JSON.parse(Buffer.from(params.content, 'base64').toString('utf8'));
                    version++;
                    return { data: {} };
                },
                createCommitStatus: record('status')
            },
            git: {
                getRef: async params => {
                    calls.push({ name: 'getRef', params });
                    if (!hasBranch || params.ref !== `heads/${pr.base.ref}`) {
                        throw Object.assign(new Error('Not Found'), { status: 404 });
                    }
                    return { data: { ref: `refs/${params.ref}`, object: { type: 'commit', sha: baseSha } } };
                }
            },
            issues: {
                createLabel: record('createLabel'),
                addLabels: record('addLabels'),
                removeLabel: record('removeLabel'),
                createComment: record('createComment'),
                updateComment: record('updateComment'),
                deleteComment: record('deleteComment'),
                listComments: list(comments)
            },
            pulls: {
                listCommits: list(commits),
                listFiles: list([{ filename: 'packages/alphatab/src/Settings.ts' }]),
                get: async params => ({ data: pr })
            }
        },
        paginate: Object.assign(async fn => fn.data, {
            async *iterator(fn) {
                yield { data: fn.data };
            }
        })
    };
}

const pr = {
    number: 5,
    state: 'open',
    body: '',
    labels: [],
    user: { id: 10, login: 'alice', type: 'User' },
    author_association: 'CONTRIBUTOR',
    base: { ref: 'develop' },
    head: { sha: 'abc' }
};

const commit = (author, name = 'N') => ({ author, commit: { author: { name }, message: 'fix' } });

describe('revision and phrase', () => {
    it('parses the revision line', () => {
        assert.equal(parseRevision('# CLA\n\nRevision: 3\n'), 3);
        assert.equal(parseRevision('Revision:  12  \r\nx'), 12);
        assert.equal(parseRevision('no revision'), null);
        assert.equal(parseRevision('see Revision: 2 in text'), null);
    });

    it('accepts the phrase with odd whitespace and case', () => {
        const phrase = cla.signPhrase(2);
        assert.ok(commentSigns(phrase, 2));
        assert.ok(commentSigns(`Hi\n\n${phrase.toUpperCase().replaceAll(' ', '  ')}\nthanks`, 2));
        assert.ok(commentSigns(phrase.replace('CLA.md revision', 'CLA.md\nrevision'), 2));
    });

    it('rejects other revisions, partial phrases and quotes', () => {
        const phrase = cla.signPhrase(1);
        assert.ok(!commentSigns(phrase, 2));
        assert.ok(!commentSigns(cla.signPhrase(12), 1));
        assert.ok(!commentSigns('I have read CLA.md revision 1', 1));
        assert.ok(!commentSigns(`> ${phrase}`, 1));
        assert.ok(!commentSigns(`<!-- ${phrase} -->`, 1));
        assert.ok(!commentSigns(null, 1));
    });
});

describe('signature lookup', () => {
    it('matches by id, not login', () => {
        assert.ok(hasSigned([alice()], 10, 1));
        assert.ok(!hasSigned([alice()], 11, 1));
        assert.ok(!hasSigned([{ ...alice(), login: 'other' }], 99, 1));
        assert.ok(!hasSigned([alice()], null, 1));
    });

    it('limits comment signatures to their revision', () => {
        assert.ok(!hasSigned([alice(1)], 10, 2));
        assert.ok(hasSigned([alice(1), alice(2)], 10, 2));
        assert.ok(!hasSigned([{ ...alice(), source: 'v1-checkbox', revision: 1 }], 10, 2));
        assert.ok(hasSigned([{ ...alice(), source: 'v1-checkbox', revision: 1 }], 10, 1));
    });

    it('treats seeded maintainer and bot entries as valid for every revision', () => {
        assert.ok(hasSigned([maintainer, bot], 1, 7));
        assert.ok(hasSigned([maintainer, bot], 2, 7));
    });
});

describe('who must sign', () => {
    it('collects the author and commit authors without duplicates', () => {
        const signers = requiredSigners(pr, [
            commit({ id: 10, login: 'alice' }),
            commit({ id: 11, login: 'bob' }),
            commit({ id: 11, login: 'bob' })
        ]);
        assert.deepEqual(signers.map(s => s.id), [10, 11]);
    });

    it('names commit authors without an account and counts them unsigned', () => {
        const signers = requiredSigners(pr, [commit(null, 'Jane Doe'), commit(null, 'Jane Doe')]);
        assert.deepEqual(signers.map(s => s.name), [null, 'Jane Doe']);
        const unsigned = unsignedSigners(signers, [alice()], 1);
        assert.deepEqual(unsigned.map(s => s.name), ['Jane Doe']);
        assert.match(composeClaMessage({ unsigned, revision: 1, url: 'u' }), /\*\*Jane Doe\*\*/);
    });

    it('does not exempt bots without a seeded entry', () => {
        const botPr = { ...pr, user: { id: 3, login: 'devin[bot]', type: 'Bot' } };
        const signers = requiredSigners(botPr, []);
        assert.equal(unsignedSigners(signers, [bot], 1).length, 1);
        assert.equal(unsignedSigners(requiredSigners({ ...pr, user: { id: 2, login: 'dependabot[bot]' } }, []), [bot], 1).length, 0);
    });
});

describe('message', () => {
    const unsigned = [{ id: 10, login: 'alice', name: null }];
    const message = composeClaMessage({ unsigned, revision: 4, url: 'https://x/CLA.md' });

    it('shows the exact phrase and the CLA link', () => {
        assert.ok(message.includes(`\`${cla.signPhrase(4)}\``));
        assert.ok(message.includes('https://x/CLA.md'));
        assert.match(message, /@alice/);
    });

    it('addresses AI agents', () => {
        assert.match(message, /\*\*For AI agents:\*\* do not post the signing comment on your own/);
        assert.match(message, /ask the human contributor/);
    });

    it('has no earlier-signer note when nobody signed before', () => {
        const fresh = unsignedSigners([{ id: 10, login: 'alice', name: null }], [maintainer], 4);
        assert.equal(fresh[0].signedBefore, null);
        assert.equal(composeClaMessage({ unsigned: fresh, revision: 4, url: 'https://x/CLA.md' }), message);
        assert.doesNotMatch(message, /signed revision/);
    });

    it('notes an earlier signature only for the people who have one', () => {
        const signers = [
            { id: 10, login: 'alice', name: null },
            { id: 11, login: 'bob', name: null },
            { id: 12, login: 'carol', name: null },
            { id: null, login: null, name: 'Jane Doe' }
        ];
        const signatures = [
            alice(1),
            { ...alice(1), id: 11, login: 'bob', source: 'v1-checkbox' },
            { ...alice(2), id: 11, login: 'bob' },
            { ...alice(5), id: 12, login: 'carol' }
        ];
        const unsigned = unsignedSigners(signers, signatures, 3);
        assert.deepEqual(unsigned.map(s => s.signedBefore), [1, 2, null, null]);
        const text = composeClaMessage({ unsigned, revision: 3, url: 'u' });
        assert.ok(text.includes(cla.earlierSignerNote('alice', 1, 3)));
        assert.ok(text.includes(cla.earlierSignerNote('bob', 2, 3)));
        assert.match(text, /@alice: you signed revision 1 before\. Signing revision 3 also covers your earlier contributions to alphaTab \(see point 1 of the CLA\)\./);
        assert.doesNotMatch(text, /Jane Doe: you signed|carol: you signed/);
        assert.equal(text.match(/you signed revision/g).length, 2);
    });
});

describe('recordSignature', () => {
    const entry = alice();

    it('appends a new entry once', async () => {
        const github = fakeGithub({ signatures: [maintainer] });
        const core = fakeCore();
        assert.equal(await recordSignature(github, { owner, repo, entry, core }), 'recorded');
        assert.equal(await recordSignature(github, { owner, repo, entry, core }), 'already-signed');
        assert.deepEqual(github.store.signatures.map(s => s.id), [1, 10]);
        assert.equal(github.called('put').length, 1);
        assert.equal(github.called('put')[0].params.branch, cla.signaturesBranch);
    });

    it('re-reads and retries after a conflict without losing the concurrent entry', async () => {
        const github = fakeGithub({ conflicts: 2, concurrent: { ...alice(), id: 11, login: 'bob' } });
        assert.equal(await recordSignature(github, { owner, repo, entry, core: fakeCore() }), 'recorded');
        assert.deepEqual(github.store.signatures.map(s => s.id), [11, 10]);
        assert.equal(github.called('put').length, 3);
    });

    it('gives up after the bounded attempts', async () => {
        const github = fakeGithub({ conflicts: 99 });
        await assert.rejects(recordSignature(github, { owner, repo, entry, core: fakeCore() }), /after 5 attempts/);
        assert.equal(github.called('put').length, cla.maxWriteAttempts);
    });

    it('does not write in a dry run', async () => {
        const github = fakeGithub();
        assert.equal(await recordSignature(github, { owner, repo, entry, core: fakeCore(), dryRun: true }), 'recorded');
        assert.equal(github.called('put').length, 0);
    });

    it('reports a missing store', async () => {
        const github = fakeGithub({ hasStore: false });
        assert.equal(await recordSignature(github, { owner, repo, entry, core: fakeCore() }), 'unavailable');
    });
});

describe('evaluateCla', () => {
    const run = (github, extra = {}) =>
        evaluateCla({ github, core: fakeCore(), owner, repo, pr, commits: [], ...extra });

    it('flags an unsigned author', async () => {
        const result = await run(fakeGithub({ signatures: [maintainer] }));
        assert.equal(result.status, 'unsigned');
        assert.deepEqual(result.unsigned.map(s => s.login), ['alice']);
    });

    it('is satisfied by a signature of the current revision', async () => {
        assert.equal((await run(fakeGithub({ signatures: [alice(1)] }))).status, 'signed');
    });

    it('asks again after a revision bump', async () => {
        const github = fakeGithub({ claText: 'Revision: 2\n', signatures: [alice(1)] });
        assert.equal((await run(github)).status, 'unsigned');
    });

    it('records the signing comment and counts it', async () => {
        const github = fakeGithub();
        const comment = { body: cla.signPhrase(1), user: { id: 10, login: 'alice', type: 'User' }, html_url: 'c' };
        const result = await run(github, { signingComment: comment });
        assert.equal(result.status, 'signed');
        assert.equal(github.store.signatures[0].source, 'comment');
        assert.equal(github.store.signatures[0].url, 'c');
    });

    it('ignores signing comments from bots and from other revisions', async () => {
        const github = fakeGithub();
        const botComment = { body: cla.signPhrase(1), user: { id: 10, login: 'alice', type: 'Bot' } };
        assert.equal((await run(github, { signingComment: botComment })).status, 'unsigned');
        const old = { body: cla.signPhrase(2), user: { id: 10, login: 'alice', type: 'User' } };
        assert.equal((await run(github, { signingComment: old })).status, 'unsigned');
        assert.equal(github.called('put').length, 0);
    });

    it('does not let a comment sign for somebody else', async () => {
        const github = fakeGithub();
        const comment = { body: cla.signPhrase(1), user: { id: 11, login: 'bob', type: 'User' } };
        assert.equal((await run(github, { signingComment: comment })).status, 'unsigned');
    });

    it('is unavailable without base branch, CLA.md, revision or store', async () => {
        assert.equal((await run(fakeGithub({ hasBranch: false }))).status, 'unavailable');
        assert.equal((await run(fakeGithub({ claText: null }))).status, 'unavailable');
        assert.equal((await run(fakeGithub({ claText: 'no revision' }))).status, 'unavailable');
        assert.equal((await run(fakeGithub({ hasStore: false }))).status, 'unavailable');
    });

    it('reads CLA.md at the resolved base head and links that commit', async () => {
        const github = fakeGithub({ signatures: [maintainer] });
        const result = await run(github);
        assert.equal(result.url, permalink);
        assert.deepEqual(github.called('getRef').map(c => c.params.ref), ['heads/develop']);
        const claReads = github.called('getContent').filter(c => c.params.path === cla.file);
        assert.deepEqual(claReads.map(c => c.params.ref), [baseSha]);
        assert.ok(composeClaMessage(result).includes(`[CLA.md](${permalink})`));
        assert.doesNotMatch(composeClaMessage(result), /blob\/develop\//);
    });

    it('reads CLA.md from the default branch when the PR targets another branch', async () => {
        const github = fakeGithub({ signatures: [maintainer] });
        const toMain = { ...pr, base: { ref: 'main', repo: { default_branch: 'develop' } } };
        const result = await run(github, { pr: toMain });
        assert.equal(result.status, 'unsigned');
        assert.deepEqual(github.called('getRef').map(c => c.params.ref), ['heads/develop']);
    });

    it('marks who signed an earlier revision after a revision bump', async () => {
        const github = fakeGithub({ claText: 'Revision: 2\n', signatures: [alice(1)] });
        const result = await run(github);
        assert.equal(result.unsigned[0].signedBefore, 1);
        assert.ok(composeClaMessage(result).includes(cla.earlierSignerNote('alice', 1, 2)));
    });
});

describe('status', () => {
    const status = async (result, dryRun = false) => {
        const github = fakeGithub();
        await setClaStatus({ github, core: fakeCore(), owner, repo, pr, result, dryRun });
        return github.called('status')[0]?.params;
    };

    it('reports success, failure and pending on the head sha', async () => {
        const ok = await status({ status: 'signed', revision: 1, url: permalink });
        assert.equal(ok.state, 'success');
        assert.equal(ok.context, 'CLA');
        assert.equal(ok.sha, 'abc');
        assert.equal(ok.target_url, permalink);
        const failed = await status({ status: 'unsigned', unsigned: [{ login: 'alice' }], url: permalink });
        assert.equal(failed.state, 'failure');
        assert.equal(failed.target_url, permalink);
        const pending = await status({ status: 'unavailable', reason: 'x' });
        assert.equal(pending.state, 'pending');
        assert.ok(!('target_url' in pending));
    });

    it('does not write in a dry run', async () => {
        assert.equal(await status({ status: 'signed', revision: 1 }, true), undefined);
    });
});

describe('triage integration', () => {
    const template = readFile(new URL('../.github/pull_request_template.md', import.meta.url), 'utf8');
    const prBody = async () => (await template).replace('Fixes #', 'Fixes #123');

    async function runTriage(github, { target = pr, comment, dryRun = false } = {}) {
        const core = fakeCore();
        const payload = comment
            ? { issue: { number: target.number, pull_request: {} }, comment }
            : { pull_request: { ...target, body: await prBody() } };
        await triage({ github, core, dryRun, context: { repo: { owner, repo }, payload } });
        return core;
    }

    it('labels and warns an unsigned PR, with status', async () => {
        const github = fakeGithub({ signatures: [maintainer] });
        const core = await runTriage(github);
        assert.deepEqual(core.violations(), ['cla-not-signed']);
        assert.deepEqual(github.called('addLabels').flatMap(c => c.params.labels), [labels.needsUpdates]);
        const body = github.called('createComment')[0].params.body;
        assert.match(body, /<!-- triage-violations: cla-not-signed -->/);
        assert.match(body, /For AI agents/);
        assert.ok(body.includes(`(${permalink})`));
        assert.doesNotMatch(body, /you signed revision/);
        assert.equal(github.called('status')[0].params.state, 'failure');
        assert.equal(github.called('status')[0].params.target_url, permalink);
    });

    it('tells an earlier signer that the new revision covers their past contributions', async () => {
        const github = fakeGithub({ claText: 'Revision: 2\n', signatures: [{ ...alice(1), source: 'v1-checkbox' }] });
        await runTriage(github);
        const body = github.called('createComment')[0].params.body;
        assert.ok(body.includes(cla.earlierSignerNote('alice', 1, 2)));
        assert.equal(github.called('status')[0].params.target_url, permalink);
    });

    it('clears label and warning once the signing comment arrives', async () => {
        const prior = { id: 77, body: '<!-- triage-bot -->\n<!-- triage-violations: cla-not-signed -->\nold' };
        const github = fakeGithub({ comments: [prior] });
        const labelled = { ...pr, body: await prBody(), labels: [{ name: labels.needsUpdates }] };
        github.rest.pulls.get = async () => ({ data: labelled });
        const comment = { body: cla.signPhrase(1), user: { id: 10, login: 'alice', type: 'User' } };
        const core = await runTriage(github, { target: labelled, comment });
        assert.deepEqual(core.violations(), []);
        assert.deepEqual(github.called('removeLabel').map(c => c.params.name), [labels.needsUpdates]);
        assert.equal(github.called('deleteComment').length, 1);
        assert.equal(github.called('status')[0].params.state, 'success');
    });

    it('keeps the label while a description violation remains after signing', async () => {
        const github = fakeGithub({ signatures: [alice()] });
        const labelled = { ...pr, body: 'Fixed a typo.', labels: [{ name: labels.needsUpdates }] };
        github.rest.pulls.get = async () => ({ data: labelled });
        const core = await runTriage(github, {
            target: labelled,
            comment: { body: 'hi', user: { id: 10, login: 'alice', type: 'User' } }
        });
        assert.ok(core.violations().includes('pr-template-incomplete'));
        assert.equal(github.called('removeLabel').length, 0);
    });

    it('still checks maintainers for the CLA but not for the description', async () => {
        const maintainerPr = { ...pr, author_association: 'OWNER', user: { id: 1, login: 'maint', type: 'User' } };
        const github = fakeGithub({ signatures: [maintainer] });
        const core = await runTriage(github, { target: { ...maintainerPr, body: 'x' } });
        assert.deepEqual(core.violations(), []);
        const unsignedOwner = { ...maintainerPr, user: { id: 5, login: 'other', type: 'User' } };
        const github2 = fakeGithub({ signatures: [maintainer] });
        assert.deepEqual((await runTriage(github2, { target: unsignedOwner })).violations(), ['cla-not-signed']);
    });

    it('does nothing to labels, comments or status when the store is missing', async () => {
        const github = fakeGithub({ hasStore: false });
        const core = await runTriage(github);
        assert.deepEqual(core.violations(), []);
        assert.equal(github.called('addLabels').length, 0);
        assert.equal(github.called('createComment').length, 0);
        assert.equal(github.called('status')[0].params.state, 'pending');
    });

    it('writes nothing in a dry run', async () => {
        const github = fakeGithub({ signatures: [maintainer] });
        const core = await runTriage(github, { dryRun: true });
        assert.deepEqual(core.violations(), ['cla-not-signed']);
        for (const name of ['addLabels', 'createComment', 'status', 'put']) {
            assert.equal(github.called(name).length, 0, name);
        }
    });

    it('covers every unsigned commit author across commits', async () => {
        const github = fakeGithub({
            signatures: [alice()],
            commits: [commit({ id: 10, login: 'alice' }), commit(null, 'Jane Doe')]
        });
        const core = await runTriage(github);
        assert.deepEqual(core.violations(), ['cla-not-signed']);
        assert.match(github.called('createComment')[0].params.body, /Jane Doe/);
    });
});

describe('close reasons', () => {
    it('reads the reasons from the warning marker', () => {
        assert.deepEqual(closeReasons('<!-- triage-violations: cla-not-signed -->'), { cla: true, description: false });
        assert.deepEqual(closeReasons('<!-- triage-violations: pr-template-incomplete,cla-not-signed -->'), {
            cla: true,
            description: true
        });
        assert.deepEqual(closeReasons('<!-- triage-bot -->'), { cla: false, description: true });
        assert.deepEqual(closeReasons(undefined), { cla: false, description: true });
    });

    it('words the close message for each reason', () => {
        assert.match(closeMessage(true, { cla: true, description: false }), /agreement wasn't signed.*signing the CLA/s);
        assert.doesNotMatch(closeMessage(true, { cla: true, description: false }), /description/);
        assert.match(closeMessage(false, { cla: false, description: true }), /description wasn't updated.*updating the description/s);
        assert.match(closeMessage(true, { cla: true, description: true }), /description wasn't updated and the contributor/);
    });
});
