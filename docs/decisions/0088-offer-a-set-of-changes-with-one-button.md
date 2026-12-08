# 0088: A set of offered changes comes with one button

Status: accepted

Partly superseded: [0105](0105-auto-review-has-two-jobs.md) removes the Auto-review of a Proposal that holds `untrusted` data.

Date: 2026-12-03

Issue [#512](https://github.com/kacperborowieckb/billy/issues/512), part of [#504](https://github.com/kacperborowieckb/billy/issues/504). The issue names the number 0085, but `main` holds 0085 and 0086, and the Batch record of the same change takes 0087, so this record takes 0088.

## Decision

- **A wider offer rule in the main Conversation.** When Billy offers a change that the Owner did not ask it to make, and the change is clear, it calls `make_proposal` in the same reply. The rule names a plan and a set of writes to a connected service as examples. It tells Billy to put all the changes of one offer in one Choice and not to ask for a typed yes.
- **Direct requests do not change.** When the Owner asks for the changes, Billy calls its own tools. The calls that wait for the Owner then form a Batch ([0087](0087-batch-one-approval-for-the-waiting-calls-of-one-run.md)).
- **Where the rule shows.** The main Conversation rules go to an Owner message Turn and to the reply Turn after an answer. The rules of a Side Session, Compaction, and the reviewer do not change.
- **Limits do not change.** One Choice holds at most 10 actions. A Proposal that holds `untrusted` data gets the Auto-review.

## Supersedes

- [0066](archive/0066-offer-rules-in-each-turn.md), "Offers in the main Conversation": the rule named only "a clear fix or a small set of fixes". It now covers a clear set of changes of any kind, in one Choice, in the same reply.

## Why

A plan in text that ends with "type yes" costs the Owner a typed answer and then a tap, because a typed yes cannot run a call. A button in the same reply costs one tap.

## Known limits

- The tests check the text of the rule in each Turn kind with a scripted model. They do not show that a real model follows the rule. On 2026-12-01 the Eval Case `proposal-offer-in-chat` passed in 12 of 30 runs with the rule of [0069](archive/0069-short-action-forms.md). This change makes no real model run. Eval Cases are on hold ([#463](https://github.com/kacperborowieckb/billy/issues/463)), and a real model run needs the approval of the repository owner ([0037](0037-agent-merge-and-automations.md)).
- The rule is short on purpose, because the system text and the tool definitions have a token budget.

## Rollback

No stored format changes. A version before this record has the earlier rule.

## Revisit if

- A real model run shows that Billy still asks for a typed yes after a plan, or makes a Proposal for a change that the Owner asked for.
