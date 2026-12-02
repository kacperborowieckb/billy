# 0066: Each Turn kind gets the rules for an offer

Status: superseded by [0083](../0083-proposals-and-choices.md)

Partly superseded: [0075](../0075-write-classes.md) changes "Denied change": an `untrusted` Side Session runs an undoable local change, and the reason of a denied change says so.

Date: 2026-11-30

Issue [#403](https://github.com/kacperborowieckb/billy/issues/403), spec [#392](https://github.com/kacperborowieckb/billy/issues/392). This record extends [0052](0052-proposals.md), [0063](0063-withdraw-a-proposal.md), and [0065](0065-side-sessions-offer-choices.md).

It supersedes these rules. All other rules of the named records stay in force.

- [0019](../0019-proactivity.md), "Which scope": the agent asks one short question whether to cover the whole kind. The agent now offers the whole kind with a button and asks no yes or no question. It still saves the default in the same Turn.
- [0039](../0039-auto-review.md), "Side Sessions": "Every other answer denies it with the reason that an `untrusted` Side Session already used." An `ask` and a `refuse` now have different reasons.
- [0039](../0039-auto-review.md), the reason after `refuse`: it tells the model not to try the call again. It now also tells the model not to offer it.

## Decision

- **Two rule sets.** The main Conversation and a Side Session each get their own rules after the shared system text. Compaction and the reviewer get neither.
- **Main Conversation.** This is an Owner message Turn and the reply Turn after an answer. When the Owner asks for a change, the model does it with its own tool.
- **Offers in the main Conversation.** The model offers a change that the Owner did not ask for with `make_proposal`, when a clear fix or a small set of fixes exists. A change that another instruction tells it to make itself needs no Proposal. With no clear action, it asks or reports in text.
- **Side Session.** This is a Scheduled Task Turn and a Proactive Turn. The model proposes when all of these are true:
  - It read a concrete problem, or the stored prompt asks for a change.
  - It cannot make the change itself.
  - A clear fix or a small set of fixes exists.
- **No offer in a Side Session.** If one of these is not true, the model makes no Proposal and reports the facts. A change that it can make itself follows the other rules. It can also ask, when the work does not need the reply.
- **Stale Open Loops.** A Proactive Turn offers to close a stale Open Loop. It does not close one to tidy up.
- **Both.** The model never asks the Owner to type yes when a button can do the work. It never says that an offered change is done.
- **Denied change.** In an `untrusted` Side Session, the reason after `ask` tells the model to offer the change when the fix is clear.
- **Refused change.** In each Turn kind, the reason after `refuse` tells the model to make no offer.
- **Capability list.** The shared system text names the buttons, both forms of a Proposal, the Choices, a tap, the limits, and `withdraw_proposal`.

## Why

A rule such as "do what the Owner asks" is wrong in a run that has no Owner and cannot change data. One rule set for each kind of session keeps each instruction true where the model reads it. A typed yes cannot run a Proposal, so a yes or no question leads to a second request for a tap.

The old reason of a denied change told the model to report it only in text. An offer is safe there, because it needs a tap and a review. A refused change gets no offer, because each refused review counts toward `autoReviewMaxRefusals`.

## Rejected options

- **One rule set in the shared system text.** It needs exceptions for each Turn kind, and the model must resolve each exception.
- **Keep the question about a mute.** The Owner would type yes, and the model would then ask for a tap.
- **The same reason for every denied change.** A suggestion to offer a refused change makes more refused reviews. At the limit, the Owner gets only a fixed line.

## Known limits

- The tests check the text that each Turn kind sends. A scripted model decides what to offer. No run shows when a real model offers, follows these rules, or accepts the action schema. Real model runs need the approval of the repository owner ([0037](../0037-agent-merge-and-automations.md)).

## Rollback

No stored format changes. A version before this record has the earlier instructions and reasons.

## Revisit if

- A real model run shows that the model offers a change that the Owner asked it to make, or makes a change that it should offer.
- A real model run shows that the model asks for a typed yes.
