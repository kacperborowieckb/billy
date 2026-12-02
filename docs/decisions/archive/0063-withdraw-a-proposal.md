# 0063: Billy withdraws an open Proposal

Status: superseded by [0083](../0083-proposals-and-choices.md)

Date: 2026-11-30

Issue [#399](https://github.com/kacperborowieckb/billy/issues/399), spec [#392](https://github.com/kacperborowieckb/billy/issues/392). This record extends [0027](../0027-actions-and-approval.md), [0052](0052-proposals.md), and [0058](0058-choice-proposals.md). All rules of those records stay in force.

## Decision

- **The tool.** `withdraw_proposal` takes the id of one Pending Approval. It is in an Owner message Turn and in the reply Turn after an answer.
- **What it can withdraw.** A `pending`, unexpired Proposal: one with Choices, or the one MCP write that a Side Session run sent. It cannot withdraw an Approval of the gate or a Server Question. A gate Approval that the reply Turn makes after a Side Session Proposal keeps the origin of that run, and it is not a Proposal, because another Turn drafted it.
- **Risk Class `read`.** A withdrawal runs nothing, changes no Owner data, and sends no data to an outside destination. So it needs no tap and no review, also in an `untrusted` Turn.
- **One of two.** A tap and a withdrawal both move the row only from `pending`. Exactly one of them wins. A withdrawal that loses changes nothing, and the model gets the reason that code writes.
- **Records.** Code writes the Journal Entry `ApprovalWithdrawn` with the Event of the Turn, in the transaction of the state change. The Conversation gets the Approval line after the stored form of that Turn, so the request prefix stays append-only. A withdrawal records no Outcome.
- **Message.** After the model run, and before Delivery, code edits the message: it shows `Withdrawn` and has no buttons. A Turn that resumes after a reset with no model step left edits it too. A later tap gets the notice `This was withdrawn`, and code edits the message again.
- **Text answer.** A text message never runs a Proposal. The open Approvals section of the Turn Context Block marks each Proposal. It tells the model to do what the Owner asked in words with its own tool, also in a message that starts with yes, and then to withdraw the Proposal. A bare yes still gets the request to tap.

## Why

An Owner who answers in text wants something else than a tap, or a part of the offer. The old button must not stay open, because a later tap would run what the Owner did not want. Only the model knows that a message answers an offer. Code limits what the model can close to its own offers, and closing an offer is the safe direction.

## Rejected options

- **Risk Class `change`.** In an `untrusted` Turn, Auto-review could answer `ask`, and a withdrawal would then wait for a tap.
- **Code withdraws on each text message.** Most messages do not answer the offer.
- **Editing the message inside the tool.** A Channel call would run in the storage transaction of the tool call.
- **Writing the Conversation line at the withdrawal.** The line would sit before the input of the running Turn, and the next request would not keep the prefix of the one before.

## Rollback

A version before this record cannot read a Journal that holds `ApprovalWithdrawn`: it fails where it reads the Journal Entries of that Event. A rollback is safe only before the first withdrawal.

## Revisit if

- A real model run shows that the model withdraws a Proposal that the Owner still wants, or leaves one open after a text answer.
