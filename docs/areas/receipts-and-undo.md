# Receipts and undo

The current rules for the record that code keeps of the changes of a run, for what the Owner is told about them, and for the undo of a change in words. Terms follow [CONTEXT.md](../../CONTEXT.md). The gate, the call classes, Auto-review, and its limits are in [approvals-and-trust.md](approvals-and-trust.md). Delivery, the Conversation, and Turn progress are in [conversation-and-turns.md](conversation-and-turns.md). The code is in `apps/agent/src/receipt`.

The design of the [Night Review](schedules-and-proactivity.md#night-review) is [decision 0114](../decisions/0114-night-review.md). The rules of its parts are in the docs that the table of that section names. The undo of a change of the Night Review ([The list of changes](#the-list-of-changes)) is built.

## Terms

- A **Receipt** is the record that code keeps of the changes of a run, from the recorded calls. The Owner does not see it. The model never writes or changes it.
- A **record line** is the line of an item, for example "Done: change to Quiet Hours, 23:00-07:00". Code uses it for the list of changes and for a queued send that has a button. No other message shows it.
- A **told sentence** is a plain sentence of code about an item that the Owner must know ([What the Owner is told](#what-the-owner-is-told)).
- An **item** is one change of a Receipt, with one record line. Each call with an item gives one item. A call of the style writer can give one item for each rule that it changed.
- The **case** of an item is one of `saved`, `undone`, `queued`, `done`, `unconfirmed`, or `not_done`.
- An **inverse** is a frozen call (or, for a change of several objects of a service, one frozen call for each), stored as data, that puts back the state from before one change.

## What is a change

- A **change** is a call that its tool declares as a change. The tool also gives the words for it.
- The words come from a fixed list in `receipt/tool-change.ts`, for example "new Note", "change to Quiet Hours", "undo of a change", and "change in a connected service".
- A read is no change. An offer of `make_proposal` is no change.
- A tool can read for some inputs, for example `settings` with op `quiet_hours` and no time, or with op `mutes` and `action: list`. Only an input that the tool can decode and that it declares as a read is a read. A call with an input that the tool cannot read is a change.
- `call_mcp_tool` is the exception, because only its input names the tool of the service. Code takes the tool kind from the MCP Catalog and the tool copy, also when the Connection is not ready. With no tool copy, code cannot know the class, so the call is no change.

## The cases

### `not_done`: a change that did not run

A change did not run when its recorded result says so:

- The reviewer refused it, or the gate denied it.
- Code did not draft its Approval or Proposal.
- The call failed, or an approved call failed.
- The service gave an error. An error of a service is a failed call, as the Approval message of such a call says.
- Code did not make the MCP call.
- A Side Session got a Server Question that it cannot ask.
- The style writer saved nothing (result `not_saved`). The line is "Not done: 1 save of a habit" ([identity-and-voice.md](identity-and-voice.md)).

The line is "Not done: <target>", or "Not done: 1 <words of the tool>" when the call has no target ([Targets](#targets)). The case holds in every run.

### No `not_done` item when code cannot know

Code gives no `not_done` item when it cannot know if the change ran. A `not_done` item would be a claim that code cannot prove. These calls are:

- A call whose result is not confirmed.
- An MCP call that timed out.
- An MCP call that failed on the way with no answer of the service.
- A disconnect that did not finish. Its Approval message says that it is not confirmed that it ran.

The Receipt holds a change that code cannot confirm as an `unconfirmed` item, in every run.

### `done`: a change that ran

- Outside the refusal limit, a change that ran gets a `done` item only when it is an undoable change that stores no Standing Instruction, does not need the Owner words (a Routine change), and has values that are not all from the Owner words ([approvals-and-trust.md](approvals-and-trust.md#value-source)). The line is "Done: <target>", for example 'Done: Reminder "Call the insurer", Thu 18:00' ([Targets](#targets)).
- A change whose values are all from the Owner words gets no item. The reply of the model says it.
- A call that changed nothing gets no item. Its output says so with `changed: false`, `alreadyKept: true`, `alreadySet: true`, or `alreadyClosed: true`. A successful call whose output says nothing about it counts as a change that ran.
- A cancel of a Schedule has its own `done` line, which quotes the stored text of a Reminder: "Reminder cancelled: <text>, <local due time>" or "Scheduled Task cancelled, <local due time>".
- `changes` op `undo` never gets a `done` item. Its success gives an `undone` item ([The undo tool](#the-undo-tool)).

- A call that a [Grant](approvals-and-trust.md#grants) covers has a `queued` item in every run: `Adds in 20 s: <Short line of the call>` (the effect of the Outcome declaration: `Adds`, `Changes`, or `Sends`). A send that nobody can take back shows this line with an Undo button that stops the send, and code edits the line when the send settles. A queued change that can be undone shows no line and no button: the Owner stops it or takes it back in words ([Outbox](approvals-and-trust.md#outbox)).
- In a Stored Script run, code tells each change in one plain paragraph to the Primary Channel, with no button and no model call ([Code mode](code-mode.md#stored-scripts), [#913](https://github.com/kacperborowieckb/billy/issues/913)).
- A Trigger Turn and a Scheduled Task Turn follow the rules of a message run. A Job Turn sends no message about its changes: the next message of the job names them, or the next Brief ([Background Jobs](background-jobs.md#calls-that-wait-for-the-owner)).

### `saved`: a change that Billy made by itself

A `saved` item holds in every run:

- A habit line for a change of a Learned Style Rule that the style writer saved. Its forms and the changes that get one are in [identity-and-voice.md](identity-and-voice.md).
- A Routine that Billy set up, because Billy chose details that the Owner did not state, such as the check-in time: "Routine set: <name>, check-in daily <HH:mm>". A repeated call that changed nothing gives no item ([routines.md](routines.md)).
- A Routine change, pause, hold, resume, or coaching op that ran with no tap: "Routine changed: <name>, version <n>", "Routine paused: ...", "Routine held until <date>: ...", "Routine resumed: ...", or "Coaching set: ..." ([routines.md](routines.md#owner-words)).
- A follow-up that Billy set by itself: "Follow-up set: <weekday> <local time> for <titles of the Open Loops>", for example 'Follow-up set: Thu 09:00 for "Call the insurer"'. A repeated call that changed nothing gives no item. The call gives no `done` item ([schedules-and-proactivity.md](schedules-and-proactivity.md)).
- A change of a Goal Plan that ran with no tap: "Goal Plan started: <goal>", or "Goal Plan changed", "Goal Plan paused", "Goal Plan continued", "Goal Plan ended", or "Goal reached, plan ended" ([goals.md](goals.md#in-the-chat)).
- A private addition that ran with no tap: 'Saved in Gmail: draft "Re: Our trip to Porto" <link>', or "Changed in Gmail: ..." for a change of an item that Billy made. The name is text of the service, and the link is there only when the service gave one of the declared origin. It has no undo, because the tool has no reviewed inverse ([mcp-connections.md](mcp-connections.md#private-additions)).

### `undone`: a successful undo

A successful undo gives one `undone` item, for example 'Undone: Schedule cancelled: Reminder "Pay Ana", Thu 09:00'. It is always in the Receipt of its Turn, as a `saved` item is.

### No item

- A call or a Server Question that waits for a tap gets no item.
- An action of a Choice that code did not start has no call, so it has no item. The Proposal message shows its state ([proposals.md](proposals.md)).
- Code does not match calls by their input, except for a fixed try.

### A fixed try

A failed call gets no `not_done` item when a later call of the same run fixed it. This covers the usual failed try of the model, for example a call with a wrong id followed by a call with the right id.

- Only a call of an undoable tool, of a tool that declares that it creates something new (`notes` op `add`), or of a tool that declares `coversEveryTry` (`call_mcp_tool`) can be a fixed try.
- A failed call is a call with an error result. A call that the reviewer or the gate denied (`execution-denied`) keeps its item, except for a `coversEveryTry` tool. A call that is not confirmed is not a failed try.
- For `call_mcp_tool`, a failed try is also a denied call and a call with the result `not_run` (code did not make it, or the service answered with an error). Its target is the Connection and the tool, whatever the arguments. When both calls name a service record and the records are not the same, the later call fixes nothing. The same holds for two calls with no record id whose titles are not the same, such as two new events. A failed try with no later success of the same Connection and tool keeps its line.
- A success is a later call of the same tool with the result `ran`, `changed_nothing`, or `listed_as_saved`.
- Each tool declares its target, "the same thing":

| Tool | Target |
| --- | --- |
| `notes` op `close_loop` | The Note id, or "several" for a set |
| `notes` op `change` | The Note id |
| `schedules` op `cancel` | The Schedule id, or "several" for a set |
| `schedules` op `change` | The Schedule id |
| `update_profile` | The action, and the text or the entry id, or "several" for a set |
| `schedules` op `set` | The Action (kind, and text or prompt), the Note, and the set of Open Loops |
| `settings` with op `mutes` | The whole input: op, action, scope, kind, the set of Open Loops, and the set of Goal Plans |
| `settings` with op `brief` | The op and the kind of change (off, on or a new time, content, or an extra Brief) |
| `settings` with each other op | The op, because each has a single stored value |
| Each change op of `routines`, and `goals` op `start`, `change`, `pause`, `continue`, and `end` | It creates something new, so any later success of the same op fixes a failed try |
| `call_mcp_tool` | The Connection and the tool |

- A tool also declares when a failure is a miss of its target:
  - `notes` op `close_loop`: an unknown Note, or a Note with no open Open Loop.
  - `schedules` (op `cancel` and `change`): no active Schedule has the id.
  - `notes` op `change`: the Note to change is unknown. An unknown Note to link or unlink is no miss.
  - `schedules` op `set`: an unknown Note.
- A failed call that missed its target is fixed by any later success of the same tool.
- A failed call of another kind, for example a past due time or a refused limit, is fixed only by a later success on the same target. So a failed Reminder for one text followed by a success for another text keeps its line.
- A tool that creates something new has no target before it exists. A failed `notes` op `add` call is fixed by any later successful `notes` op `add` call of the same run, whatever its text.
- A failed call with no later success keeps its item.

## Targets

A record line names its target: the record that the call changes, not only the kind of change.

- Each tool gives the label of its target from its resolve step. Each undoable tool gives one, and a test fails for an undoable tool with none.
- Examples: `Reminder "Call the insurer", Thu 18:00`, `change to Note "Groceries"`, `change to Note "Plan a dinner", now "Plan a lunch"` (an edit that changes the title), `close of the Open Loop "Renew the passport"`, `change to Quiet Hours, 23:00-07:00`, `change to Routine "Reading"`, `change in Notion`.
- A label quotes only text of a stored record: the first line, at most 60 characters. A call that did not run never quotes the new text that the model gave. So the line of a new record that was not made names only its kind and time, for example "Not done: new Reminder, Thu 09:00", and "Not done: 1 new Note".
- The text of a new record that was made is stored text, so its line quotes it, also when the model wrote the words and also in an `untrusted` run. The Owner must see what was stored.
- A label never holds the prompt of a Scheduled Task, an argument of a call of a connected service, or a name from a server. A call of a connected service names only the service from the MCP Catalog.
- Each tool also gives the change in spoken words: a verb, what it changed in the words of the Owner, and the names that a text can use for it, for example "change", "your quiet hours to 23:00-07:00", and the times. The told sentence comes from them. With none, code uses the words of the kind (`receipt/words-of-change.ts`).
- A label and its spoken words are for the Owner only. The `receipt` row, the Write-back, and the list of changes that can be undone hold no label.
- For a call that ran, code stores the label before the change, in the same transaction (table `turn_target_labels`). For a call that did not run or is not confirmed, code resolves the input again when it makes the Receipt.
- When code cannot resolve the target, for example an unknown id or a refused limit, the line names the kind: "1 <words of the tool>".

## Form

- One record line for each item, in English.
- The forms are "Done: <target>", "Not confirmed: <target>", and "Not done: <target>" (with "1 <words>" in place of a target that code does not know), or the own line of a tool: a `saved` line, an `undone` line, or the cancel line of a Schedule.
- A line holds words of code and the label of its target. It never holds a reason of the reviewer or text of a reply of the model.
- A habit line holds the text of the Learned Style Rule.
- Code removes end punctuation and spaces (`.,;:!?`) from a text that it quotes in the middle of a line. So "Reminder cancelled: Call the dentist, Thu 10:00" has no "dentist.,".
- Order: the `saved` lines, then the `undone` lines, then `done`, then `unconfirmed`, then `not_done`. In each group, the lines are in the order of the calls.

## What the Owner is told

Billy says a change once, in its own sentence. Code adds a told sentence only in these cases ([0146](../decisions/0146-messages-show-no-receipt-lines-and-no-control-buttons.md)):

| Item | Told sentence | When code adds it |
| --- | --- | --- |
| `done`, `saved`, or `queued`, with a value that is not from the Owner words, or a private addition | "I moved the reminder "Pay Ana" to Thu 09:00." or, for `queued`, "I will add ... in 20 seconds." | The text of Billy holds no name of the changed record, and no sentence with the day and the time of a Reminder. For a Scheduled Task or a follow-up, the time of day is enough |
| `not_done` | "I could not move the reminder "Pay Ana"." | Always, also when the model says that the change is done |
| `unconfirmed` | "I am not sure that I moved the reminder "Pay Ana"." | Always |
| `undone` | None | Never. The reply of Billy says it |

- **Housekeeping** is a change that Billy makes for itself: a style rule, a follow-up, a Schedule of a Proactive Turn, and an Open Loop that it closes when the Owner did not ask for the close (`onYourOwnInitiative` of `notes` op `close_loop`; without it, the close is told). It gives no told sentence when it failed, and none when it ran in a run that read no outside text. A follow-up has no name of its own, so the text must hold its time: "I set Thu 09:00 as the time to look again at "Buy a gift"."
- **The name check** compares whole words, with no regard to capital letters. A time counts in its 24-hour and its 12-hour form, and "9:00 pm" does not name 09:00.
- **Form.** The sentences are one paragraph after the text of the model, in the same message, with no button. Equal sentences come once with their number ("I could not save a note, 4 times."). Each different sentence comes, with no limit: first the changes that ran, then the failed and unconfirmed ones. A message with an empty text holds them alone. The words are English and never "Open Loop", "Goal Plan", "Schedule", or "Receipt".
- **A sentence quotes** only text of a stored record, as a [label](#targets) does. For a failed or unconfirmed change in a service, it quotes the name of the record, or the sender of a mail, that code read before the call ("I could not change "Dentist" in Google Calendar."). When code read none, it names only the service, because the arguments of a call that did not run are text of the model.
- **No reaction and no silence.** A run with an item to tell delivers a text message. Code refuses `react` and `stay_silent` in it, and tells the model to name the change. A run with only silent items can end with a reaction. A run without Owner words can then also stay silent.
- **At the refusal limit** and in a Stored Script run, code tells every change, also one in the Owner words, because no text of the model names it.
- **A queued change that fails later, or that a pause of the own work withdraws,** has no message to edit. Code then sends one plain message with the `not_done` or `unconfirmed` sentence to the Primary Channel.
- **The one line with a button** is that of a queued send that nobody can take back.

## Where code makes it

- A Receipt is a function of the recorded calls of the run.
- Code computes it when it keeps the finished steps of a Turn, in one transaction with them, and keeps it in Turn progress (table `turn_receipts`). A Turn that stops at the step limit computes it from the steps that it has.
- So the Receipt holds what the stored history holds. A Restart drops the answer, and with it a denial that Turn progress did not keep. A failed call that finished is a completed step of the new run, so its item stays. The same holds after a reset during the model run.
- A Receipt works in an Owner message Turn, in the reply Turn after an answer, in a Scheduled Task Turn, and in a Proactive Turn.
- A Proactive Turn that fails sends no message, so it sends no Receipt ([schedules-and-proactivity.md](schedules-and-proactivity.md)).

## Delivery

- Delivery appends the [told sentences](#what-the-owner-is-told) to the text of the run: the reply, also a reply that Approval buttons follow, and the failure notice. The messages with the Approval buttons hold none.
- Recovery after a reset reads the same Turn progress. So it sends the same text, and it sends nothing twice.

## The refusal limit

A Turn that stops at the refusal limit of Auto-review sends no text of the model ([approvals-and-trust.md](approvals-and-trust.md)). It sends the fixed line and then the [told sentences](#what-the-owner-is-told). They name each change that ran, that failed, or that code cannot confirm. So the fixed line hides no change.

- A change that ran gets a `done` item. This includes a change that the Owner asked for and a change of an earlier step that ran with no review.
- A change that code cannot confirm gets an `unconfirmed` item. It can have run, so code tells it, and the sentence claims nothing that code cannot prove.
- A change that did not run gets its `not_done` item.
- A successful call that changed nothing gets no item.
- The `saved` and `undone` items stay.
- The stored rows are the fixed line as the reply and the `receipt` row. The Approval buttons of the same step still go with the message.
- The rule holds for a run that stops at the limit, also when it then fails and sends the failure notice. It does not hold for the failure at the step limit of a run that started again after a reset.

## In the Conversation

- The Receipt is one row of the kind `receipt`, after the reply of the Turn. Its Trust Level is `owner`.
- The row does not hold the sentences that the Owner got. Code writes a text for the model from the same items, with one sentence for each case in the order of the lines: `(Receipt: what code recorded for this run. The Owner does not see it. Done: <name>, <name>. Not done: <name>.)`. The labels are `Saved`, `Undone`, `Done`, `Not confirmed`, and `Not done`.
- A name is the tool name of code, with the catalog id of the Connection in brackets for a call of a connected service. For a `saved` or `undone` item, it is a short code name with its id, for example `follow-up Schedule <id>` or `Schedule cancelled (u12)`.
- Turn progress keeps the Receipt, so recovery writes the same lines and the same row.
- The Write-back of a Side Session holds the same text.
- A failed Owner message Turn stores the row after its failure notice. A message that the Channel refused stores no row. Recovery after a send that the Channel did not confirm stores no reply and no row.
- A reply with a Receipt and no text of the model gets no reply row, so it leaves no row of model text.
- Later requests send the row like each other row, so the request prefix stays append-only.

## The system text

- It tells the model to say each change once in the words of the Owner, to name a change with an outside value exactly, and to write no status line.
- It says that code adds a sentence about each change that did not run or is not sure. That such a change is not done follows from the [one rule for honest results](conversation-and-turns.md#the-system-text).
- It tells the model to show no id to the Owner: not of an Approval, a Note, a Schedule, a Receipt item, or a call. Code does not filter ids.
- It names the undo tool, says what can be undone, and tells the model to say in one short sentence what is back. The list of what can be undone comes from `receipt/undoable-change-words.ts`, which has one entry for each inverse of [What can be undone](#what-can-be-undone) and, for `RestorePreference`, one for each preference.

## The metric

- Code writes one Operator metric data point for each item of a run whose message or reaction the Channel did not refuse, and of a run that stayed silent: the kind `receipt_item`, the case, the Owner Id, the Event, the tool, and the catalog id of the Connection. The layout is that of the Approval tap points.
- For a call of a connected service, the tool is the name of the tool of the service.
- A point holds no argument and no result.
- A delivered `undone` item also writes one point of the kind `undo` with the tool of the change that was put back.
- A reset between the send and the point loses the point.

## Undo

The Owner undoes a change in words, for example "undo that". A message has no Undo button, but the [buttons of earlier messages](#the-buttons-of-earlier-messages) still work. The model only finds the item. Code puts back exactly that change.

### What can be undone

| Change | Inverse | What was put back | Journal Entry of the undo |
| --- | --- | --- | --- |
| A new Schedule (`schedules` op `set`) | `CancelSchedule`: Schedule id, `changedAt` | "Schedule cancelled" | `ScheduleCancelled` |
| A cancelled Schedule (`schedules` op `cancel`), or the Brief turned off (`settings` op `brief`) | `RestoreSchedule`: Schedule id, `cancelledAt`, kind (`Brief` for the Brief, `Reminder` for a `SendText` Action, else `Scheduled Task`), and `more` for the others of a set | "Reminder put back", "Scheduled Task put back", "Brief put back", and for a set "Reminders put back", "Scheduled Tasks put back", or "Schedules put back" | `ScheduleChanged` |
| A changed Schedule (`schedules` op `change`) | `RestoreScheduleEdit`: Schedule id, the Action, Prompt Origin, due time, and repeat rule before and after the change, and `changedAt` | "Schedule put back" | `ScheduleChanged` |
| The time zone (`settings` with op `time_zone`) | `RestoreTimeZone`: the earlier stored value with its source (absent when no value was stored), the stored value after the change with its `changedAt` time, the new zone, and for each repeating Schedule that the change moved its id, rule, earlier zone, earlier due time, and `changedAt` | "Time zone put back" | `OwnerPreferenceChanged` with the value `restored`, `ScheduleChanged` for each Schedule that moves back |
| A Profile fact, added or removed (`update_profile`) | `RestoreProfileEntry`: the entry (id, source, text, `addedAt`, source Event id) and whether the call added or removed it, and `more` for the others of a set | "Profile put back" | `ProfileEntryRemoved`, `ProfileEntryAdded` |
| A set, changed, or deleted [Contact Detail](contact-details.md) (`contact_details`) | `RestoreContactDetail`: the name, the id of the value that the call set, and the id of the value that it ended, with no value. It runs only while nothing changed since | "Contact Detail removed" for a first value, else "Contact Detail put back" | `ContactDetailEnded`, `ContactDetailSet` |
| A new Note (`notes` op `add`) | `RemoveNote`: Note id, the stored text, Trust Level, Open Loop, `lastCheckedAt` time, and links (Note id and link date) | "Note removed" | `NoteUpdated` with the change `removed` |
| A log, a correction, a delete, or a confirm of Routine entries (`routines` with `log`, `correct`, `delete_entry`, or `confirm`) | `RestoreEntries`: for each entry, the stored entry with its revisions and Check-in answers before the change and after it (absent when no entry existed) | "Log removed", "Correction removed", "Entry put back", "Log back to draft" | None |
| A closed Open Loop (`notes` op `close_loop`) | `ReopenOpenLoop`: Note id, the earlier fields (kind, due time), and the closed fields (kind, due time, reason, the `lastCheckedAt` time that the close wrote), and `more` for the others of a set | "Open Loop opened again", "Open Loops opened again" | `OpenLoopOpened` |
| An edit of a Note (`notes` op `change`) | `RestoreNote`: Note id, the text, Trust Level, and Open Loop before the edit, the same fields after the edit with the `lastCheckedAt` time that the edit wrote, and the links that the edit added and removed (Note id and link date) | "Note put back" | `NoteUpdated` with the change `restored`, and `OpenLoopOpened`, `OpenLoopChanged`, or `OpenLoopClosed` when an Open Loop comes back in another state |
| A replace of a Note by another Note (only the Night Review makes one, see [Replaced Notes](conversation-and-turns.md#replaced-notes)) | `RestoreReplacedNote`: the id and the text of the Replaced Note, the id, the text, and the `lastCheckedAt` time of the replacing Note, and the links that the replace added (Note id and link date) | "Note put back" | `NoteUpdated` with the change `restored` |
| Quiet Hours, the Budget, the Identity Preset, the Detail Level, a mute or an unmute, a pause or a resume of own work | `RestorePreference`: the key, the earlier stored value with its source (absent when no value was stored), the stored value after the change with its `changedAt` time, and `briefMoved` | "Quiet Hours put back", "Own work put back", "Budget put back", "Identity Preset put back", "Detail Level put back", "Mute put back" | `OwnerPreferenceChanged` with the value `restored` |
| A new Routine (`routines` with `set_up`) | `DeleteRoutine`: Routine id, `changedAt` | "Routine removed" | `ScheduleCancelled` for its Check-in |
| A changed, paused, held, or resumed Routine (`routines` with `change`, `pause`, `hold`, or `resume`) | `RestoreRoutine`: Routine id, the version after the change, the earlier version, name, and Tracker version, and the time zone | "Routine put back" | `ScheduleChanged` when the check-in time moves back |
| A coaching op (`routines` with `coaching`) | `RestoreCoaching`: for each of `coaching_level` and `muted_coaching_signals` that the call changed, the earlier stored value with its source and the value after the change with its `changedAt` time | "Coaching put back" | `OwnerPreferenceChanged` with the value `restored` |
| A changed [Billy Page](billy-pages.md#change-a-page) (`billy_pages` with `change`) | `RestorePageVersion`: page id, the version before the change, and the version that the change made | "Page change put back" | None |
| One or more deleted Billy Pages (`billy_pages` with `delete`) | `RestorePage`: page id, the ids of the other pages of the same call, and the time of the delete | "Page put back", "Pages put back" | None |
| A write of a connected service whose Reviewed Profile names an inverse ([mcp-connections.md](mcp-connections.md#the-undo-of-a-service-write)), today a new Google Calendar event, a new Notion page (to the trash), a Notion property change (old values back), and a Gmail label change (each changed mail gets its earlier labels back) | `ReverseServiceChange`: catalog id, the tool of the change, the inverse tool, its arguments, and the arguments of more calls of that tool when the change has several objects | "Service change reversed" | `McpToolCalled` |
| A style rule change of the style writer (`learn_style`) | `RestoreStyleRules`: the ids of the added rules, the earlier rules that the call removed or replaced (id, source, text, `addedAt`), and the ids of all style rules after the call | "Style rules put back" | `ProfileEntryAdded`, `ProfileEntryRemoved` |
| A new or changed Goal Plan (`goals` with `start`, `change`, `pause`, `continue`, or `end`) | `RestoreGoalPlan`: the Goal Plan id, its version after the change, and its earlier content (for a new plan, the same content as an ended plan) | "Goal Plan ended" for a new plan, else "Goal Plan put back" | `GoalPlanChanged` with the change `put_back` |
| A new, changed, or stopped Planned Job (`goals` with `plan_job`, `change_job`, or `stop_job`) | `RestorePlannedJob`: the Goal Plan id, the id of the job that the call opened, and the id of the one that it closed. It runs only while nothing changed since and the time of the earlier job is not over | "Planned Job removed" for a first one, else "Planned Job put back" | `ScheduleCancelled` and `ScheduleSet` |
| A corrected or deleted entry of a Work Log (`work_log`) | `RestoreWorkLogEntries`: the rows before the change, and the time of a correction. It runs only while no later change touched them | "Work Log put back" | None |

- A [set of records](approvals-and-trust.md#several-records-in-one-call) in one call has one inverse and one item, so one undo puts back all of them.
- A mute and an unmute change the one stored value `muted_proactive_messages`, so an unmute is undone like a mute.
- A call of `learn_style` is one undoable change, so a call that made several rule changes is undone as a whole. Its items share one id.
- A follow-up that Billy set by itself is a new Schedule, so the Owner can undo it like any new Schedule, or cancel it with `schedules` op `cancel`.

### The inverse

- A local undoable tool stores one inverse when its call ran and changed something, in the same transaction as the change. So a reset cannot keep the change and lose its inverse. If code cannot store the inverse, it rolls back the change.
- The table `receipt_undos` holds the inverses, keyed by the Turn Event id and the tool call id. Each row has a counter, a `listed` mark, the line for the model, and an `undoneAt` time.
- A write of a connected service happens outside the database. Code stores its inverse right after the result of the service, so a reset between the two keeps no inverse.
- A call that did not run, did not change anything, or is a fixed try has no inverse and is not listed. A `schedules` op `change` call that leaves each field as it was changes nothing here.

### Listing

- When code keeps the Receipt of a Turn, it marks as listed the inverses of the changes that the finished steps hold, and it unmarks the other inverses of that Turn. It keeps the listing in the same transaction.
- A change that the steps hold is a `done` or `saved` change of any scope. The scope of the Receipt decides only which lines the Owner gets, not which changes can be undone.
- A call that a tap ran (a Choice of a Proposal, or an Approve) is listed when it ran and stored an inverse. Its inverse is kept with the Turn that drafted the call. So `confirm`, which only a tap runs, can be undone.
- So a change with no item is undoable in words like a change with one. An Owner expects "undo that" to work right after any change, also one that they asked for.
- The listed line names only the kind of the change, for example "Done: 1 change to Quiet Hours", and no label. The listed line of a cancel names only the kind and the time, for example "Reminder cancelled, Thu 10:00", and never the text of the Reminder.
- The listed line of a `saved` change is its `saved` line without the label. Code joins the lines of one `learn_style` call with "; ".
- The item id is `u` and the counter, for example `u12`.
- A change of the [Night Review](schedules-and-proactivity.md#night-review) belongs to no Turn and no tool call, so it is never marked as listed. Its row has the change id as the Event id and the fixed call id `night-review`.

### The Turn Context Block

- The Owner message Turn lists the newest items that can still be undone, with their ids and their lines, up to `maxListedUndoItems` (5).
- Code reads the listed inverses that are not undone from the newest, 50 at a time, and checks the state of each with the same test as the undo, until the list is full or the inverses end. So an item with a changed state does not take a place. The list does not check the limits of the [Refusals](#refusals), so an item that a limit refuses can be in the list.
- When the Owner message is a reply to a message of Billy, code finds the Turn that sent that message from the `ReplySent` entries of the Journal, with no limit on the age of the message.
  - The items of that Turn that can still be undone come first in the list, and a line says that an undo of "that" means these items.
  - When that Turn held only items that were already undone or that can no longer be undone, a line tells the model not to undo another item and to say that it cannot be undone.
- The list also holds each call that still waits in the Outbox, first, with the id `o` and the number of the send. An undo of it stops the send. After the send, the same id gives the undo of the call.
- The section tells the model to ask which change the Owner means when more than one line fits.

### The list of changes

The Owner can ask what Billy changed, for example "what did you change?", and undo a change of the list, also days later.

- **The tool.** The `Read` tool `changes` op `list` (`receipt/list-changes-tool.ts`) lists the changes that Billy made in the chat, in jobs, and at night, the newest first, 10 at a time, with the total count and the offset of the next page. It is in the tool set of the main Conversation only. A Side Session does not get it, and a Proposal cannot hold it.
- **Each entry** has the local date and time, where the change was made (`madeIn`: `chat_or_job` or `night`), what changed, and the undo state: `can_be_undone`, `undone`, `changed_since`, or `cannot_be_undone`. Code checks the state with the same test as the undo. An undone change stays in the list.
- **A change with an inverse** also has the label of the item ([Targets](#targets)) and the undo item id. The label comes from the inverse. It is the current text of the item, so it is inside the Untrusted Content marker when the item is `untrusted`. The text of a Reminder or a Scheduled Task and the earlier name of a changed Routine always have the marker, because no record says where that text came from. A change in a service names only the service and the tool. A marked text in the list is outside text of the Turn for the [tap rule](#when-an-undo-in-words-waits-for-the-owner).
- **A change with no inverse**, for example a sent mail, has the words of its Receipt line, in the Untrusted Content marker when they hold text of a service, and the time of the step that made it. Code keeps them in the table `changes_without_undo` when it lists the changes of a Turn, in the same transaction. A call that a tap ran is in the list one time, also when the Turn of the card and the Turn of the answer both hold it.
- **A change of the night** also has the reason and the Note ids. A Goal Plan that the night started is in the list too, and its undo ends the plan. A replace gives `replacedBy`, the text of the replacing Note at the time of the replace. A new kind of night change needs only its words in `night-review/night-change-words.ts`.
- **Follow-up Habits.** The result also has `followUpHabits`: each active [habit](schedules-and-proactivity.md#follow-up-habits), the share of useful follow-ups and the number of clear labels of its time and of all other times, and the undo item id. Code counts the numbers at the call. A habit that the run removed itself stays in the list of changes as `changed_since`.
- **The undo** is `changes` op `undo` with the id from the list, with its usual [tap rule](#when-an-undo-in-words-waits-for-the-owner) and its usual [refusals](#refusals).
- The short list of the Turn Context Block leaves the changes of the night out, so "undo that" still means the last change in the chat.
- **An undone change is not made again.** The rules of each kind are in [The memory step](schedules-and-proactivity.md#the-memory-step) and [Follow-up Habits](schedules-and-proactivity.md#follow-up-habits).
- After a Forget, the list holds no id and no text of the forgotten item ([storage-and-forget.md](storage-and-forget.md)).

### The Brief names the changes of jobs

- Code adds to the Brief one plain sentence for each change of a [Background Job](background-jobs.md#calls-that-wait-for-the-owner) that no message of the job named before (`background-job/untold-job-changes.ts`). The Run block tells the model only that code does this, with no text of a change. When the model writes no text, the message is the sentences alone.
- **Once.** The Brief marks the changes that it carries (`told_in`), so no job message tells them at the same time, and it marks the time when it was sent (`shown_at`), also after a reset that follows the send. A Brief that failed leaves them due. The next Brief deletes the rows that were shown.
- **Scope.** A job tells each change that it made, also one that the Owner asked for, because the Owner did not see the run. Housekeeping is silent as in each other run.
- The Write-back of the Brief names the job ids, so the Forget of a job finds the Brief that quotes it.
- The Brief does not name an Open Loop that the Night Review closed ([the close of an Open Loop](schedules-and-proactivity.md#the-close-of-an-open-loop)).

### The undo tool

- `changes` op `undo` takes the id of one item. Code runs the stored inverse of that item once.
- Its call class is `Lasting`.
- It is in the tool set of the main Conversation: the Owner message Turn and the reply Turn after an answer. A tap on an Undo button runs it too. A Side Session, a Scheduled Task Turn, and a Proactive Turn do not get it.
- A Proposal cannot offer an undo as an action, because the Owner undoes in words ([proposals.md](proposals.md)).
- Its Receipt: success gives the `undone` item. A failure or a denial of the gate gives a `not_done` item, so the Owner is told that the undo did not run.

### Refusals

Code refuses, with a reason for the model, and changes nothing:

- The id is unknown, or its item is not listed and is no change of the Night Review.
- The item was already undone.
- The state changed after the change:
  - A Schedule changed when it is no longer in the state that the change left, when its `changedAt` time is not the stored one, or when its next due time has passed. So a Schedule that fired is refused.
  - A changed Schedule is also refused when its Action, due time, or repeat rule is not the one that the change left, or when it was a one-time Schedule whose earlier due time has passed.
  - The time zone is a stored value. A later change of a moved Schedule does not refuse the undo of the time zone.
  - A new Note changed when its text, Trust Level, Open Loop, `lastCheckedAt` time, or set of links is not the stored one, when the Note is gone, or when an active Schedule is about it. So the Owner cancels a Reminder of the Note before the undo of the Note.
  - While a replace stands, an undo of the capture or of an earlier edit is refused for both Notes. An undo of the close of an Open Loop is refused for the Replaced Note. After the undo of the replace, these undos work again.
  - A replace changed when the replacing Note was changed (its `lastCheckedAt` time) or is now a Replaced Note too, or when a link that the replace added is gone or was added again.
  - A Routine entry changed when the entry, its revisions, or its Check-in answers are not the ones that the change left. A deleted entry also refuses the undo when its Routine is gone or another answer took its Check-in slot.
  - An added Profile fact changed when the entry is gone. A removed fact changed when the Profile has a fact with the same text again.
  - An Open Loop changed when its fields are no longer the stored closed fields, or when its `lastCheckedAt` time is not the stored one. So a close that a later close of the same fields replaced is a change too.
  - An edited Note changed when its text, Trust Level, Open Loop, or `lastCheckedAt` time is not the one that the edit left, when a link that the edit added is gone or has another link date, or when a link that the edit removed is back. So a later edit of the Note refuses the undo. Edits in the same clock tick have the same times, so then only a difference in these fields or links refuses it.
  - A stored value changed when the value or its `changedAt` time is not the stored one. So any later write to the key refuses the undo, also a write of the same value.
  - A new Routine changed when it has an entry, a version other than 1, or a `changedAt` time that is not the stored one.
  - A changed, paused, held, or resumed Routine changed when its version is not the version that the change made. Entries logged after the change do not refuse the undo, because each entry keeps its Tracker version.
  - A changed Billy Page changed when its version is not the one that the change made, or when it is deleted. A deleted page changed when it is there again. A deleted set changed when no page of it is still deleted by that call.
  - A set of cancelled Schedules, closed Open Loops, or removed Profile facts changed when each record of it changed. When only some changed, the undo puts back the others, and its result says how many stayed (`notPutBack`), so Billy tells the Owner. A record that cannot come back for another reason, such as a limit, refuses the undo of the whole set.
  - A coaching op changed when the value or the `changedAt` time of either coaching preference that it changed is not the stored one.
  - The style rules changed when their ids are not exactly the stored ids after the call. So any later change to a style rule refuses the undo, also of an unrelated rule, because a rule that is put back could then break the limits of the Profile.
- A put back Schedule would go over `maxActiveScheduledTasks` (for a Scheduled Task) or `maxActiveAgentSchedules` (for a Schedule of `setBy: agent`). The reason says that code could not undo it. The same holds for a changed Schedule that would become a Scheduled Task again.
- A put back Profile fact would go over `maxProfileCharacters`. The reason says that code could not undo it.

A refusal gives a `not_done` item, as for each other change. A later undo of the same run that works fixes it.

### The run of an undo

- The undo of a service write sends one call to the service, or one for each changed object, outside the database (for a repeat after a reset, see [mcp-connections.md](mcp-connections.md#known-limits)), and marks the item as undone only after the service confirmed it. Its state check is the pin of the inverse tool.
- For a local change, the check of the state, the restore, and the mark that the item is undone are one transaction, also for `RestoreCoaching`, which puts back both coaching preferences or neither.
- A `RestoreNote` puts back the text, the Trust Level, and the Open Loop, and removes an Open Loop that the edit made on a Note with none. It removes the links that the edit added and adds the links that the edit removed, with their earlier link dates.
- A `RestoreReplacedNote` clears the reference to the replacing Note and removes only the links that the replace added. It changes no text.
- A `RemoveNote` deletes the Note with its Open Loop and links. A cancelled or completed Schedule that was about the Note stays, with no Note.
- A `RestoreEntries` puts back each entry with its revisions and Check-in answers, or removes an entry that the change added.
- The put back Schedule is the same stored row, so its kind, text, next due time, recurrence, origin, and Open Loop links are the stored ones.
- A `RestorePreference` puts the earlier value back, or removes the stored value when none existed before, so the default applies. For `own_work` it stores `on` in that case, because the time of the resume must stay known ([own-work.md](own-work.md)).
- The undo of a changed repeating Schedule uses its earlier due time, or the next occurrence of the earlier rule when that time has passed.
- The undo of the time zone also moves back each Schedule that the change moved, when it is still active, with the same repeat rule, in the new zone. It gets its earlier due time when it did not change since the move and that time did not pass, and else its next occurrence in the earlier zone. A moved one-time Reminder gets its earlier due time and zone back only when it did not change since the move. A held due time stays. The Brief that the first time zone created stays.
- The undo of Quiet Hours also moves the Brief back, but only when the change moved it (`briefMoved`). Only a Brief that is still at the changed end moves, to the earlier end (the default end when no value was stored). A Brief that the Owner moved since then stays.

### When an undo in words waits for the Owner

An undo is not undoable itself, so its tool is `Lasting`. Its Owner tap is `UnlessInOwnerWords` ([Approvals and trust](approvals-and-trust.md#owner-tap), [0145](../decisions/0145-an-undo-in-the-owners-own-words-needs-no-tap.md)).

- **It runs at once** when the Turn has words that the Owner wrote and no outside text of its own. Outside text of earlier Turns does not count.
- **It waits for a tap** when the Turn has outside text of its own: a forwarded message, a quoted message, `untrusted` File text, or a tool result that is `untrusted`, for example a mail. It also waits when the Turn has no words of the Owner.
- An undo that waits is a Pending Approval with the text `Undo: <what the undo puts back>`, for example `Undo: Quiet Hours 23:00-07:30 → 23:00-07:00`. A tap runs it. When code cannot find the item, the text is `Undo a change`.
- An undo gets no review. After the [refusal limit](#the-refusal-limit) of Auto-review, the gate denies it as each other change of the run.
- A denial of the gate gives no run and a `not_done` item.
- An undo does not add to the count of unasked changes.
- A press on an Undo button of an earlier message is the tap, so it runs the undo at once.

### The words of the reversed change

`reversedChangeWordsOf` writes the words of the Approval text from the stored inverse of the item.

- They hold no outside text. They name only counts, enum values, times, and numbers. Code never uses the free-text stored values that a model may have written after it read outside text: the kind of an Open Loop, the text of a style rule, the kinds of a mute, and the prompt of a Schedule.
- When code cannot decode a stored value, the text is "the default", "an earlier value", or "a value that changed".

## The buttons of earlier messages

No new message has an Undo button, except a queued send that nobody can take back. The rules here hold for it and for the messages that were sent before [0146](../decisions/0146-messages-show-no-receipt-lines-and-no-control-buttons.md).

The `Revoke` button of a [Grant](approvals-and-trust.md#grants) uses the same press path, table, and message edit. It runs no tool. The `Stop` button of a [Background Job](background-jobs.md#stop) (item id `j<job id>`) uses them too: it calls `stopBackgroundJob` and goes away when the job has ended. The buttons `Stop`, `Done`, and `Keep going` of a [Goal Plan](goals.md#in-the-brief) in the Brief (item ids `s<plan id>`, `d<question id>`, and `c<question id>`) use them too, and so do `Show me`, `Add to calendar`, `Yes`, `Start`, `Details`, `Not now`, and `No` of a [Goal Help](goals.md#goal-help) (item ids `h<help id>`, `a<help id>`, `y<help id>`, `w<help id>`, `i<help id>`, `q<help id>`, and `z<help id>`).

- An earlier message has one button for each undoable line that it shows.
- With one button, its label is "Undo". With more, each label is "Undo: <target>", cut at 40 characters.
- Telegram holds the callback data `undo:<item id>`, for example `undo:u12`, on the last message part of the text. The app holds the buttons on the `BillyText` item. A Telegram message with buttons has a copy in the app with the same buttons.
- A tap is an `UndoPressed` Event, one for each Channel and press id. Code runs `changes` op `undo` for the item as a tapped call with the Trust Level `owner`, with no model call and no Auto-review. The [refusals](#refusals) of the undo hold.
- Code answers the press: "Undone", "This is already undone", "This changed after, so I cannot undo it", "This can no longer be undone", or "I could not undo it. Tap again to retry."
- When the item is undone, code edits every message that has its button (table `undo_messages`): "Done: <target>" and each other line of the item become "Undone: <target or line>", and the button goes away. The other buttons stay.
- A successful tap adds one `receipt` row to the Conversation with the code name of the undone change, and writes the `receipt_item` and `undo` data points.

## Known limits

- The undo of an unlink fails, and changes nothing, when the undo of its capture removed the other Note first.
- The undo of a new Note is refused after a later write to the Note, also when an undo of that write put the Note back, because the `lastCheckedAt` time differs.
- The list of changes does not hold a change that code could not confirm. It also does not hold a change with no inverse, or a Goal Plan of the night, from before [0145](../decisions/0145-an-undo-in-the-owners-own-words-needs-no-tap.md).
- An undo in words edits a message of a queued send. It does not edit an earlier message with a "Done" line: a later tap on that button says "This is already undone" and edits the message then.
- A tap waits for a Turn that runs, so its notice can come too late for Telegram to show it. The edit of the message still shows the result.
- A reset between a send and its record keeps the buttons, which still undo, but code cannot edit that message.

- The target of `call_mcp_tool` ignores the arguments. A refused create of one event followed by a success for another event with the same title drops the `not_done` item of the first, also when the times differ: a second try often has a corrected time. The repository owner chose this target.
- Code checks that a text names a change, not that it says the right thing about it.
- One sentence that holds the day and the time of a Reminder names it. So a sentence about something else at that same day and time hides the change, and one Reminder can stand for another one at that moment. A Scheduled Task and a follow-up need only the time of day.
- Code knows the day only in English, such as "Sunday", "13 June", or "tomorrow". For other words, such as "every day", the sentence of code repeats the change.
- The name of a Note, a Profile fact, or a Work Log entry is its whole first line. A normal reply seldom holds that line, so the sentence of code can repeat the change.
- The Eval Cases `ability-undo`, `ability-stop-watch`, and `ability-names-change` check the words of the real model. Only a scripted model checks the other rules.
- A text that says itself that a change failed is followed by the sentence of code about the same change.
- The stop at the refusal limit lives in the running Turn, as its count of refusals does. A Turn that starts again after a Restart or a reset before the send does not stop unless it reaches the limit again. Then it sends the text of the model with the sentences of a normal run: Turn progress keeps the changes from outside text, so code still tells them.
- `schedules` op `change` writes the Schedule and its `ScheduleChanged` Journal Entry also when each new value is equal to the old one. So such a call gets a `done` item at the refusal limit.
- The sentence about a changed label of a mail names the sender, because the read before it gives no subject. A text that names only the subject gets that sentence too. The undo of a coaching change names no value.
- The rules are saved before the message is sent. When the Channel refuses the message, the change stays and the Owner is not told.
- The Open Loop test uses the `lastCheckedAt` time. So any later write to that Note refuses the undo, also a write that did not change the Open Loop.
- The undo of the time zone computes the next occurrence of a moved Schedule that fired after the move, as `settings` with op `time_zone` does. So a Schedule can fire a second time on the same local day.
- A call of `settings` with op `time_zone` that only moves Schedules, with the stored zone as it was, does not change the `changedAt` time of the zone. So an earlier undo of the zone is still accepted, and it leaves the Schedules that the later call moved.
- The record line of the undo of a changed repeating Schedule names the earlier due time, also when that time has passed.
- The undo of the first time zone keeps the Brief that it created, because code creates a Brief only once. A later time zone moves it.
- The side effects of the original change are not undone. An Open Loop that was closed may have changed a Brief that was already sent.
- The Approval text of an undo names a Schedule without its time or its prompt, and a Profile fact without its text, because the words hold no free text.

## Why

- Only the model learned that a change did not run, and its reply could still say that the change is done. A sentence that code writes from the recorded calls cannot differ from what ran. It uses words of code, because an input can hold text from outside ([0071](../decisions/archive/0071-receipts.md)).
- The Receipt is a function of the stored steps, not a second record of refusals, so it stays correct after a Restart and recovery sends the same bytes. It is its own `owner` row, so the model never reads it as its own words ([0071](../decisions/archive/0071-receipts.md)).
- A change whose values are not from the Owner words must be named, so the Owner sees what outside text could have changed ([#667](https://github.com/kacperborowieckb/billy/issues/667), [0075](../decisions/archive/0075-write-classes.md)).
- A failed try that the model fixed in the same run gets no item, so the Owner does not read "I could not" for a change that exists ([0079](../decisions/archive/0079-live-test-fixes-499.md)).
- Code, not the model, runs the inverse, and only while the state is as the change left it. So an undo puts back exactly one change and never overwrites a later one ([0071](../decisions/archive/0071-receipts.md)).
- The Owner's own words are the consent for an undo, so it needs no tap. With outside text in the Turn, that text could have asked for the undo, so a tap decides ([0145](../decisions/0145-an-undo-in-the-owners-own-words-needs-no-tap.md)).
- The Owner reads in the Approval a description of the reversed change that code writes with no outside text ([0081](../decisions/archive/0081-live-test-fixes-507.md)). The tap or the words of the Owner decide an undo, so it has no review of its own ([#670](https://github.com/kacperborowieckb/billy/issues/670)).
