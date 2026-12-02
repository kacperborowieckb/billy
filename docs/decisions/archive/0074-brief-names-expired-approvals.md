# 0074: The next Brief names an Approval that expired

Status: superseded by the [Schedules and proactivity area doc](../../areas/schedules-and-proactivity.md)

Date: 2026-12-01

Ticket [#464](https://github.com/kacperborowieckb/billy/issues/464), part of spec [#451](https://github.com/kacperborowieckb/billy/issues/451). The repository owner agreed to the design of #451 on 2026-12-01. This record adds a rule to [0019](0019-proactivity.md) and [0027](0027-actions-and-approval.md). Their rules stay in force: an expiry still gets no message and no model call of its own.

## Decision

- **What the Brief lists.** The Run block of the Brief lists each Approval of the gate that expired with no answer. An Approval of the gate is a Pending Approval of the kind `approval` that is not a Proposal. An expired Proposal and an expired Server Question are not listed. A follow-up and a Scheduled Task get no list.
- **An entry.** It is the line of the Summary open items ([0035](0035-summary-open-items.md)): the id, the tool, and the local time of the expiry. It holds no summary, no input, and no text of a service, also for an `owner` Approval. So the list adds no Untrusted Content and does not change the Trust Level of the run.
- **One Brief.** The list covers the time from the plan of the last Brief that can have reached the Owner to the plan of this Brief. Code reads both plan times from `proactive_messages` and the Delivery state of the earlier Brief from the Journal. A Brief moves the start when its message can be in the chat: a sent Delivery, an unconfirmed Delivery, or a failed send with the mark `mayBeInChat`. A Brief of which nothing can be in the chat does not, for example after a failed model call or when Telegram refuses the first message, so the next Brief lists the Approval again. A Pending Approval that is past its expiry counts as expired, also before the alarm marks it.
- **The mark of a failed send.** The Channel sets `mayBeInChat` on a failed send when Telegram gave no readable answer, or when a message of the same send arrived before the failure. The `ReplyFailed` Journal Entry keeps the mark. The Delivery stays failed for each other rule.
- **The rule for the model.** Code writes it above the lines in the Run block: name each Approval, offer the change again with `make_proposal` when it still fits, and do not guess a change. The stored prompt of the Brief does not change.

## Why

An expired Approval changed only its message to "Expired". An Owner who did not see the message lost a wanted change.

The expiry time of a Pending Approval never changes. So two times of the Brief split all expiries into periods with no gap and no overlap. This needs no new column, no migration, and no second write that recovery must repeat.

Code finds the Brief by its stored prompt when it has no `BriefCreated` Journal Entry, and the Write-back marker does the same. A new prompt text would not match the Briefs that exist.

## Rejected options

- **A column on `pending_approvals` that marks a listed Approval.** It needs a migration, and code must set it at each way that a Brief reaches the Owner. The first Brief after the deploy would list every old expired Approval, or a data migration must mark them.
- **List the Approval again after an uncertain or a partial send.** The Owner can then get it in two Briefs, and #464 asks for one.
- **Make such a send an unconfirmed Delivery.** It changes the failure records, the metrics, and the recovery of every Turn kind.
- **A new Journal record of the listed ids.** The two times already give the same result.
- **The summary of an `owner` Approval in the entry.** #451 fixes the entry to what the Summary open items hold.

## Known limits

- An entry names only the tool, and for a connected service the tool is `call_mcp_tool`. The model can name the change only when the chat lines of the Run block show it. Otherwise it says only that an Approval expired, and it cannot offer the change again.
- In an `untrusted` Brief, Auto-review checks the new offer ([0061](0061-auto-review-of-choices.md)) and can refuse it.
- A Brief with an uncertain send that did not reach the Owner takes its list with it, for example when Telegram cannot be reached. No later Brief names those Approvals.
- A Brief that arrived only in part counts, also when the missing part named the Approval.
- A `ReplyFailed` Journal Entry from before this record has no mark.
- An Owner who cancelled the Brief gets no list.
- When no earlier Brief can have reached the Owner, the Brief lists every expired Approval of the gate.
- Only scripted and fake models test this rule. The real model check waits for [#463](https://github.com/kacperborowieckb/billy/issues/463).

## Rollback

No migration. The `ReplyFailed` Journal Entry has a new optional field, `mayBeInChat`. A version before this record reads such an entry and ignores the field, and it writes the Run block with no list.

## Revisit if

- The Brief often cannot say which change expired.
- Owners report that the Brief names old or repeated Approvals.
