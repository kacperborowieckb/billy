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
- **System text.** The capability line about Approval names the shared buttons. The prompt rules for the reply after a tap and for the withdrawal of a Batch are [#514](https://github.com/kacperborowieckb/billy/issues/514), and the header that names the Connection once is [#513](https://github.com/kacperborowieckb/billy/issues/513).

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
- The model sees an id for each call at draft time ("waits for Approval <id>"). After the join, that id is not the id of the Batch, and the calls of the Batch have the ids `<Batch id>.<index>`. The model needs no id for a call of the gate until the withdrawal of a Batch ([#514](https://github.com/kacperborowieckb/billy/issues/514)).
- The tests use a scripted model and a fake MCP server. They do not show how a real model words its reply after a tap. No real model run was made ([0037](0037-agent-merge-and-automations.md)).

## Revisit if

- The Operator metric shows that Owners reject a whole Batch to approve a part of it. A selection of single calls is out of scope here.
- A run that continues after a failed call is wanted for the calls that do not depend on each other.
