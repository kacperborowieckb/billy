# 0071: Receipts

Status: accepted

Extended: [0079](0079-live-test-fixes-499.md) adds the fixed try of a tool that creates something and the end punctuation of quoted text in a line.

Partly superseded: [0075](0075-write-classes.md) changes "What gets an item": in every run, an undoable local change that ran with no `allow` of Auto-review also gets a `done` item.

Partly superseded: [#500](https://github.com/kacperborowieckb/billy/issues/500) changes "Undo" ("The item id", "The Turn Context Block", "The tool"): a change that the Owner asked for is also undoable in words, so the rule "only an item of a Receipt can be undone" is replaced (see "A change that the Owner asked for" under "Undo"). Where the item id rule below differs, that rule holds.

Partly superseded: [#501](https://github.com/kacperborowieckb/billy/issues/501) changes "Undo" ("The tool"): in an `untrusted` Turn, an undo is reviewed and counts toward the limit of unasked changes (see "An undo in an exposed Turn" under "Undo"). In an `owner` Turn it runs as before.

Partly superseded: [0077](0077-follow-up-focus.md) changes "What gets an item": a follow-up that Billy sets by itself gets a `saved` item.

Date: 2026-12-01

Issues [#453](https://github.com/kacperborowieckb/billy/issues/453), [#456](https://github.com/kacperborowieckb/billy/issues/456), [#459](https://github.com/kacperborowieckb/billy/issues/459), and [#497](https://github.com/kacperborowieckb/billy/issues/497), spec [#451](https://github.com/kacperborowieckb/billy/issues/451). This record extends [0023](0023-reaction-outcome.md), [0027](0027-actions-and-approval.md), [0033](0033-prompt-and-conversation-architecture.md), and [0039](0039-auto-review.md). It changes one rule of 0039. All other rules of those records stay in force.

The later tickets of #451 add their rules to this record: more cases of items, and more kinds of undo.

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
- Each call with an item is one item. Code does not match calls by their input.
- **A fixed try has no item** ([#497](https://github.com/kacperborowieckb/billy/issues/497)). A call of an undoable tool (0075) that failed gets no `not_done` item when a later call of the same run changed the same thing and succeeded. A success is a result of the case `ran`, `changed_nothing`, or `listed_as_saved`. A failed call is a call with an error result, so a call that the reviewer or the gate denied (`execution-denied`) keeps its item. A failed call with no later success keeps its item. Each tool declares what "the same thing" is: `close_open_loop` the Note id, `cancel_schedule` the Schedule id, `set_schedule` the Action, `mute_proactive_message` the whole input, and a tool of a single stored value (Quiet Hours, the Budget, the Identity Preset) always the same. A tool also says when a failure is a miss of its target, for example an id that no Note or active Schedule has. A failed call that missed its target is fixed by any later success of the same tool, because the usual failed try is a call with a wrong id and the fix names another id. A failed call of another kind (a past due time, a refused limit) is fixed only by a later success on the same target. So a failed Reminder for one text followed by a success for another text keeps its line.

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

### Undo

The Owner undoes a change of a Receipt in words, for example "undo that". Code puts back exactly that change. The model only finds the item. The path covers a new Schedule, a cancelled Schedule ([#497](https://github.com/kacperborowieckb/billy/issues/497)), a closed Open Loop ([#459](https://github.com/kacperborowieckb/billy/issues/459)), and a change to a preference, a mute, or a style rule of the style writer ([#460](https://github.com/kacperborowieckb/billy/issues/460)).

- **The inverse.** A tool that can be undone stores one inverse when its call ran and changed something, in a separate write right after the call. The table `receipt_undos` holds it, keyed by the Turn Event id and the tool call id, with a counter for the id of the item. The inverse is a frozen call, as data: the inverse of a new Schedule cancels that Schedule, and it holds the Schedule id and its `changedAt` time from the write. The inverse of a closed Open Loop opens it again, and it holds the Note id, the earlier fields of the Open Loop (kind and due time), and the closed fields (kind, due time, reason, and the `lastCheckedAt` time that the close wrote). A call that changed nothing stores none.
- **The inverse of a cancel** ([#497](https://github.com/kacperborowieckb/billy/issues/497)). `cancel_schedule` is an undoable tool (0075). Its call stores the inverse `RestoreSchedule`: the Schedule id, the `changedAt` time that the cancel wrote, and the kind (`Reminder` for a `SendText` Action, else `Scheduled Task`). The undo makes the same stored row active again, so its kind, text, next due time, recurrence, origin, and Open Loop links are the stored ones. The state is unchanged when the row is still cancelled, its `changedAt` time is the stored one, and its next due time has not passed. A Schedule that is no longer cancelled, one that was changed, and one whose due time passed are refused. The undo also keeps the limits of active Schedules (`maxActiveScheduledTasks` for a Scheduled Task, `maxActiveAgentSchedules` for a Schedule of `setBy: agent`), and a refusal by a limit gives the reason "could not undo". It writes the `ScheduleChanged` Journal Entry. The Receipt line of the cancel is "Reminder cancelled: <text>, <local due time>" for a Reminder and "Scheduled Task cancelled, <local due time>" for a Scheduled Task. It is a `done` item with its own Owner line, so it can quote the stored text of the Reminder. The line that the model reads in the list of undoable items names only the kind and the time. The undo lines are "Undone: Reminder put back" and "Undone: Scheduled Task put back".
- **The inverses of #460.** Each stores the stored value of before the change and the stored value of after it, as data, and runs only while the stored value is still the value of after.
  - A change to Quiet Hours, to the Budget, to the Identity Preset, or to a mute or an unmute stores the inverse `RestorePreference`: the key, the earlier stored value with its source (absent when no value was stored, so the default applied), and the stored value after the change with its `changedAt` time. The undo puts the earlier value back, or removes the stored value when none existed before. A mute and an unmute change the one stored value `muted_proactive_messages`, so an unmute is undone like a mute. The state is unchanged when the stored value and its `changedAt` time are the stored ones. So any later write to the key refuses the undo, also a write of the same value.
  - A style rule change of the style writer stores the inverse `RestoreStyleRules`: the ids of the rules that the call added (they are removed again), the earlier rules that the call removed or replaced (they are written again with their id, source, text, and `addedAt` time), and the ids of all style rules after the call. The state is unchanged when the style rules have exactly these ids. So any later change to a style rule refuses the undo, also an unrelated rule, because a put back rule could then break the limits of the Profile. One call of the style writer is one item, so a call that made several changes is undone as a whole, and its items share one id.
  - The Receipt lines of an undo are "Undone: Quiet Hours put back", "Undone: Budget put back", "Undone: Identity Preset put back", "Undone: Mute put back", and "Undone: Style rules put back". The `undo` data point holds the tool of the change (`quiet_hours`, `proactive_message_budget`, `set_identity_preset`, `mute_proactive_message`, or `learn_style`). The Journal holds `OwnerPreferenceChanged` with the value `restored`, or `ProfileEntryAdded` and `ProfileEntryRemoved`.
- **The item id.** It is `u` and the counter, for example `u12`. A Receipt item holds the tool call id. When code keeps the Receipt of a Turn, it marks the inverses of the items that the Receipt names as listed, and it unmarks the other inverses of that Turn. So only an item of a Receipt can be undone. A change that the Owner asked for, with no item, cannot. (Replaced by [#500](https://github.com/kacperborowieckb/billy/issues/500): the listing follows the next rule.)
- **A change that the Owner asked for** ([#500](https://github.com/kacperborowieckb/billy/issues/500)). When code keeps the Receipt of a Turn, it marks the inverses of the changes that the finished steps hold as listed, and it unmarks the other inverses of that Turn. A change that the steps hold is a `done` or `saved` change of any scope: the scope of the Receipt decides only which lines the Owner gets, not which changes can be undone. A change that ran with no review (an Owner message Turn, or an `allow` of Auto-review) gets no Receipt line, but it is undoable in words like a change with a line. This replaces the rule "only an item of a Receipt can be undone". Its reason: an Owner expects "undo that" to work right after any change, also one that they asked for. Each undoable tool stores its inverse in every case, so no tool changed. The listing is separate from the Receipt: code computes the listed changes from the same steps with the scope of every change, and it keeps them in the same transaction. The id and the line in the Turn Context Block are those of the `done` item that the change would get, for example "Done: 1 change to Quiet Hours", and the Receipt of the Turn does not change. A call that did not run, did not change anything, or is a fixed try (see "What gets an item") has no inverse and is not listed. The refusals, the "Undone" line, and the `undo` data point are as for any item. The undo tool stays only in the Owner message Turn, the reply Turn, and the main Conversation: no Side Session gets it.
- **The tool.** `undo_receipt_item` takes the id of one item. Its Risk Class is `change` ([#501](https://github.com/kacperborowieckb/billy/issues/501)), so in an `owner` Turn it runs with no Pending Approval and no review, as before (see "An undo in an exposed Turn" for an `untrusted` Turn). It is in the tool set of an Owner message Turn, the reply Turn, and the main Conversation. A Side Session and a Scheduled Task Turn do not get it.
- **An undo in an exposed Turn** ([#501](https://github.com/kacperborowieckb/billy/issues/501)). An undo changes the Owner's data, and nothing in code checked that the Owner asked for it: only the judgment of the model stood between a forwarded "undo everything" and the revert of changes that the Owner wanted. So in an `untrusted` Turn (a Turn that started `untrusted`, or one that became `untrusted` after a tool result), the gate gives the undo the write class `other_local`, as to a local change that the Owner cannot undo ([0075](0075-write-classes.md)): Auto-review answers the question "did the Owner ask for this?" with the Owner's own messages, and the call is no undoable local change. `allow` runs it, with its `undone` item and its "Undone" line. `ask` makes a Pending Approval whose text is "Undo this change: <line of the item>". `refuse` and a denial give no run and the line "Not done: 1 undo of a change". A failed, late, or invalid review is `ask`, as for every change. The undo has no `done` item and no line "Not done" for a failure of the call itself (an unknown item, an item already undone, a state that changed): such a refusal gives no Receipt line, as before. A refused undo and each other refused change share one count, so the limit of 0075 holds: at `maxUnaskedChangesPerRun` code runs no more changes in the run, also an undo that the reviewer would allow. An allowed undo is no change that the Owner did not ask for, so it is not counted. In an `owner` Turn nothing changes.
- **The refusals.** Code refuses, with a reason for the model, when the id is unknown or its item is not listed, when the item was already undone, and when the state changed after the change. A Schedule changed when it is no longer active, when its `changedAt` time is not the stored one, or when its next due time has passed, so a Schedule that fired is refused. An Open Loop changed when its fields are no longer the stored closed fields, or when its `lastCheckedAt` time is not the stored one. So a close that a later close of the same fields replaced is a change too. The restore of the stored value or of the style rules is one transaction. The move of the Brief back with Quiet Hours and the mark that the item is undone are separate writes right after it, and code refuses an item that is marked, so an item is undone once. A refused undo changes nothing and gives no Receipt line.
- **The Turn Context Block.** The Owner message Turn lists the newest items that can still be undone, with their ids and the line of their Receipt item, up to `maxListedUndoItems` (first value 5). Code reads the stored inverses from the newest, 50 at a time, and checks the state of each with the same test as the undo, until the list is full or the inverses end. So an item that would be refused does not take a place. When the Owner message is a reply to a message of Billy, code finds the Turn that sent that message from the `ReplySent` entries of the Journal, with no limit on the age of the message. When that Turn has items that can be undone, the block names them.
- **The Receipt line.** A successful undo gives one item of the case `undone`, for example "Undone: Schedule cancelled". It is always in the Receipt of its Turn, as a `saved` item is. The line names the kind of change that was put back with words of code, never text of an input.
- **The metric.** A delivered `undone` item writes one data point of the kind `undo` in addition to its `receipt_item` point, in the layout of the Approval tap points. It holds the Owner Id, the Event id, and the tool of the change that was put back. The Journal entry of the revert (`ScheduleCancelled` or `OpenLoopOpened`) is its record.

### The system text

It names the undo tool and says that code adds one "Undone" line. It also tells the model to show no id (of an Approval, a Note, a Schedule, a Receipt item, or a call) to the Owner. Code does not filter ids ([#497](https://github.com/kacperborowieckb/billy/issues/497)). It tells the model that code adds these lines, that it must not write or repeat them, and that it must never say that a change of a "not done" or "not confirmed" line is done. It also says when "Done" and "Not confirmed" lines come.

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

The migration `receipt_undos` adds the table `receipt_undos`. A version before it ignores the table and the `undone` item: it cannot decode a stored Receipt that holds one, so a run that is not settled at the rollback fails when it reads its Receipt. A rollback does not undo the migration.

The inverses `RestorePreference` and `RestoreStyleRules` (#460) need no migration, but a version before #460 cannot decode a stored row that holds one. Each Turn of that version reads the listed rows for its Turn Context Block, so each Turn can fail while such a row exists. Stop the new version first, so that it writes no more rows. Then delete the rows of `receipt_undos` that hold these two inverses (`json_extract(inverse, '$._tag')` is `RestorePreference` or `RestoreStyleRules`), and check that none remain before the old version serves.

The inverse `RestoreSchedule` (#497) needs no migration, but a version before #497 cannot decode a stored row that holds it, so each Turn of that version can fail while such a row exists. Stop the new version first, then delete the rows of `receipt_undos` whose `json_extract(inverse, '$._tag')` is `RestoreSchedule`, and check that none remain before the old version serves. A stored Receipt of a run that is not settled can hold the `listedAs` field of a `done` item, which the old version ignores.

The migration `receipts` adds the table `turn_receipts` and widens the check of the row kind. It rebuilds `conversation_messages` and keeps its row counter. No stored row changes.

The rollback limit: a version before this record reads and sends the `receipt` rows, but it does not read `turn_receipts`. So a run that is not settled at the rollback sends its message without the lines, and stores no row for them. A rollback does not undo the migration.

A version of #453 cannot read a `done` or `unconfirmed` item. So a run that stopped at the refusal limit and is not settled at a rollback to that version fails when it reads its Receipt.

The listing of #500 needs no migration. A rollback to a version before #500 stops listing changes that the Owner asked for, but rows that the new version already marked as listed stay listed, and the old version accepts them. No stored data tells after settlement which calls had a Receipt item, because code deletes the `turn_receipts` row of a settled Turn. So the operator keeps these rows listed and accepts that these changes stay undoable until their state changes.

## Known limits

- The stop at the refusal limit lives in the running Turn, as its count of refusals does ([0039](0039-auto-review.md)). A Turn that starts again after a Restart or a reset before the send does not stop unless it reaches the limit again. Then it sends the text of the model with the "not done" lines, and no "done" line.
- `change_schedule` writes the Schedule and its `ScheduleChanged` Journal Entry also when each new value is equal to the old one. So such a call gets a `done` item at the refusal limit.

- The Open Loop test uses the `lastCheckedAt` time, so any later write to that Note makes the undo refuse, also a write that did not change the Open Loop.
- The undo of Quiet Hours also moves the Brief back, but only when the change moved it: the inverse holds `briefMoved`. The move back has the rule of the change: only a Brief that is still at the changed end moves, to the earlier end (the default end when no value was stored). A Brief that the Owner moved since then stays.
- Code writes an inverse right after the change, in a separate write. A reset between the two writes keeps the change and loses its inverse, so the Receipt item is refused as unknown. The undo and its mark of the item are also two writes. The inverses of #459 have the same limit.
- The undo of a change to the time zone, a Note, the Profile outside the style rules, or a Schedule other than a new or a cancelled one has no inverse.
- The undo tool is not in the tool set of a Scheduled Task Turn or a Proactive Turn, because [0072](0072-prompt-origin-and-agent-run-tools.md) fixes the small tool set of a run that an agent-written prompt starts, and a Scheduled Task Turn and a Proactive Turn list no items. "In every Turn" in the ticket means every Trust Level of an Owner message Turn, as in [0075](0075-write-classes.md).
- The side effects of the original change are not undone. An Open Loop that was closed may have changed a Brief that was already sent.

## Revisit if

- The Owner often has to tap or gets a refusal for an undo that they asked for after text from outside. Then give the reviewer the item line of the undo.

- A real model run shows that a reply repeats the lines, or says that a change of a line is done. The Eval Cases come with [#463](https://github.com/kacperborowieckb/billy/issues/463).
- The Owner often gets a line for a call that the model then made with success. Then match calls by their tool and target.
- The Owner needs the lines in the language of the chat.
- A change that the Owner asked for is undone by the choice of the model, with no software check of the Owner's intent. In a Turn with Untrusted Content, text from outside could steer the model to undo one of the listed changes. The undo only puts back an earlier state of the Owner's own data, it runs only while the state is as the change left it, and it needs the id of a listed change, so the harm is bounded. A Real Eval Case for it comes with the Evals ticket (#463), which is on hold.
