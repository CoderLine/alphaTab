// Central configuration for the contribution-triage workflows.
//
// Consumed by:
//   * .github/scripts/triage.mjs             (event-triggered rule check)
//   * .github/scripts/close-unaddressed.mjs  (scheduled auto-close)
//
// Edit here to change the deadline, label metadata, the template registry,
// or the close-message texts. Rule detection lives in triage.mjs; the warning-comment framing
// lives there too.

// ── Timing ───────────────────────────────────────────────────────────────
export const gracePeriodDays = 7;

// ── Labels ───────────────────────────────────────────────────────────────
// Keys are JS names (camelCase). Values are the actual GitHub label names
// (kebab-case). Labels are auto-created on demand.
export const labels = {
    needsUpdates: 'state-needs-updates',
    rulesNotFollowed: 'state-rules-not-followed',
    aiAuthored: 'ai-authored',
    bypassAutoClose: 'do-not-auto-close'
};

// Colors and descriptions used when a managed label needs to be created.
// `bypassAutoClose` is intentionally omitted — the maintainer creates it
// manually when they want to exempt a specific submission.
export const labelDefs = {
    [labels.needsUpdates]: {
        color: 'fbca04',
        description: 'Author needs to update the description or sign the CLA to match the contribution rules.'
    },
    [labels.rulesNotFollowed]: {
        color: 'f9d0c4',
        description: 'Closed because the contribution rules were not followed.'
    },
    [labels.aiAuthored]: {
        color: 'c5def5',
        description: 'Contribution was drafted with help of an AI agent.'
    }
};

// ── Contributor license agreement ────────────────────────────────────────
// CLA.md at the repository root declares `Revision: <n>`. A signature is a PR
// comment with the phrase below; it is recorded in `signaturesPath` on the
// orphan branch `signaturesBranch` (see cla.mjs).
export const cla = {
    file: 'CLA.md',
    revisionPattern: /^Revision:\s*(\d+)\s*$/m,
    statusContext: 'CLA',
    signaturesBranch: 'cla-signatures',
    signaturesPath: 'signatures.json',
    maxWriteAttempts: 5,
    violationId: 'cla-not-signed',
    signPhrase: revision =>
        `I have read CLA.md revision ${revision}, I agree to it, and I am a human who is responsible for this contribution.`,
    // Point 1 of CLA.md grants the license for past contributions too.
    earlierSignerNote: (login, signedRevision, revision) =>
        `@${login}: you signed revision ${signedRevision} before. Signing revision ${revision} also covers your earlier contributions to alphaTab (see point 1 of the CLA).`
};

// ── Description-rule exemptions ──────────────────────────────────────────
// Submissions from these skip the description rules (not the CLA). Explicit
// bot allowlist, NOT a blanket `user.type == 'Bot'` check: AI agents acting
// as GitHub Apps (e.g. Devin) are also type 'Bot' and must go through triage.
export const descriptionExemptAssociations = ['OWNER', 'COLLABORATOR', 'MEMBER'];
export const descriptionExemptLogins = ['dependabot[bot]', 'renovate[bot]', 'github-actions[bot]'];

// ── Detection ────────────────────────────────────────────────────────────
// AI-authored disclosure marker (see AGENTS.md). Rule detection patterns
// live next to their rules in triage.mjs.
export const aiDisclosureToken = 'alphatab-ai-authored-v1';

// Issue forms in .github/ISSUE_TEMPLATE. triage.mjs reads the section
// headers from each form at runtime; `name` must equal the form's `name:`.
// `purpose` completes "use <name> (<purpose>)" in the no-template message.
export const issueTemplates = [
    {
        id: 'bug',
        name: '🕷️ Bug Report',
        file: 'bug_report_form.yml',
        purpose: 'alphaTab behaves wrong'
    },
    {
        id: 'docs',
        name: '📖 Documentation / Website',
        file: 'docs_report_form.yml',
        purpose: 'the docs or site are wrong'
    }
];

// The `### ` section headers of .github/pull_request_template.md, which the
// triage job does not check out. triage.test.mjs keeps the two in sync.
export const pullRequestHeaders = ['Issues', 'Proposed changes', 'Checklist', 'AI authorship disclosure'];

// Pull requests that only touch these paths need no linked issue.
export const docsOnlyPathPrefixes = ['website/docs/', 'website/static/'];

// ── Close messages ───────────────────────────────────────────────────────
// Posted when the grace period expires without an update. The warning
// comment posted at triage time is composed in triage.mjs so it can list
// the specific violations; `reasons` says which of them were still open.

/**
 * @param {boolean} isPr
 * @param {{ description: boolean, cla: boolean }} reasons
 */
export function closeMessage(isPr, { description, cla: claOpen }) {
    const kind = isPr ? 'pull request' : 'issue';
    const unmet = [description && "the description wasn't updated", claOpen && "the contributor license agreement wasn't signed"]
        .filter(Boolean)
        .join(' and ');
    const fix = [description && 'updating the description', claOpen && 'signing the CLA'].filter(Boolean).join(' and ');
    return `Closing automatically — ${unmet} within the ${gracePeriodDays}-day grace period, so \`${labels.rulesNotFollowed}\` is applied and this ${kind} is closed.

The earlier bot comment lists what needs fixing. Reopen any time by ${fix}.`;
}
