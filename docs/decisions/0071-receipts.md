# 0071: Receipts

Status: accepted

Partly superseded: [0075](0075-write-classes.md) changes "What gets an item": in every run, an undoable local change that ran with no `allow` of Auto-review also gets a `done` item.

Partly superseded: [0077](0077-follow-up-focus.md) changes "What gets an item": a follow-up that Billy sets by itself gets a `saved` item.

Date: 2026-12-01

Issues [#453](https://github.com/kacperborowieckb/billy/issues/453) and [#456](https://github.com/kacperborowieckb/billy/issues/456), spec [#451](https://github.com/kacperborowieckb/billy/issues/451). This record extends [0023](0023-reaction-outcome.md), [0027](0027-actions-and-approval.md), [0033](0033-prompt-and-conversation-architecture.md), and [0039](0039-auto-review.md). It changes one rule of 0039. All other rules of those records stay in force.

The later tickets of #451 add their rules to this record: more cases of items, and undo.

## Decision

A **Receipt** is the lines that code writes under a message of Billy about changes of the run. It has no button. The model never writes or changes it.

### What gets an item

In every run, the case is `not_done`: a change that did not run. [0076](0076-style-writer.md) adds the case `saved`, also for every run. A run that stops at the refusal limit has two more cases ([The refusal limit](#the-refusal-limit)). A Receipt works in an Owner message Turn, in the reply Turn after an answer, in a Scheduled Task Turn, and in a Proactive Turn.

- A **change** is a call that its tool declares as a change. The tool also gives the words for it, such as "change to a Note". A read and an offer of `make_proposal` are no change. A call with an input that the tool cannot read is a change, also for a tool that reads for some inputs (`quiet_hours`, `proactive_message_budget`, `mute_proactive_message`): only an input that the tool reads is a read. `call_mcp_tool` is the exception, because only its input names the tool of the service. For an MCP call, code takes the Risk Class from the MCP Catalog and the tool copy, also when the Connection is not ready. With no tool copy it cannot know the class, so the call is no change.
- A change **did not run** when its recorded result says so: the reviewer refused it, the gate denied it, code did not draft its Approval or Proposal, the call failed, an approved call failed, the service gave an error, code did not make the MCP call, or a Side Session got a question of a service that it cannot ask.
- **No item** for a call or a question that waits for a tap. Outside the refusal limit, no item for a change that ran.
- **No `not_done` item** when code cannot know if the change ran: the result of a call that is not confirmed, an MCP call that timed out, an MCP call that failed on the way with no answer of the service, and a disconnect that did not finish. A line "Not done" would be a claim that code cannot prove. A disconnect that did not finish is now a call that is not confirmed, so its Approval message says that it is not confirmed that it ran.
- An error that a service gives for a call is a failed call, as the Approval message of such a call already says, so it has an item.
- An action of a Choice that code did not start has no call, so it has no item. The Proposal message shows its state ([0060](0060-choice-with-several-actions.md)).
- Each call with an item is one item. Code does not match calls by their input, so a failed call that the model makes again with success keeps its item.

### Form

- One line for each item: "<case>: 1 <words of the tool>", where the case is "Done", "Not confirmed", or "Not done". No line holds text of an input or a reason of the reviewer. The lines are in English, like the Approval lines.
- At most `maxReceiptItems` lines (first value 5), then one line with the count of the others. The "Done" lines come first, then the "Not confirmed" lines, then the "Not done" lines, each group in the order of the calls.
- The lines stand after the text of the model, in the same message. A message of a run with an empty text holds the lines alone.

### Where code makes it

- A Receipt is a function of the recorded calls of the run. Code computes it when it keeps the finished steps of a Turn, in one transaction with them, and keeps it in Turn progress. A Turn that stops at the step limit computes it from the steps that it has.
- So it holds what the stored history holds. A Restart drops the answer, and with it a denial that Turn progress did not keep. A failed call that finished is a completed step of the new run, so its item stays. After a reset during the model run, the same rule applies.
- **Delivery** appends the lines to the text of the run: the reply, also a reply that Approval buttons follow, and the failure notice. The messages with the buttons hold no line. A long text goes as several Channel messages, and the send is confirmed only when each of them is ([0028](0028-approval-requests-in-telegram.md)). Recovery after a reset reads the same Turn progress, so it sends and stores the same lines, and it sends nothing twice.
- A run with an item delivers a text message. Code refuses `react` and `stay_silent` in it, with the reason that it already gives for a failed change.
- A Proactive Turn that fails sends no message ([0019](0019-proactivity.md)), so it sends no Receipt.

### The refusal limit

This changes "Limits" of [0039](0039-auto-review.md). A Turn that stops at the refusal limit still sends no text of the model. It sends the fixed line and then the Receipt, and the Receipt names each change that the Turn made or tried, so the fixed line hides no change. The stored rows are the fixed line as the reply and the `receipt` row. The Approval buttons of the same step still go with the message.

- A change that ran gets a `done` item, also a change that the Owner asked for, and also a change of an earlier step that ran with no review.
- A change that code cannot confirm gets an `unconfirmed` item. It can have run, so no line hides it, and the line "Not confirmed" claims nothing that code cannot prove.
- A change that did not run gets its `not_done` item, as in every run.
- A successful call that changed nothing gets no item. Its output says so with `changed: false`, `alreadyKept: true`, `alreadySet: true`, or `alreadyClosed: true`. A successful call whose output says nothing about it gets a `done` item.
- The item limit of "Form" also holds here.
- The rule holds for a run that stops at the limit, also when it then fails and sends the failure notice. It does not hold for the failure at the step limit of a run that started again after a reset.

### In the Conversation

- The Receipt is one row of the kind `receipt`, after the reply of the Turn. The row does not hold the lines that the Owner got. Code writes a text for the model from the same items, grouped by case, with only tool names of code and catalog ids of Connections, so the Trust Level of the row is `owner`. Turn progress keeps both, so recovery writes the same lines and the same row.
- The Write-back of a Side Session holds the same text.
- A failed Owner message Turn stores the row after its failure notice. A message that the Channel refused stores no row. Recovery after a send that the Channel did not confirm stores no reply and no row.
- A reply with a Receipt and no text of the model gets no reply row, so it leaves no row of model text ([0038](0038-conversation-tool-history.md)).
- Later requests send the row like each other row, so the request prefix stays append-only.

### The system text

It tells the model that code adds these lines, that it must not write or repeat them, and that it must never say that a change of a "not done" or "not confirmed" line is done. It also says when "Done" and "Not confirmed" lines come.

### The metric

Code writes one Operator metric data point for each item of a message that the Channel did not refuse: the kind `receipt_item`, the case, the Owner Id, the Event, the tool, and the catalog id of the Connection, in the layout of the Approval tap points. For a call of a connected service, the tool is the name of the tool of the service. It holds no argument and no result. A reset between the send and the point loses the point.

## Why

Only the model learned that a change did not run, and its reply could still say that the change is done. A line that code writes from the recorded calls cannot differ from what ran. It names the kind of change with words of code, because an input can hold text from outside.

## Rejected options

- **The model writes the report.** It is the source of the false claim.
- **A record of each refusal at the moment that it happens.** It needs a second store of what ran, which can differ from the stored steps, and it keeps items of an answer that a Restart dropped.
- **The Receipt in the reply row.** The model would read it as its own words, and the row of an `untrusted` reply would carry text of code.
- **A `done` item in every run.** A change that the Owner asked for and that ran needs no line when the reply of the model is sent.
- **A `done` item for each successful call.** A call that changed nothing would give a line for a change that did not happen.
- **One line with a count for each kind of change.** Each item gets an id and an inverse in a later ticket, so a line stays one item.

## Rollback

The migration `receipts` adds the table `turn_receipts` and widens the check of the row kind. It rebuilds `conversation_messages` and keeps its row counter. No stored row changes.

The rollback limit: a version before this record reads and sends the `receipt` rows, but it does not read `turn_receipts`. So a run that is not settled at the rollback sends its message without the lines, and stores no row for them. A rollback does not undo the migration.

A version of #453 cannot read a `done` or `unconfirmed` item. So a run that stopped at the refusal limit and is not settled at a rollback to that version fails when it reads its Receipt.

## Known limits

- The stop at the refusal limit lives in the running Turn, as its count of refusals does ([0039](0039-auto-review.md)). A Turn that starts again after a Restart or a reset before the send does not stop unless it reaches the limit again. Then it sends the text of the model with the "not done" lines, and no "done" line.
- `change_schedule` writes the Schedule and its `ScheduleChanged` Journal Entry also when each new value is equal to the old one. So such a call gets a `done` item at the refusal limit.

## Revisit if

- A real model run shows that a reply repeats the lines, or says that a change of a line is done. The Eval Cases come with [#463](https://github.com/kacperborowieckb/billy/issues/463).
- The Owner often gets a line for a call that the model then made with success. Then match calls by their tool and target.
- The Owner needs the lines in the language of the chat.
