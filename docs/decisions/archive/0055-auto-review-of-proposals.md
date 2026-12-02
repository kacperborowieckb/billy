# 0055: Auto-review checks an untrusted Proposal first

Status: superseded by [0083](../0083-proposals-and-choices.md)

Partly superseded: [0061](0061-auto-review-of-choices.md) changes "Auto-review first": a Proposal that `make_proposal` makes gets one review for each action, and `refuse` removes only its Choice.

Date: 2026-11-30

Issue [#374](https://github.com/kacperborowieckb/billy/issues/374), spec [#288](https://github.com/kacperborowieckb/billy/issues/288). This record extends [0039](../0039-auto-review.md), [0040](../0040-source-connections.md), and [0052](0052-proposals.md).

It supersedes these rules. All other rules of the named records stay in force.

- [0052](0052-proposals.md), "Otherwise denied": in an `untrusted` run the gate denies a write, and Auto-review does not see it. A Turn that cannot propose keeps that rule.
- [0039](../0039-auto-review.md), "When the reviewer runs": a `needsApproval`-class call never goes to the reviewer. "Side Sessions": `allow` runs the call, and every other answer denies it. Both change for a Proposal only.
- [0040](../0040-source-connections.md): a call to a Connection that is not a source never goes to the reviewer. This changes for a Proposal only.

## Decision

- **The gate.** In a Turn that can propose, the gate asks the Owner for a write at every Trust Level. In a Turn that cannot propose, it still denies a write, with no review.
- **Auto-review first.** Before code drafts a Proposal that stores the Trust Level `untrusted`, the reviewer of 0039 checks it. This is true for every Risk Class, also `needsApproval`, and for a Connection that is not a source. A Proposal that stores `owner` gets no review.
  - `refuse`: no draft exists, the model gets the reason as the tool result, and the refusal counts against `autoReviewMaxRefusals`.
  - `ask`: code drafts the Proposal and keeps the reason of the reviewer on the Approval message. A review that code answers with `ask` (a failed, late, or invalid review, a spent budget, or no Owner message) also drafts it.
  - `allow`: code drafts the Proposal. No answer of the reviewer runs the call.
- **Where the review runs.** Code reviews a Proposal when it drafts it, with the Trust Level that the draft stores. By [0029](../0029-untrusted-tool-results.md), the gate decides a write in the same model step as the first untrusted result with the level from before that step. The draft comes after the step, so this write is `untrusted` at the draft, and the reviewer checks it too.
- **Limit.** Code checks `maxProposalsPerRun` before the review, so a call over the limit gets no review.
- **Refusal limit.** After `autoReviewMaxRefusals` refusals in one run, code reviews and drafts no later Proposal, and it sends the fixed line of 0039. A Proposal that code drafted before keeps its buttons, with that line.

## Why

A Proposal arrives unasked and looks like a recommendation of Billy, so a Proposal that text from outside planted works like phishing. The reviewer drops it before the Owner sees it. The tap of the Owner stays the one way to run the call.

## Rejected options

- **Review in the gate.** The gate decides a call before the model step has its results. A write in the first step that reads outside text would get no review, so the run would need a second review path.
- **Draft only after `allow`.** The reviewer answers `ask` for a change that the Owner did not ask for in words, which is the normal case of a Proposal.

## Rollback

No new stored format. A version before this record denies a write of an `untrusted` run. It does not remove a Proposal that already waits: the Owner can approve it until it expires.

## Revisit if

- The reviewer refuses Proposals that Owners want. A Side Session has no current Owner message, and the reviewer does not get the stored prompt ([#386](https://github.com/kacperborowieckb/billy/issues/386)). No real model run measured its answers for a Proposal.
