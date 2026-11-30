# 0066: Each Turn kind gets the rules for an offer

Status: accepted

Date: 2026-11-30

Issue [#403](https://github.com/kacperborowieckb/billy/issues/403), spec [#392](https://github.com/kacperborowieckb/billy/issues/392). This record extends [0019](0019-proactivity.md), [0052](0052-proposals.md), [0063](0063-withdraw-a-proposal.md), and [0065](0065-side-sessions-offer-choices.md). All rules of those records stay in force.

## Decision

- **Two rule sets.** A Turn in the chat (an Owner message Turn and the reply Turn after an answer) and a Side Session (a Scheduled Task Turn and a Proactive Turn) each get their own rules after the system text that all Turn kinds share. Compaction and the reviewer get neither.
- **In the chat.** When the Owner asks for a change, the model does it with its own tool. When the model sees a change that the Owner did not ask for, and a clear fix or a small set of fixes exists, it calls `make_proposal`. A change that another instruction tells the model to make itself, such as to keep a Note or to set a follow-up, needs no Proposal. With no clear action, it asks or reports in text.
- **In a Side Session.** The model proposes when a clear fix exists for a concrete problem that it read in the run, or for a change that the stored prompt asks for and that the run cannot make. Otherwise it reports the fact or asks in its message. A Proactive Turn offers to close a stale Open Loop and does not close it to tidy up.
- **In both.** The model never asks the Owner to type yes when a button can do the work, and never says that an offered change is done.
- **The question about a mute.** After "less of this", when the scope is not clear, the model still saves the default and asks one short question ([0019](0019-proactivity.md)). The question now comes with a button that mutes the whole kind. An answer in words that asks for the whole kind runs the tool, as before.
- **Capability list.** The shared system text names the Approval buttons, both forms of a Proposal, the Choices, what a tap does, the limits, the buttons of a Server Question, and `withdraw_proposal`.

## Why

A rule such as "do what the Owner asks" is wrong in a run that has no Owner and cannot change data. One rule set for each kind of session keeps each instruction true where the model reads it. A typed yes cannot run a Proposal, so a question that waits for one leads to a second request for a tap.

## Rejected options

- **One rule set in the shared system text.** It needs exceptions for each Turn kind, and each exception is a conflict that the model must resolve.
- **Keep the question about a mute with no button.** The Owner would type yes, and the model would then ask for a tap or guess what the yes means.

## Known limits

- The tests check the text that each Turn kind sends. A scripted model decides what to offer, so no run shows when a real model offers, follows these rules, or accepts the action schema. Real model runs need the approval of the repository owner ([0037](0037-agent-merge-and-automations.md)).

## Rollback

No stored format changes. A version before this record has the earlier instructions.

## Revisit if

- A real model run shows that the model offers a change that the Owner asked it to make, or makes a change that it should offer.
- A real model run shows that the model asks for a typed yes.
