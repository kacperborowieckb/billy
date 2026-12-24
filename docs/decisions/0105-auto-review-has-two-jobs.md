# 0105: Auto-review has two jobs, each with its own answer Schema

Status: accepted

Partly superseded: [0106](0106-file-intake.md): the Grant text job sees no call of a run that got `untrusted` File text, when #658 is built.

Partly superseded: [0113](0113-standing-permission-over-typed-effects.md): the Grant text job does not run in a run without Owner words (a Job Turn, a Trigger Turn, a Scheduled Task Turn, or a Stored Script run). There, a Grant covers a call only when each deciding value is one that code can check.

Partly superseded: [0127](0127-private-additions-need-no-tap.md): Auto-review has a third job, which checks that the Owner asked for a private addition.

Partly superseded: [0145](0145-an-undo-in-the-owners-own-words-needs-no-tap.md): an undo in words has the Owner tap `UnlessInOwnerWords`, not `BeforeEveryRun`. It still gets no review.

Date: 2026-12-08

Issue [#695](https://github.com/kacperborowieckb/billy/issues/695), spec [#670](https://github.com/kacperborowieckb/billy/issues/670). The current rules are in [Approvals and trust](../areas/approvals-and-trust.md#auto-review). Terms follow [CONTEXT.md](../../CONTEXT.md).

It supersedes in part:

- [0088](0088-offer-a-set-of-changes-with-one-button.md): a Proposal that holds `untrusted` data no longer gets Auto-review.
- [0102](0102-gate-decides-by-value-source.md) decision 5 and [0103](0103-no-tool-exceptions-in-the-gate.md) decision 3: no reviewer checks a Focus. Code keeps a Focus only when the Owner words hold it.
- [0104](0104-grants.md) decision 3: a Grant also covers a call whose other values are text that the model wrote, when the Grant text job allows it.

## Decision

1. **The Grant text job.** Before a Grant covers a `Lasting` call whose other `Outside` values are all text that the model wrote, the reviewer checks that the text says what the Owner asked, and nothing more. It answers `allow` or `ask`.
2. **The Lasting card job.** Before the card of a `Lasting` call that reaches the last change rule of the gate, the reviewer answers `refuse` or `ask`. Its answer Schema has no `allow`, so it never runs a call.
   - **Intended exception.** A `Lasting` call that asks by its Owner tap `BeforeEveryRun` (a destructive call of a service, an undo in words) or by the source rule gets no review. A destructive call and a call under the source rule asked with no review before this decision, and this decision keeps that. An undo in words reached the reviewer before; decision 3 moves it to its Owner tap. The card review can only refuse, so the tap stays the check of these calls. The Grant text job can still see such a call first, when a live Grant can cover it.
3. **No other use.** A Proposal, an action of a Choice, and the Focus of a follow-up get no review. An undo in words gets the Owner tap `BeforeEveryRun`, so it asks with no review.

## Why

- The reviewer had six uses and no measured quality. Two uses are easier to measure with a fixed set, and each one has one clear question.
- A Proposal and an undo in words wait for a tap anyway, so a review adds cost and a second place to steer, and no safety.
- A Focus is text that a later run reads. Code can decide it from the Owner words, so no model needs to judge it.
- A Schema for each job makes "the card job cannot run a call" a fact of the type, not a rule in the instructions.

## Consequences

- A Side Session never keeps a Focus, because it has no Owner words.
- A false `allow` of the Grant text job sends text with no card. The Outbox still gives 20 s with Undo. The real-model rate is measured in [#696](https://github.com/kacperborowieckb/billy/issues/696).
- The refusal limit no longer stops the draft of a Proposal in the step that reaches it.

## Considered options

- **Keep one question for every use.** One answer Schema would let a card review decode `allow`.
- **Keep the review of Proposals.** The tap decides a Proposal; the review only added cost.
- **Review a Focus with the Grant text question.** A Focus is not a send to an allowed target.
- **Review every `Lasting` card, also one that asks by its Owner tap or by the source rule.** It adds a card review to calls that never had one, and an undo in words would need a tool exception in the gate to skip it.

## Review when

The fixed set of [#696](https://github.com/kacperborowieckb/billy/issues/696) shows a false `allow` rate above the agreed rate, or a third job is proposed.
