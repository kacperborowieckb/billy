# 0087: A Batch is one Approval for the waiting calls of one run

Status: accepted

Date: 2026-12-03

Issue [#511](https://github.com/kacperborowieckb/billy/issues/511), part of [#504](https://github.com/kacperborowieckb/billy/issues/504). The issue names the number 0084, but `main` holds 0084, 0085, and 0086, so this record takes 0087. The offer rule of the same change is [0088](0088-offer-a-set-of-changes-with-one-button.md).

## Decision

- **A Batch.** The calls of one Owner message Turn, or of the reply Turn after an answer, for which the gate asks the Owner become one **Batch**: one Pending Approval with one answer, one expiry, and one origin. This covers a `needsApproval` call, a call for which Auto-review answered `ask`, and a call that the source rule of [0040](archive/0040-source-connections.md) asks for. A call that Auto-review allowed runs at once and is not in the Batch. A refused call does not join. A Server Question and a Proposal of `make_proposal` keep their own message parts and answers. An MCP write that a Side Session proposes keeps its own Proposal and is not part of a Batch.
- **When it forms.** Calls are drafted one by one during the run, as before, and the model learns for each call that it waits. Before Delivery, code joins the drafts in the order of the run. A Batch is a draft until the Delivery is `Sent` or `Unconfirmed`. A Restart, a failed model call, or a failed send deletes the drafts, so a Batch too.
- **Size.** A Batch holds at most 10 calls. The lines of its calls together stay under 3,500 UTF-16 code units, the limit of one Approval line, so the message with the state labels and the status line fits the text limit of the Channel. The next calls form the next Batch with its own message and buttons. Code never hides or cuts a call. A group of one call stays a single Pending Approval: a call alone is a Batch of one, so it keeps Approve, Reject, Details, and the line "Why this asks".
- **Buttons.** A Batch of several calls shows Approve all, Reject all, and Details. No call has buttons of its own, and the data of a button holds only the id and the answer.
- **Run.** Approve all runs the calls in order, each one time, with no model call, with the stored inputs and the stored Trust Level. An MCP call keeps its Call Fingerprint check and its Confirmation Argument. The first call that fails, is not confirmed, or gets a Server Question stops the run, as [0060](archive/0060-choice-with-several-actions.md) says for a Choice. After a reset, a call that started with no recorded result is not confirmed, and code runs no later call and no call again. Reject all runs nothing, closes the Batch, and starts no Turn. A second tap and a tap after expiry run nothing.
- **Message after the run.** Each line starts with its state: `Done`, `Failed`, `Not confirmed`, `The service asks`, or `Did not run`. The buttons close.
- **Reasons and Details.** In a Batch of several calls, the reasons of Auto-review are in Details and not in the message. One Details answer shows every call with its full input.
- **Expiry.** A Batch has the earliest expiry of the tools of its calls, else the default.
- **One reply.** One answer to a Batch is one `ApprovalAnswered` Event, so it gives one reply Turn when the run settles. The Turn gets each call that ran and its outcome as completed steps. Its input names the calls that did not run, with their summaries.
- **Trust.** A Batch is `untrusted` when one of its calls was drafted `untrusted`. The line of an `untrusted` Batch in the Conversation and in the Turn Context Block names for each call only its id, its tool, and its status ([0032](archive/0032-pending-approval-keeps-its-trust.md)).
- **Storage.** A Batch has the kind `batch`. It holds its calls in the column `proposal`, as one Choice with one action for each call, so its run, its action runs, and its states use the code of a Choice with several actions. Each action also keeps the reason of Auto-review. A migration changes the constraints of `pending_approvals` for the new kind. A Pending Approval of one call that was stored before the migration is answered as before, and a message from before the change that holds several Pending Approvals answers each tap and keeps a correct text.
- **Metric.** One answer to a Batch is one Operator metric data point of an Approval answer, with the number of its calls as its first double. `pnpm control doctor` counts it as one tap.
- **System text.** The capability line about Approval names the shared buttons. The reply rules and the withdrawal are in the section "Reply rules and withdrawal" below. The header that names the Connection once is in [0086](0086-short-lines.md).

## Reply rules and withdrawal

Issues [#514](https://github.com/kacperborowieckb/billy/issues/514) and [#427](https://github.com/kacperborowieckb/billy/issues/427), part of [#504](https://github.com/kacperborowieckb/billy/issues/504). The issue #514 names this record as 0084. Its number is 0087.

- **Three reply rules** are in the shared system text, so each Turn kind has them: a reply after a tap does not repeat a line whose state the Approval message shows, and says what the result means or what is next; in a run in which calls wait for an Approval, the reply does not list those calls, because code shows them; Billy does not report a check that it made and that found nothing wrong, for example that a time converts as expected.
- **`withdraw_proposal` withdraws a Batch.** It can withdraw a `pending`, unexpired Batch of the gate that the main Conversation drafted (an Owner message Turn, or the reply Turn after an answer). It runs nothing and needs no tap. The message shows `Withdrawn`, the buttons close, and a later tap gets `This was withdrawn` and runs nothing. It still cannot withdraw a Server Question or the single Approval of one call, and a scheduled or proactive run cannot withdraw. The Risk Class stays `read`.
- **The words of the Owner.** The open Approvals section of the Turn Context Block marks each Proposal and each Batch, with its id. It tells the model: when the Owner asks in words for a part of it (for example "skip lunch"), for another change, or for the same change, do what the Owner asked with your own tools, and then withdraw it. A bare yes still gets the request to tap. For an `untrusted` Batch, the line still names for each call only its id, its tool, and its status.
- **Code withdraws on a change of the same record.** After the model run and before Delivery, code looks at the direct changes that the Turn made: a call that ran at once, with the receipt result `ran`, and that is not the run of an Approval. For each open Proposal or Batch that has an action on the same record as one of those changes, code withdraws it, with the same transaction, Journal Entry (`ApprovalWithdrawn`), message edit, and later notice as a withdrawal by the model. This only runs in a Turn that has `withdraw_proposal`. A tool names its records: `close_open_loop` and `update_note` with an Open Loop name the Open Loop of the Note, `change_schedule` and `cancel_schedule` name the Schedule, and a call to a Connection names the target of its `approvalRead` of the kind `Name` with the optional read arguments of the call (for Google Calendar, the event and its calendar). A Turn that only reads a record, or changes another record, withdraws nothing. This is option b of #427.

[0099](0099-choose-lines-of-a-batch.md) lets the Owner choose the lines of a Batch.

## What this supersedes

- [0063](archive/0063-withdraw-a-proposal.md) (now in [0083](archive/0083-proposals-and-choices.md)): "It cannot withdraw an Approval of the gate". It now withdraws a Batch of the gate. The text answer rule covers a Batch as well as a Proposal.
- [0066](archive/0066-offer-rules-in-each-turn.md): "Capability list ... and `withdraw_proposal`" names a Batch too. Its main Conversation rules stay.
- [0083](archive/0083-proposals-and-choices.md), rejected option "Code withdraws on each text message": code still does not withdraw on a text message. It withdraws on a direct change of the same record.

## Supersedes

- [0027](archive/0027-actions-and-approval.md), "What the Owner sees": "A Turn with drafts sends one Delivery ... for each draft its summary and one row of Approve and Reject buttons. There is no Approve all." The drafts of the gate in an Owner message Turn now join Batches, and a Batch has Approve all.
- [0028](archive/0028-approval-requests-in-telegram.md), "Approval messages": the numbered rows with a row of buttons for each Pending Approval. A Batch is one message with numbered lines and one row of buttons. The numbering and the buttons of single Pending Approvals stay for the calls that are not in a Batch and for messages from before this record.
- [0039](archive/0039-auto-review.md): "an `ask` ... gives a Pending Approval with the reason under its summary". In a Batch of several calls, the reason is in Details.
- [0060](archive/0060-choice-with-several-actions.md): a Batch reuses the storage and the run of a Choice with several actions, and an answer to a Batch is one answer with one reply Turn.

## Why

Five calendar events cost five taps and five messages. A group of related calls is one decision of the Owner, so it costs one tap and one reply. One stored record keeps the answer, the expiry, the origin, the run, and the reply Turn in one place, and recovery after a reset reads one state. Several records with a shared tap would need a rule for each mixed state.

The run stops at the first failure because the calls of one run are related, and a later call can depend on an earlier one. A Batch is one plan of the model in the same way as a Choice.

## Known limits

- A tap does not check that the data that a line names is unchanged ([#417](https://github.com/kacperborowieckb/billy/issues/417)). A call that changes an event shows the name that code read when it drafted the call.
- **Rollback.** A version before this record cannot read a stored Batch of several calls: its schema knows no kind `batch`, and it fails to decode the row. Withdraw or answer each open Batch before a rollback.
- The model sees an id for each call at draft time ("waits for Approval <id>"). After the join, that id is not the id of the Batch, and the calls of the Batch have the ids `<Batch id>.<index>`. To withdraw a Batch the model uses the id of the Batch from the open Approvals section of the Turn Context Block, which a later Turn gives it. In the Turn that drafts the Batch it has no id of the Batch, so it cannot withdraw it in that Turn.
- Code ties the withdrawal on a change only to the records that a tool names. A change of a record that no tool names withdraws nothing. A Turn that resumes after a reset at the step limit also withdraws, from its completed steps. When the model does a change on another record than the one of the Batch and does not withdraw, the old buttons stay live until a tap or the expiry. A text answer that changes nothing, such as "skip lunch" that the model does not carry out, also leaves them live.
- A call that ran before a reset and is part of the completed steps of the Turn counts as a direct change, and a call of an Approval run does not.
- The tests use a scripted model and a fake MCP server. They do not show how a real model words its reply after a tap, whether it keeps its reply short, or whether it withdraws a Batch. Eval Cases for these are on hold ([#463](https://github.com/kacperborowieckb/billy/issues/463)). No real model run was made ([0037](0037-agent-merge-and-automations.md)).

## Revisit if

- The Operator metric shows that Owners reject a whole Batch to approve a part of it. A selection of single calls is out of scope here.
- A run that continues after a failed call is wanted for the calls that do not depend on each other.
