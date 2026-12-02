# 0056: A Proactive Turn proposes, and a tap records an Outcome

Status: superseded by [0083](../0083-proposals-and-choices.md)

Partly superseded: [0065](0065-side-sessions-offer-choices.md) changes "Who can propose", "Outcome", and "No new Outcome": a Side Session also offers Choices with `make_proposal`, and a tap on a Choice records an Outcome.

Date: 2026-11-30

Issue [#375](https://github.com/kacperborowieckb/billy/issues/375), spec [#288](https://github.com/kacperborowieckb/billy/issues/288). This record extends [0019](../0019-proactivity.md), [0052](0052-proposals.md), and [0055](0055-auto-review-of-proposals.md).

It supersedes these rules. All other rules of the named records stay in force.

- [0052](0052-proposals.md), "Who can propose": a Proactive Turn (the Brief and a Follow-up) does not propose yet.
- [0019](../0019-proactivity.md), "Outcome rules": an Outcome is recorded once, and only a connected Owner message or the end of the response window records it.

## Decision

- **Who can propose.** All three Side Session kinds, with one mechanism: a Scheduled Task Turn of a Schedule that the Owner set, and a Proactive Turn (the Brief and a Follow-up). The gate rules of 0052 and the review rules of 0055 apply to each of them. A merged Proactive Message is one run and follows the same rules. Quiet Hours hold, fold, and merge decide before any model call, so a held run drafts its Proposals when it runs after the hold.
- **Origin.** A Proposal of a Proactive Turn stores the Event of the Proactive Message in its origin.
- **Budget.** A Proactive Message with Proposals counts as one send. The buttons add nothing.
- **Outcome.** An answer to a Proposal records an Outcome for the Proactive Message that carried it, in the transaction that records the answer: Approve is `acted`, and Reject is `replied`. The result of the approved call does not change it.
- **One change.** An Approve changes an earlier `replied`, from a connected Owner message or from a Reject, to `acted`, with a second `ProactiveMessageOutcome` Journal Entry and a second `outcome` metric for the same Event. A reader takes the newest one. Every other recorded Outcome stays.
- **No new Outcome.** A tap on an expired or answered Proposal records nothing new. A Pending Approval that the approved call or its reply Turn makes is not a Proposal. A Proposal of an Owner-set Scheduled Task has no Proactive Message, so the tap records only the Approval Journal Entries.
- **A tap proves the delivery.** After an unconfirmed send, a Proactive Message has no sent time. A tap on one of its Proposals proves that it arrived, so code then records it as sent, at the time the send started. It counts for the Budget, and it records the Outcome.
- **Outcome limits.** A message with a recorded Outcome connects no later Owner message (0019). So after a tap, a "less of this" message has no connected Proactive Message. A message that was already connected keeps its connection, but its Turn does not replace the Outcome of the tap.

## Why

The Brief and a Follow-up are the messages that start a conversation, so they need the same one-tap fix as a Scheduled Task. A tap is the clearest answer that the Owner can give to such a message, and the Outcomes let the repository owner tune which Proposals Owners accept.

## Rejected options

- **Record the Outcome from the result of the approved call.** The Outcome says what the Owner did, not what the service did.
- **Replace every recorded Outcome with the tap.** An Outcome that is recorded once stays a stable fact. Only `replied` to `acted` adds information that the spec asks for.

## Rollback

No new stored format. A version before this record reads an Outcome that a tap recorded as any other Outcome. It does not remove a Proposal of a Proactive Message that already waits: the Owner can approve it until it expires.

## Revisit if

- Owners tap and then say "less of this" often.
- A second Channel cannot prove delivery with a tap.
