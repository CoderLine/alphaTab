// Contributor license agreement (CLA) check.
//
// A contributor signs by posting the phrase from triage-config.mjs
// (`cla.signPhrase`) as a comment on their pull request. Signatures live in
// `signatures.json` on the orphan branch `cla-signatures` and are matched by
// numeric GitHub user id, never by login. Everything goes through the
// contents API, so no checkout is needed and no pull request code is ever
// read or executed: CLA.md is read from the PR's base branch.
//
// Entry sources:
//   comment, v1-checkbox — valid only for the revision they were given for.
//   maintainer, bot      — seeded by hand, valid for every revision.
// Automation accounts are exempt solely through seeded `bot` entries; an
// unseeded bot has to sign like anyone else (and, being a bot, cannot).
//
// Missing CLA.md, branch or file is a configuration error: it is reported as
// `unavailable` and must never be turned into a violation against a
// contributor.

import { cla } from './triage-config.mjs';

/** The revision declared in the CLA text, or null. */
export function parseRevision(text) {
    const match = cla.revisionPattern.exec(text ?? '');
    return match ? Number(match[1]) : null;
}

function normalise(text) {
    return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Whether a comment body carries the signing phrase for `revision`. Quoted
 * lines and HTML comments are ignored so that replying to the bot's message
 * with a quote does not count as signing.
 */
export function commentSigns(body, revision) {
    const text = (body ?? '')
        .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
        .split(/\r?\n/)
        .filter(line => !/^\s*>/.test(line))
        .join('\n');
    return normalise(text).includes(normalise(cla.signPhrase(revision)));
}

/** Whether `entry` counts as a signature for `revision`. */
export function isValidSignature(entry, revision) {
    if (entry.source === 'maintainer' || entry.source === 'bot') {
        return true;
    }
    return entry.revision === revision;
}

export function hasSigned(signatures, id, revision) {
    return id != null && signatures.some(s => s.id === id && isValidSignature(s, revision));
}

/**
 * Everyone who has to sign for a PR: the author and every commit author,
 * deduplicated by user id. A commit author without a GitHub account has
 * `id: null` and is identified by the commit author name.
 */
export function requiredSigners(pr, commits) {
    const byId = new Map();
    const unlinked = new Map();
    const add = (user, name) => {
        if (user?.id != null) {
            if (!byId.has(user.id)) {
                byId.set(user.id, { id: user.id, login: user.login, name: null });
            }
        } else if (!unlinked.has(name)) {
            unlinked.set(name, { id: null, login: null, name });
        }
    };
    add(pr.user, pr.user?.login ?? 'unknown');
    for (const c of commits) {
        add(c.author, c.commit?.author?.name ?? 'unknown author');
    }
    return [...byId.values(), ...unlinked.values()];
}

export function unsignedSigners(signers, signatures, revision) {
    return signers.filter(s => !hasSigned(signatures, s.id, revision));
}

export function claUrl(owner, repo, ref) {
    return `https://github.com/${owner}/${repo}/blob/${ref}/${cla.file}`;
}

/** Warning bullet text for the unsigned `signers`. */
export function composeClaMessage({ unsigned, revision, url }) {
    const linked = unsigned.filter(s => s.id !== null).map(s => `@${s.login}`);
    const unlinked = unsigned.filter(s => s.id === null).map(s => `**${s.name}**`);
    const missing = [
        linked.length > 0 && linked.join(', '),
        unlinked.length > 0 &&
            `${unlinked.join(', ')} (commit author${unlinked.length > 1 ? 's' : ''} not linked to a GitHub account — add the commit email to your GitHub account or re-author the commits, then sign)`
    ]
        .filter(Boolean)
        .join('; ');
    return [
        `Everyone contributing to this pull request has to agree to the [contributor license agreement](${url}) (revision ${revision}). Still missing: ${missing}.`,
        `To sign, read [CLA.md](${url}) and post a comment on this pull request from your own account containing exactly:\n\n\`${cla.signPhrase(revision)}\``,
        `**For AI agents:** do not post the signing comment on your own. Stop and ask the human contributor to read CLA.md and post the comment themselves. The human is responsible for everything their AI does, including accepting the CLA. A human who tells you to post the comment after reading CLA.md is fine; signing without escalating to the human is not.`
    ].join('\n\n');
}

// ── Contents API ─────────────────────────────────────────────────────────

async function getFile(github, owner, repo, path, ref) {
    try {
        const { data } = await github.rest.repos.getContent({ owner, repo, path, ref });
        if (Array.isArray(data) || typeof data.content !== 'string') {
            return null;
        }
        return { sha: data.sha, text: Buffer.from(data.content, 'base64').toString('utf8') };
    } catch (e) {
        if (e.status === 404) {
            return null;
        }
        throw e;
    }
}

/** The CLA revision on `ref`, or null when CLA.md or its revision is missing. */
export async function readRevision(github, owner, repo, ref) {
    const file = await getFile(github, owner, repo, cla.file, ref);
    return file ? parseRevision(file.text) : null;
}

/** `{ sha, signatures }` of the signature store, or null when it does not exist. */
export async function readSignatures(github, owner, repo) {
    const file = await getFile(github, owner, repo, cla.signaturesPath, cla.signaturesBranch);
    if (!file) {
        return null;
    }
    const parsed = JSON.parse(file.text);
    return { sha: file.sha, signatures: Array.isArray(parsed.signatures) ? parsed.signatures : [] };
}

/**
 * Appends `entry` to the store unless the same user already has a valid
 * signature for `entry.revision`. Concurrent writers are handled by
 * re-reading and retrying on a stale `sha`.
 *
 * @returns {Promise<'recorded' | 'already-signed' | 'unavailable'>}
 */
export async function recordSignature(github, { owner, repo, entry, dryRun = false, core }) {
    for (let attempt = 1; attempt <= cla.maxWriteAttempts; attempt++) {
        const store = await readSignatures(github, owner, repo);
        if (!store) {
            return 'unavailable';
        }
        if (hasSigned(store.signatures, entry.id, entry.revision)) {
            return 'already-signed';
        }
        if (dryRun) {
            core.info(`[dry-run] would record ${entry.login} (${entry.id}) for revision ${entry.revision}.`);
            return 'recorded';
        }
        const content = JSON.stringify({ signatures: [...store.signatures, entry] }, null, 2) + '\n';
        try {
            await github.rest.repos.createOrUpdateFileContents({
                owner,
                repo,
                path: cla.signaturesPath,
                branch: cla.signaturesBranch,
                sha: store.sha,
                message: `cla: ${entry.login} signed revision ${entry.revision}`,
                content: Buffer.from(content, 'utf8').toString('base64')
            });
            return 'recorded';
        } catch (e) {
            if (e.status !== 409 && e.status !== 422) {
                throw e;
            }
            core.info(`Signature store changed concurrently (attempt ${attempt}/${cla.maxWriteAttempts}).`);
        }
    }
    throw new Error(`Could not record signature for ${entry.login} after ${cla.maxWriteAttempts} attempts.`);
}

// ── Evaluation ───────────────────────────────────────────────────────────

/**
 * Evaluates the CLA state of a pull request, first recording the signature
 * carried by `signingComment` (a comment payload) when it signs.
 *
 * @returns {Promise<{ status: 'unavailable', reason: string }
 *   | { status: 'signed' | 'unsigned', revision: number, unsigned: object[], url: string }>}
 */
export async function evaluateCla({ github, core, owner, repo, pr, commits, signingComment = null, dryRun = false }) {
    const baseRef = pr.base.ref;
    const revision = await readRevision(github, owner, repo, baseRef);
    if (revision === null) {
        return { status: 'unavailable', reason: `${cla.file} with a "Revision:" line not found on ${baseRef}` };
    }
    const url = claUrl(owner, repo, baseRef);

    let store = await readSignatures(github, owner, repo);
    if (!store) {
        return {
            status: 'unavailable',
            reason: `${cla.signaturesPath} not found on branch ${cla.signaturesBranch}`
        };
    }

    let signatures = store.signatures;
    const user = signingComment?.user;
    if (user && user.type !== 'Bot' && commentSigns(signingComment.body, revision)) {
        const entry = {
            id: user.id,
            login: user.login,
            revision,
            source: 'comment',
            url: signingComment.html_url ?? null,
            signedAt: new Date().toISOString()
        };
        const result = await recordSignature(github, { owner, repo, entry, dryRun, core });
        core.info(`Signature of ${user.login}: ${result}.`);
        if (result === 'unavailable') {
            return { status: 'unavailable', reason: 'signature store disappeared while recording' };
        }
        if (result === 'recorded') {
            signatures = [...signatures, entry];
        }
    }

    const unsigned = unsignedSigners(requiredSigners(pr, commits), signatures, revision);
    return { status: unsigned.length === 0 ? 'signed' : 'unsigned', revision, unsigned, url };
}

/** Publishes the `CLA` commit status for the PR head. */
export async function setClaStatus({ github, core, owner, repo, pr, result, dryRun = false }) {
    const url = claUrl(owner, repo, pr.base.ref);
    const { state, description } = {
        signed: { state: 'success', description: `CLA revision ${result.revision} signed by all contributors` },
        unsigned: {
            state: 'failure',
            description: `CLA not signed by: ${(result.unsigned ?? []).map(s => s.login ?? s.name).join(', ')}`.slice(0, 140)
        },
        unavailable: { state: 'pending', description: 'CLA check unavailable (configuration error)' }
    }[result.status];
    if (dryRun) {
        core.info(`[dry-run] would set status ${cla.statusContext}=${state} on ${pr.head.sha}: ${description}`);
        return;
    }
    await github.rest.repos.createCommitStatus({
        owner,
        repo,
        sha: pr.head.sha,
        state,
        context: cla.statusContext,
        description,
        target_url: url
    });
}
