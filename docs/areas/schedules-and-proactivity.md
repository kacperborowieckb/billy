# Schedules and proactivity

The current rules for work at a time: Reminders, Scheduled Tasks, the Brief, follow-ups, Proactive Messages and their Outcomes, Quiet Hours, Budgets, and "less of this". Terms follow [CONTEXT.md](../../CONTEXT.md). Offers that wait for a tap are in [proposals.md](proposals.md). Trust Levels, the gate, and Auto-review in general are in [approvals-and-trust.md](approvals-and-trust.md). The Side Session, the Run block, and the Write-back are in [conversation-and-turns.md](conversation-and-turns.md).

## Schedule store

- **Primary Channel.** Every Schedule run (a Reminder, a Scheduled Task, the Brief, and a follow-up) sends in the Primary Channel, the Owner Preference `primary_channel`, not in the Channel where the Owner last wrote. With no stored value, the default is Telegram when the Owner has a Telegram conversation, and else the app ([conversation-and-turns.md](conversation-and-turns.md)).
- The `schedule` module owns the `schedules` table in the Personal Agent SQLite. The table is the only source of truth.
- A Schedule has: Schedule id, Owner Id, set by (`owner` or `agent`), Action, Prompt Origin, optional Note id, linked Open Loop ids, next due instant (UTC), optional recurrence rule with its time zone, state (`active`, `done`, `cancelled`), and created and changed instants.
- The table `schedule_open_loops` links a Schedule to at most 20 Open Loops.
- **Action.** A closed union, `SendText { text }`, `RunPrompt { prompt }`, `CheckIn { routineId, period? }`, `Coach {}`, `NightReview {}`, `QuietLook { slot }`, `PlannedJob { plannedJobId }`, or `FirstLook { catalogIds }`, stored in the columns `action` (`send_text`, `run_prompt`, `check_in`, `coach`, `night_review`, `quiet_look`, `planned_job`, or `first_look`) and `text` (empty for `coach` and `night_review`, the slot for `quiet_look`, the id for `planned_job`, the catalog ids with commas between them for `first_look`). Code reads the columns only through one Schema. The Schedule tools never set a `CheckIn`, a `Coach`, a `NightReview`, a `QuietLook`, a `PlannedJob`, or a `FirstLook` Action. A first connect sets a `FirstLook`. A setup of a Routine sets a `CheckIn` and a `Coach`, and a tap of Later or Tomorrow sets a one-off `CheckIn` with the period of its Check-in ([Routines](routines.md)).
- A `CheckIn` Schedule is the Check-in of a Routine. Its message is a Proactive Message, also for a Routine that the Owner asked for ([Routines](routines.md)). A paused or held Routine keeps its Check-in Schedule active, and each occurrence completes with no send; so does a day that the rhythm of the Routine skips, or a day that the Owner already logged. A change of the check-in time of a Routine moves the Schedule. A tap of Later or Tomorrow writes a one-off `CheckIn` Schedule (`setBy: owner`) that keeps the period of its Check-in.
- A `Coach` Schedule is the daily coaching scan of the Routines, at 19:00 local time, with `setBy: owner`. Code sets one with the first Routine. Its message is a Proactive Message ([Routines](routines.md#coaching)).
- A `NightReview` Schedule starts the [Night Review](#night-review) daily at 03:00 local time, with `setBy: owner`. Each Owner with a known time zone has one. It sends no message.
- Three `QuietLook` Schedules start the [Quiet Looks](goals.md#the-quiet-looks) of an Owner with an active Goal Plan, with `setBy: owner`.
- A one-time `PlannedJob` Schedule holds the time of a [Planned Job](goals.md#planned-jobs), with `setBy: owner`. The Schedule tools do not change it: `goals` does.
- A one-time `FirstLook` Schedule starts [the first look](mcp-connections.md#the-first-look) at a service that connects for the first time, with `setBy: owner`. The Schedule tools do not change it. Its message is not a Proactive Message.
- A `SendText` Schedule that the Owner sets is a Reminder. A `RunPrompt` Schedule that the Owner sets is a Scheduled Task. A `RunPrompt` Schedule with `setBy: agent` is the Brief or a follow-up, and its message is a Proactive Message.
- Journal Entries with the Schedule id: `ScheduleSet`, `ScheduleChanged`, `ScheduleCancelled`, `ScheduleCompleted`, `ScheduleRescheduled`.
- The table schema files of a store (`storage-schema.ts` and each file that its Drizzle config lists, for example `src/proactive/proactive-schema.ts`) are together its single source of truth. Each table is in exactly one of them.

## Alarm and fire

- The Agents SDK is only the alarm ([0003](../decisions/0003-runtime-and-model-stack.md)). The Personal Agent keeps one alarm at the earliest time that any work needs: a due Schedule, the check of a Reminder before its due time, the end of an Outcome window, a Pending Approval expiry or its reminder, a Burst wait, or trace retention. It arms the alarm again after each change and each fire. It uses no SDK cron.
- When the alarm runs, each active due Schedule with no Inbox Event for its due instant enters the Inbox as a `ScheduleFired` Event. The Inbox key is (Schedule id, due instant), so a repeated alarm writes no second Event. Owner messages go first.
- **Fired Schedule.** One module handles a `ScheduleFired` Event. When the Schedule is not active or not due at the instant of the Event, it marks the Event done with no Turn. One exception: a `QuietLook` Event that a Goal Job opened again sends [the message of the job](goals.md#the-result) first, after the same rules of the gate. Else `CheckIn` goes to the Check-in rules of the proactive gate and then to a send by code with no model call ([Routines](routines.md)), `Coach` goes to the coaching scan in code, and only when it has something to send to the coaching rules of the gate, the Owner Cost Limit, and a Proactive Turn ([Routines](routines.md#coaching)), `NightReview` goes to the [Night Review](#night-review) with no Turn, `QuietLook` goes to a [Quiet Look](goals.md#the-quiet-looks) with no Turn, `SendText` goes to delivery by code, `RunPrompt` with `setBy: owner` to a Scheduled Task Turn, and `RunPrompt` with `setBy: agent` to the proactive gate and then a Proactive Turn.
- **Completion.** A one-time Schedule becomes `done`. A repeating Schedule gets the next occurrence after the later of its due instant and now, and appends `ScheduleRescheduled`. So a Schedule that missed several periods sends one message, not one for each period. Completion is keyed by the due instant, so a repeated completion changes nothing.
- **Canceled alarm invocations.** Some alarm invocations of the Personal Agent end with status `clientDisconnected` in Cloudflare analytics. They are harmless and run no code of ours ([Read alarm analytics](../verification/agent.md#read-alarm-analytics), [#819](https://github.com/kacperborowieckb/billy/issues/819)).
- **The pause.** While the [Pause of own work](own-work.md) is on, code completes each due Schedule except a Reminder with no run, before the rules below.
- **Lateness.** More than `reminderGraceMillis` (5 minutes) after the due instant, code appends `ReminderLate` and the message starts with `This Reminder is late. It was due <local time> (<time zone>): `. A Scheduled Task says `This Scheduled Task is late. It was due`. A Proactive Message says `This message is late. It was planned for`. With no known time zone, the time is UTC. A failure notice has no late text.

## Time and time zone

- The time zone of the Owner is the Owner Preference `time_zone`: an IANA name, checked with `DateTime.zoneMakeNamed` and stored in the form that `DateTime` returns. The Behavior Config value `defaultTimeZone` applies when the Owner has none.
- **The source of the time zone** ([0168](../decisions/0168-a-guessed-time-zone-keeps-its-source.md)). `guess`: the zone that a new Owner starts with ([Invites](invites.md#the-start-time-zone)), written only when no zone is stored. `connection`: the zone of the connection that opened the Connect page ([MCP Connections](mcp-connections.md)), which replaces only a `guess`. `owner`: the words of the Owner, which replace each source, and which nothing automatic replaces. A guess and a connection move the Schedules and create the Brief as a change in words does. They have no undo, because the Owner corrects them in words.
- When the zone of the connection differs from the guess, code sends one fixed line to the Primary Channel with the new zone and the local time there, and it asks for the city when that is wrong. An equal zone changes only the source and sends nothing.
- **Owner Preferences.** The table `owner_preferences` has one row for each key of a closed union: `time_zone`, `quiet_hours`, `muted_proactive_messages`, `proactive_message_budget`, `identity_preset`, `primary_channel`, `coaching_level`, `muted_coaching_signals`, `own_work`, `detail_level`. A Schema for the key checks the JSON value on each read and write. A row has the source Event, the change instant, and a `source`: free text in storage, but code accepts only `owner`, and for the time zone also `guess` and `connection`. A stored value wins over the default. Each change appends `OwnerPreferenceChanged`.
- Each Turn gets the local date, weekday, time, and time zone of the Owner, or the text that the time zone is not known. Code reads the time from the Effect `Clock`. The text is in the Turn Context Block or the Run block ([conversation-and-turns.md](conversation-and-turns.md)).
- **A change of the time zone** (`settings` with op `time_zone`). An invalid name returns a message for the model and changes nothing. A valid name stores the Preference, moves each active repeating Schedule to the new time zone with its next occurrence there (one `ScheduleChanged` each), and creates the Brief when it does not exist (see "The Brief"). A one-time Schedule keeps its UTC instant, but when the replaced zone is a `guess`, one with a stored `local_time_zone` moves to the same local time in the new zone ([0170](../decisions/0170-the-onboarding-is-one-chat.md)). This holds for each way that replaces a guess: the words of the Owner and the Connect page. An undo of the change moves it back.
- **The zone of a one-time due time.** `schedules` (op `set` and `change`) stores the zone in which it reads `localDueTime` in the column `local_time_zone`. With `fromNow`, for a time that the Owner gave as a span from now, it stores none, so the Schedule keeps its instant. A Schedule from before this column, a Planned Job, and an extra Brief have none.
- **Local input.** The Schedule tools take a local date and time (`YYYY-MM-DDTHH:mm`) or a recurrence rule. Code converts with the time zone of the Owner. The model never computes a UTC offset. A due time in the past, a date or time that does not exist in the calendar (for example 31 April or 25:00), both forms, or neither form is refused with a message for the model. A local time in a daylight saving gap is not refused: it moves forward (see Time math). With no known time zone, the tools fail and tell the model to ask the Owner and call `settings` with op `time_zone`.
- **Time math.** Effect `DateTime`, no other time library. `makeZoned` uses `adjustForTimeZone: true` and `disambiguation: "later"`: a local time in a daylight saving gap moves forward and never fires early, and a repeated local time fires once, at the later instant.
- **Recurrence rule.** A tagged union, checked by a Schema and stored as JSON: `Daily { time }`, `Weekly { weekdays, time }` (at least one weekday), `Monthly { day | "last", time }` (day 1 to 31). `time` is a local `HH:mm`. The pure function `nextOccurrence(rule, after, timeZone)` gives the next due instant. A day that a month does not have fires on the last day of that month.

## Schedule tools

- One [joined tool](background-jobs.md#joined-tools), `schedules`, with the Operations `list`, `set`, `change`, and `cancel`. A Job Turn has only `set`, a Scheduled Task Turn and a Trigger Turn have only `list`, and a Proactive Turn has `list` and `set`. Code sets `setBy`, never the model.
- `schedules` op `set` input: the Action, `localDueTime` (with `fromNow` for a span from now) or `repeat`, optional `noteId`, optional `openLoopIds` (at most 20), optional `focus`, and optional `ownerAskedForSchedule`.
- `schedules` op `set` refuses a Note id or Open Loop id that is not a Note, and an Open Loop id whose Note has no open Open Loop.
- `schedules` op `list` lists the active Schedules, the earliest first, with id, Action, Note id, `setBy`, `openLoopIds`, the local due time, and the recurrence rule. A prompt with the origin `model_text` is inside the Untrusted Content marker.
- `schedules` op `change` changes the Action, the time, or both. A local due time makes a repeating Schedule one-time. A rule makes a one-time Schedule repeating. It works only on an active Schedule.
- `schedules` op `cancel` cancels one active Schedule (`scheduleId`), or [several in one call](approvals-and-trust.md#several-records-in-one-call) (`scheduleIds`). A cancelled Schedule never fires.
- `schedules` (op `change` and `cancel`) refuses a `CheckIn`, a `Coach`, a `NightReview`, or a `QuietLook` Schedule with a message for the model, and changes nothing. One such Schedule in a set refuses the whole set.
- **Exactly once.** Tool calls follow the tool-call and step recording, so a repeated call after a reset writes nothing new. A stored Schedule has a request key, unique for each source Event. The key holds the text or prompt of the Action, the Note id, the due instant (or the rule and its time zone), the sorted, unique Open Loop ids, and `agent` for a Schedule with `setBy: agent`. A repeated call that finds its stored Schedule returns it before the open Open Loop check and the limit checks.
- The call classes, the undoable calls, and the Standing Instructions of these tools and of the preference tools below are in [approvals-and-trust.md](approvals-and-trust.md). Undo is in [receipts-and-undo.md](receipts-and-undo.md).
- **Active limits.**
  - `maxActiveScheduledTasks` (10) counts active `RunPrompt` Schedules with `setBy: owner`. `schedules` op `set` refuses a new one at the limit. `schedules` op `change` refuses to change a `SendText` Schedule into a `RunPrompt` Schedule at the limit. Reminders have no limit.
  - `maxActiveAgentSchedules` (20) counts active Schedules with `setBy: agent`, also the Brief, and each Background Job in a [Wait](background-jobs.md#the-wait).
  - Each refusal is a message for the model.

## Reminders

- The model writes the Reminder text when the Owner sets it. At the due time, code sends the saved text, after the Redactor, with no model call. A line of help from the [Reminder check](#reminder-check) can stand below it. The message goes to the Owner Channel Conversation of the Primary Channel ([conversation-and-turns.md](conversation-and-turns.md#channels)) with no message to reply to.
- A Reminder is not a Proactive Message. Quiet Hours and the Budgets do not apply to it, and it records no Outcome.
- **At most once.** Code completes the Schedule after the send ends, also after a failed send (`ReplyFailed`) or an unconfirmed send (a reset after `SendStarted`), for a Reminder, a Scheduled Task, and a Proactive Message. A repeating Schedule then fires at its next time. Code never sends a second time for the same due instant. A reset after `SendStarted` and before the confirmation fails the Event, and the Owner can get no message.
- A Turn that finds a recorded failure with no completed Schedule completes it.
- A Reminder has a Trace with no model call and an Operator metric of the kind `reminder`.
- A Reminder, a Scheduled Task, a Proactive Message, a skip notice, and a failure notice each append a Write-back to the Conversation ([conversation-and-turns.md](conversation-and-turns.md)).

## Reminder check

[Decision 0120](../decisions/0120-reminder-check.md) is the design. The code is in `apps/agent/src/reminder-check`, and `startDueReminderChecks` and `checkedReminderOrPlain` are its interface.

- **When.** The alarm runs `reminderCheckLeadMillis` (5 minutes) before the due time of each active `SendText` Schedule that the Owner set. A Reminder that was set or changed later than that has no check. One row in `reminder_checks` for each Schedule and due time gives at most one check, also after a reset.
- **Beside the delivery.** The check runs in the background, with the due time as its deadline. At the due time, code reads the stored outcome and does not wait. A check that failed, is late, or is not finished gives the plain Reminder.
- **Input.** The Reminder; the linked Notes and the first 5 Notes that a search for its text finds, only with the Trust Level `owner`; the Profile facts; and the own messages of the Owner since the Reminder was set or changed. For a repeating Reminder, only messages of the local day of the due time count. When a Reminder with the same text fired since then, the check reads no messages. With no Note, no Profile fact, and no message, code makes no call.
- **No tools.** The check makes one call with the Model Task `reminder_check`. It searches nothing, sends nothing, and changes no data of the Owner.
- **Cost.** Code checks the Owner Cost Limit and then the [Self-started Budget](#budgets) before the call. At one of them, no check runs.
- **Help.** One line of at most `maxReminderHelpCharacters` (200), below the unchanged text of the Owner. With nothing useful, there is no line.
- **Skip.** The model gives the id of a message and the words that say it is done. Code skips only when the id is an own Owner message that the check showed, the words are in it letter by letter, the Owner has an active Brief, and no newer Owner message came after the check. Else the plain Reminder arrives.
- **What a skip does.** One transaction records the skip, appends `ReminderSkipped`, completes the due time, and ends the Event. A repeating Reminder stays active. The Operator metric `reminder` has the result `skipped`, and there is no Trace.
- **A newer state wins.** The row holds the change time of the Schedule. After a change or a cancel, the outcome does not fit and code does not use it.
- **Late.** A late Reminder has no help and is never skipped.
- **In the Brief.** The next Brief has one code line for each skip: `Skipped your Reminder "<text>" (<local due time>), because you said: "<words>"`. It stays due until a Brief is sent.

## Scheduled Tasks

- A Scheduled Task Turn is a Side Session with the Model Task `scheduled_task`. Its Run block says that the Owner is not present and names the local time when the Owner set the Schedule. The stored prompt is its input, labelled as not a message of the Owner.
- **A longer task.** When the work needs more than one short run, such as the browser, the Turn gives it to a [Background Job](background-jobs.md#jobs-of-a-scheduled-task-and-of-a-watch) with `start_background_job` and sends no message of its own. The job sends the one message. A task with the Prompt Origin `model_text` does not get this tool.
- **The Work Log.** The Run block has what the earlier runs of the task did and found, and the Turn can add to it with `work_log` op `add` and read older entries with `work_log` op `read` ([Work Log](work-log.md)).
- **Tools.** `notes` (op `search`, `linked`, and `open_loops`), `schedules` op `list`, `routines` (op `list`, `describe`, `entries`, `query`, and `cannot_compute`), `files` (op `find` and `read`), `search_web`, `read_page`, `find_mcp_tools`, `call_mcp_tool`, `run_script`, and `make_proposal`. They come from the [facts of the run](background-jobs.md#tools-of-a-run). With `routines`, a task such as "each Friday, tell me how my habits went" reads the weekly target, streak, done days, entries, and queries of a Routine ([routines.md](routines.md#tools-and-context)). It has no tool that changes local data directly. An `Undoable` MCP write runs with no tap up to the change limit, in place of a Proposal, when the source rule lets it, and code adds one plain sentence when the message does not name the change ([Approvals and trust](approvals-and-trust.md#runs-without-owner-words)). Another write, and an `Undoable` write past the change limit, becomes a Proposal ([proposals.md](proposals.md)). The step limit is `maxToolSteps` (8).
- **Result.** One message to the Owner with no message to reply to. Only its Write-back enters the Conversation. Then the Schedule completes.
- **Failure.** When the model fails or reaches the step limit, code appends `TurnFailed`, completes the Schedule, and sends one notice: `Your Scheduled Task "<prompt>" did not run. I could not finish it this time.` The prompt is redacted, on one line, and cut at 80 characters with `...`. For `model_timeout`, `turn_time_limit`, and `step_limit`, code adds the hint sentence of an Owner message failure ([conversation-and-turns.md](conversation-and-turns.md)).
- **Reset.** A reset after `TurnFailed` and before the send makes code send the failure notice. A reset after `SendStarted` sends no second message.
- **Cost Budget.** `scheduledTaskDailyCostBudgetUsd` (1 USD) is the cost that Scheduled Task Turns of one Owner may spend in one local day. Code sums the recorded `cost_usd` of the Usage rows of the Model Task `scheduled_task` and of the jobs that Scheduled Tasks started since the start of the local day (UTC with no known time zone). A row with no cost counts from its tokens at `unknownCostUsdPerMillionInputTokens` (2) and `unknownCostUsdPerMillionOutputTokens` (10), and a row with no token counts counts `unknownCostUsdForCallWithNoTokens` (0.25), so an unknown cost never makes the Budget unlimited ([0084](../decisions/0084-model-call-cost-and-cost-budgets.md)). An index on Owner Id, Model Task, and time serves the sum.
  - Code checks once, before the first model step. A Turn with a recorded model step is not checked again. It finishes, and its cost counts.
  - At or over the Budget, code makes no model call, appends `ScheduledTaskSkipped` with the Budget and the spent cost in USD, writes a Trace `scheduled_task_skipped`, writes an Operator metric of the same kind, completes the Schedule, and sends `Your Scheduled Task "<prompt>" was skipped because of the daily limit for Scheduled Tasks.`
  - A reset after `ScheduledTaskSkipped` finishes the skip: it writes a missing Trace or metric, completes the Schedule, and sends the notice once under the rule for unconfirmed sends.
- A Scheduled Task is not a Proactive Message: no Quiet Hours, no send Budget, no Outcome. The result of a job that it started waits for the end of Quiet Hours, as each job message.
- A call of a Scheduled Task Turn that a Grant covers under the rule of a run without Owner words runs through the Outbox, in place of a Proposal, and the message tells it ([Approvals and trust](approvals-and-trust.md#grants), [#909](https://github.com/kacperborowieckb/billy/issues/909)).
- **Stored Script Schedules** ([decision 0113](../decisions/0113-standing-permission-over-typed-effects.md), [#913](https://github.com/kacperborowieckb/billy/issues/913)): the Action `RunStoredScript`, next to `RunPrompt`, runs a Stored Script with no model call ([Code mode](code-mode.md#stored-scripts)). Only the `start_stored_script` tap sets one, `set_by` is `owner`, and the Schedule tools refuse to change or cancel it. Its Receipt message and its failure line go to the Primary Channel. Quiet Hours hold the whole run.

## Prompt Origin and start Trust Level

- Each Schedule stores `prompt_origin`:
  - `owner_asked`: `setBy: owner`, and the Brief with content in the words of the Owner (`settings` op `brief`).
  - `code`: an agent Schedule whose prompt is the Brief prompt, or the fixed follow-up template that names each linked Open Loop and holds no other text.
  - `model_text`: each other agent Schedule.
- Code computes the value from `setBy`, the Action, and the linked Open Loop ids when it stores a Schedule, and again when `schedules` op `change` stores a new Action. `settings` op `brief` gives the value itself, because code found the text in the Owner messages. A change of the time alone keeps the value. The model never sets it. The column default is `model_text`.
- A database trigger sets `model_text` when the text of a `code` Schedule changes and the write keeps `code`.
- A run starts `untrusted` when its prompt has the origin `model_text`. A run that merges Schedules starts `untrusted` when one of its prompts has that origin. A run also starts `untrusted` when its Run block holds Untrusted Content ([approvals-and-trust.md](approvals-and-trust.md)).
- Turn progress keeps the start Trust Level of a run with its Run block, in `turn_context_blocks.start_trust_level`. A resumed run and recovery use it, so a later change of a Schedule cannot raise it. A resumed run whose prompt holds text of a model lowers the kept value to `untrusted`.
- A Write-back of a Side Session takes the lowest of the own trust of the run, the kept start Trust Level, and the start Trust Level of the current prompt of its Schedule. So a skip notice and a failure notice of a `model_text` run are `untrusted`. An `untrusted` row that its Run block only quotes does not make it `untrusted` ([conversation-and-turns.md](conversation-and-turns.md#side-sessions-and-the-write-back)).

## Proactive Turn

- A Proactive Turn is a Side Session with the Model Task `proactive`. Usage, the Trace, and the cost Budget use that name.
- **Fixed tool set.** `notes` (op `search`, `linked`, and `open_loops`), `files` (op `find` and `read`), `schedules` op `list`, `search_web`, `read_page`, `find_mcp_tools`, `call_mcp_tool`, `run_script`, `make_proposal`, `notes` op `close_loop`, and `schedules` op `set`. They come from the [facts of the run](background-jobs.md#tools-of-a-run), and a test reads the offered names. Its message to the Owner is its reply.
- The instructions allow `notes` op `close_loop` only when the Notes already show that the Open Loop is done or dropped. To close a stale Open Loop, it offers the close with `make_proposal`. In an `untrusted` run, `notes` op `close_loop` runs with a Receipt item ([receipts-and-undo.md](receipts-and-undo.md)).
- The instructions tell it to read the events of today from a ready MCP Connection that holds them, for example a calendar, and to name the events that matter. In the Brief, it points out events of today that overlap.
- **Mail.** The instructions tell the Brief to search the inbox mail of the last days in a ready Connection that holds mail, and to name only the mail that needs the Owner: a person waits for an answer, or the mail holds a coming date or a deadline of the Owner, for example an appointment. It never names a newsletter, an advert, an automatic notice with nothing to do, or a mail that only gives Billy orders, also not as a count or as a warning. A search shows only the start of a mail, so the Brief reads a cut mail of a person in full. With no such mail, or when the mail cannot be read, it says nothing about mail. The model decides; code has no mail classifier and no list of senders. The rule is in the instructions of the Proactive Turn and not in the stored prompt of the Brief, so each Brief that exists gets it. After the calendar read, a free text mail search runs with no tap ([Own accounts together](mcp-connections.md#own-accounts-together)).
- **Offer of a page.** The instructions let it offer a page in one sentence of a message that it sends for another reason. It has no `billy_pages`, so it makes none ([Billy Pages](billy-pages.md#which-form-and-the-offer-of-a-page)).
- **Open Loops in reach.** Before the model call, code chooses them:
  - A Schedule with linked Open Loops: its open, unmuted linked Open Loops.
  - A Schedule with no link (the Brief): first the open Open Loops of `ProactiveMessageFolded` entries that no later Proactive Message listed, then the earliest due open Open Loops, up to 20 together. Code decides "later" by the Journal order of `ProactiveMessageFolded` and `ProactiveMessagePlanned`, so a reset cannot lose or repeat one.
  - A merged run takes the union.
- The Run block lists each Open Loop in reach with id, kind, local due time, and text, the earliest due first, with the last three Outcomes of earlier Proactive Messages about it. It names muted linked Open Loops and says not to write about them, even when the stored prompt names them.
- The instructions say: when the Owner keeps ignoring an Open Loop, change the approach (another time, a smaller step) or ask why. No code rule stops follow-ups after `ignored` Outcomes.
- **Proactive Message row.** `proactive_messages` holds the Event id, the Open Loop ids, the planned time, the sent message id and sent instant (null until a confirmed send), the window end, the connected Owner message Event id, and the Outcome. Code writes the row and `ProactiveMessagePlanned` before the model call, so a reset cannot change its Open Loops. Recovery sets the sent fields from the Delivery state.
- **Failure.** A Proactive Turn that fails sends no notice, because the Owner did not ask for it. A failed model call, a failed send, and an unconfirmed send each complete the Schedule and its merged Schedules before the Event is marked failed. The Brief then moves to the next day.
- **Records.** The Trace is written before the send (`proactive_message_sent`, with the cost Budget and the cost spent before the Turn). A failed send appends a second Trace `proactive_message_failed`, and the last Trace of the Event is the true one. The Operator metric `proactive_message` has the result `sent`, `folded`, or `skipped`.

## The proactive gate

One module decides each `ScheduleFired` Event of a Schedule with `setBy: agent`, before any model call. An Owner-set Schedule never reaches it, except a Check-in and the urgent help of a [Quiet Look](goals.md#goal-help), which gets the two checks of a Check-in. A Check-in gets only two checks: Quiet Hours (`Hold`) and the send Budget (`FoldIntoBrief` with no Open Loops, reason `message_budget`). It makes no model call, so the cost Budget and the Owner Cost Limit do not apply to it ([Routines](routines.md)). A coaching message with something to send gets Quiet Hours (`Hold`), then the send Budget and the cost Budget (`FoldIntoBrief` with no Open Loops), and then the Owner Cost Limit before its model call ([Routines](routines.md#coaching)). The result is `Send`, `Hold`, or `FoldIntoBrief`. Code checks in this order:

1. **Muted.** When every open linked Open Loop is muted, by id or by kind: `FoldIntoBrief`, reason `muted`.
2. **An extra Brief** gets `Send`.
3. **Quiet Hours.** When the time zone is known and now is in Quiet Hours: `Hold`, reason `quiet_hours`. With no known time zone, code skips this check.
4. **The Brief.** The daily Brief gets `Send`.
5. **Brief soon.** A Schedule with linked Open Loops, while the active Brief is due within the merge window: `FoldIntoBrief`, reason `brief_soon`.
6. **Send Budget.** When the Proactive Messages sent since the start of the local day are at or over the Budget: `FoldIntoBrief`, reason `message_budget`.
7. **Cost Budget.** When the cost of the work that Billy started since the start of the local day is at or over `selfStartedDailyCostBudgetUsd` (0.5 USD, [Budgets](#budgets)): `FoldIntoBrief`, reason `cost_budget` (`token_budget` in records from before decision 0084).
8. Else `Send`.

### Hold

- Code moves the due instant to the end of Quiet Hours, appends `ProactiveMessageHeld` (Schedule id, old and new instant, reason), and writes a Trace `proactive_message_held`, in one transaction. The Event is then done.
- The held Schedule has a new due instant, so its next fire is a new Inbox key.
- A hold of an Event that has a `ProactiveMessageHeld` entry reuses its new instant and adds no second entry or Trace.

### Fold

- A fold completes the Schedule, appends `ProactiveMessageFolded` (Schedule id, Open Loop ids, reason), and writes a Trace `proactive_message_folded` with the Budget and the used amount for a Budget fold, in one transaction. A second run for the same Event writes nothing.
- Open Loops of a fold: for `muted`, the open linked Open Loops. For the other reasons, the open linked Open Loops, or the first 20 open Open Loops when the Schedule links none.
- The next Brief reads the folded Open Loops from the Journal. Only a sent message counts as having listed them, so a failed Brief lists them again.
- **No active Brief.** When the Brief is off or does not exist, each fold is a skip: code appends `ProactiveMessageSkipped` and writes a Trace `proactive_message_skipped`, and completes the Schedule.

### Merge

- `proactiveMergeWindowMillis` is 30 minutes. The first fired agent Schedule that the gate sends is the lead.
- The lead takes each other active agent `RunPrompt` Schedule due at most the merge window after now (never a Check-in), except the Brief, and except a Schedule whose open linked Open Loops are all muted. A Check-in merges only with other Check-ins: it takes each other active `CheckIn` Schedule due in the same window, into one message with the buttons of each ([Routines](routines.md)). A held Schedule is due at the end of Quiet Hours, so it is in the window then.
- The lead runs one Proactive Turn. Its input lists all prompts and says to write one message that covers them.
- Code appends `ProactiveMessageMerged` with the merged Schedules and their due instants before the Proactive Message row is planned. After a reset, the Turn reads the entry and does not choose again. It leaves out a merged Schedule that is no longer active, no longer `RunPrompt`, or no longer due at the recorded instant. An Event that was planned with no entry has no merge.
- After a confirmed send, and also after a failed model call or send, code completes each merged Schedule at its recorded due instant. The own Event of a merged Schedule finds a Schedule that is not due and is marked done with no Turn.
- A merge makes one `proactive_messages` row, so it counts as one send.

## Quiet Hours

- The Owner Preference `quiet_hours`, default 22:00 to 08:00 (Behavior Config `quietHours`). `start` and `end` are local `HH:mm`. The start is inside Quiet Hours and the end is not. A start after the end crosses midnight. A start equal to the end is refused.
- The end of Quiet Hours is the next occurrence of the end time after now, so a daylight saving gap moves it to the next real instant.
- Quiet Hours apply only to Proactive Messages, to Trigger messages ([Triggers](triggers.md#fire)), and to the reminder before a card expires ([approvals-and-trust.md](approvals-and-trust.md)). Reminders and Scheduled Tasks that the Owner set still arrive.
- **`settings` with op `quiet_hours`.** No time reads the value, with its source (`owner` or `default`). Both `start` and `end` change it.
- In the transaction of a change, an active Brief that repeats Daily at the old end moves to the new end. A Brief at another time stays.

## The tool settings

- One Deferred tool, `settings`, reads and changes eight settings of the Owner. Its input `op` names the setting: `time_zone`, `quiet_hours`, `message_budget`, `identity_preset` ([identity-and-voice.md](identity-and-voice.md#the-op-identity_preset)), `detail_level` ([identity-and-voice.md](identity-and-voice.md#detail-level)), `mutes`, `own_work` ([own-work.md](own-work.md#the-control)), or `brief` ([The Brief](#the-brief)).
- Each op keeps its own call class, value sources, refusals, Receipt items, and undo. The call class of each call is in [Approvals and trust](approvals-and-trust.md). `quiet_hours`, `message_budget`, `mutes`, `own_work`, and `brief` can also read. `time_zone`, `identity_preset`, and `detail_level` have no read, because the model sees the values in every Turn.
- The model sees one flat input with `op` and the fields of all ops, because the provider refuses a choice of forms at the top of an input. Code checks the fields of the op and refuses a call with a field of another op.
- Where code shows only the name of a tool, it also names the op: `settings (op quiet_hours)` for the model and in the Trace skeleton, and `settings.quiet_hours` in the Operator metrics.
- **Records from before this tool** ([#985](https://github.com/kacperborowieckb/billy/issues/985)). The five settings had one tool each: `set_time_zone`, `quiet_hours`, `proactive_message_budget`, `set_identity_preset`, and `mute_proactive_message`. Stored records keep these names. Code maps the name and the input to `settings` when it reads them (`settings/earlier-setting-calls.ts`): Pending Approvals, the actions of a Proposal or a Batch, the Conversation, the steps of a Turn that runs again, a stored load, and a Script Intent. An undo item stores no tool name. A Trace replays the rows as they were sent, with the old or the new names.

## Budgets

- **Send Budget.** The Owner Preference `proactive_message_budget`, a whole number from 0 to 24. The Behavior Config default `proactiveMessageBudget` is 3. It counts sends, not items.
- The gate counts the rows of `proactive_messages` with a sent instant since the start of the local day of the Owner (UTC with no known time zone). The sent instant comes from the `ReplySent` Journal Entry. An index on `sent_at` serves the count.
- A tap on a Proposal after an unconfirmed send records the message as sent, so it counts ([proposals.md](proposals.md)).
- **`settings` with op `message_budget`.** No `sends` reads the value, with its source. `sends` changes it.
- **Scheduled Task Budget.** `scheduledTaskDailyCostBudgetUsd` counts the Model Task `scheduled_task` and the Usage rows of the [jobs that Scheduled Tasks started](background-jobs.md#jobs-of-a-scheduled-task-and-of-a-watch). At the Budget such a job [waits for the next local day](background-jobs.md#the-budget-wait).
- **Self-started Budget.** `selfStartedDailyCostBudgetUsd` (0.5 USD) is the one daily cap for all work that Billy starts ([decision 0118](../decisions/0118-goal-plans-and-one-self-started-budget.md)). The module is `personal-agent/self-started-budget.ts`.
  - It counts the Model Tasks `proactive`, `memory_review`, `outcome_review`, `goal_planning`, `quiet_look`, and `reminder_check` (`selfStartedTasks`), the Usage rows of each [Goal Job](goals.md#the-goal-job) with its Parts, and each other Usage row of an Event that has one of them, such as a Web Search of the Brief. The cost of the Brief counts.
  - It does not count work that the Owner set or asked for: replies, Scheduled Tasks, watches, and Background Jobs.
  - At the Budget, a follow-up and a coaching message fold, and the Night Review, the Quiet Looks, and the [Reminder check](#reminder-check) make no more calls until the next local day. The one exception is the [repeat check of a Quiet Look](goals.md#the-cost) that already started. The Brief, the Check-ins, and the Reminders still arrive.
  - At the Budget no [Goal Job](goals.md#the-goal-job) starts, and a running one [waits for the next local day](background-jobs.md#the-budget-wait).
  - New work that Billy starts adds its Model Task to `selfStartedTasks` and reads `selfStartedBudgetToday` before each call.
- **Owner Cost Limit.** A separate daily and monthly cap on all Turns of an Owner sits outside these Budgets ([conversation-and-turns.md](conversation-and-turns.md#owner-cost-limit)). A Scheduled Task, a Proactive Turn, or the Brief that it stops makes no model call.
- The default values are first guesses. The Operator can change them in the Behavior Config.

## Onboarding

Accepted in [decision 0170](../decisions/0170-the-onboarding-is-one-chat.md). The code is in `apps/agent/src/onboarding`, `personal-agent/onboarding-turns.ts`, and `personal-agent/voice-card-send.ts`.

- **The open question.** The tap on `Let's go` ([Invites](invites.md)) gets a fixed text of code, with no model call: "what should i take off your plate? goals, habits, stuff you keep forgetting, send it all at once, voice is fine".
- **State.** There is no onboarding table. The Journal Entry `OnboardingQuestionAsked` is written for each time that Billy asked, at most two, and `OnboardingEnded` one time. The onboarding is open from the first entry to the last. An Owner from before this flow has no entry, so the onboarding never opens for them. The entries `OnboardingTopicEnded` and `OnboardingTopicAsked` of the earlier flow stay readable and have no effect.
- **The setup.** While the onboarding is open, the Turn context of an Owner message holds an "Onboarding:" section. It tells the model to set up each goal with `goals` op `start`, each repeated habit with `routines` op `set_up`, and each thing to remember with `schedules` op `set`, all in this Turn and with no question about a detail. A habit with a number of times a week gets that many named weekdays. The section holds the local time, the Quiet Hours, and the time of the Brief from the stores, and the reply tells them. A Side Session, a Brief, and a Turn after a tap never get the section.
- **No known time zone.** The first reply asks for the city, as its only question. What needs no time is set up at once.
- **A first message with no answer in it**, such as a task or a question: the model does it first and ends the same reply with the question one more time. No later Turn asks it.
- **The end.** The model calls `end_onboarding` when it set up the answer, or when the Owner skips. Only an Owner message Turn with an open onboarding has this tool. Its call class is `Read`, and it takes no input. Code writes `OnboardingEnded` after the reply is confirmed: when the model called the tool, or when the question was asked two times. A failed reply changes nothing, so the next message has the same section.
- **The Connect buttons.** The transaction that writes `OnboardingEnded` requests the buttons for Google Calendar, Gmail, and Notion, and they follow the reply in this order. A service that this Instance has not set up, that is connected, or that was connected before has no button. The data notice for mail comes before the Gmail button.
- **The voice card** ([Identity and voice](identity-and-voice.md#the-voice-card)) comes last, one time. Code sends it at the end of [the first look](mcp-connections.md#the-first-look), with each outcome, or after the reply to the next Owner message when no first look waits. It does not send it when the Owner already picked a voice or when a Proposal with a voice exists. A refused send is tried again after the next reply. An uncertain send is not repeated.
- There is no flow to start the setup again. The Owner changes each part in words.

## The Brief

- The Brief is a Daily `RunPrompt` Schedule with `setBy: agent`, at the end of the Quiet Hours that apply to the Owner, in the time zone of the Owner. Its prompt is the Brief prompt of the code version that created it, so its origin is `code`. A run of the Brief always uses the current Brief prompt, and not the stored text, so a change to the Brief prompt needs no data migration.
- The first known time zone, from `settings` with op `time_zone` or from a guess, creates it once, and appends `BriefCreated`. The identity of the Brief is its `BriefCreated` entry, and no code matches the text of a prompt to find the Brief. The Write-back marker `Brief`, the gate, the merge, and the Run block all use that entry.
- A second time zone change creates no second Brief, and it does not turn on a Brief that is off.
- **A fixed part of Billy** ([0152](../decisions/0152-the-brief-is-permanent.md)). The daily Brief always repeats, each day or on named weekdays, and never becomes a one-time Schedule. The Schedule tools refuse a change and a cancel of it.
- **`settings` with op `brief`** is the one way to change it, one change in each call, each with an undo in words. With no field it shows the Brief.
  - `brief: off` turns it off. `brief: on` starts it again with its earlier time and content, also when it ended as `done` or was cancelled.
  - `briefRepeat` sets the time and the days, and also turns it on.
  - `briefContent` keeps the wish of the Owner for each Brief. Code refuses text that is not in the Owner messages. The Run block gives the wish after the usual instructions. `null` gives the usual content again.
  - `extraBriefAt` with `now` or a local time sends one extra Brief. The daily Brief does not change.
- **An extra Brief** is a one-time Schedule with the content of the daily one and an `ExtraBriefSet` Journal Entry. It works as the daily Brief in each rule of this section. It also comes in Quiet Hours, because the Owner asked for its time. It also works when the daily Brief is off. In a pause of all [own work](own-work.md), code refuses it.
- A wish for a morning summary changes the content of the Brief and makes no Scheduled Task. The instructions and the text of `schedules` op `set` say this. The model decides; code has no check of the words.
- **Goals.** Code adds one sentence with no button for each new Goal Plan that the Owner did not start, and at most one question about a goal that looks reached ([goals.md](goals.md#in-the-brief)). It also adds the [Goal Help](goals.md#goal-help) that waits, with its buttons. One kind is the question to start a [suggested watch](goals.md#the-suggested-watch).
- The Brief is never folded or budgeted. The daily Brief gets `Send` once Quiet Hours allow it.
- **Expired Approvals.** Only the Run block of the Brief lists the cards that expired with no answer in its period: each kind of Pending Approval, Proposals and Server Questions included, but no Check-in card.
  - An entry is the line of the Summary open items: id, tool, and local expiry time. It holds no summary, input, or service text, so it adds no Untrusted Content.
  - The period runs from the plan time of the last earlier Brief that can have reached the Owner to the plan time of this Brief, both from `proactive_messages`. An earlier Brief counts when its Delivery is sent or unconfirmed, or its failed send has the mark `mayBeInChat`. A Pending Approval past its expiry counts, also before the alarm marks it.
  - The Channel sets `mayBeInChat` on a failed send when Telegram gave no readable answer, or when a message of the same send arrived before the failure. `ReplyFailed` keeps the mark. The Delivery stays failed for each other rule.
  - Above the lines, code tells the model to name each one, offer the change again with `make_proposal` when it still fits, and not guess a change.

## Follow-ups

- A follow-up is a `schedules` op `set` call with the `RunPrompt` Action and Open Loop ids that the Owner did not ask for. Code stores it with `setBy: agent`.
- **Who set it.** In an Owner message Turn, a call with Open Loop ids and no `ownerAskedForSchedule` is a follow-up. A call with no Open Loop ids, or with the flag, stores `setBy: owner`, with the links when given. In a Proactive Turn, each call is a follow-up.
- A follow-up with no Open Loop ids or with `SendText` fails with a message for the model.
- A follow-up that names a muted Open Loop fails with a message for the model. A Schedule that the Owner asked for is not refused.
- **When.** The system text says: before the due time of an Open Loop, or once when an Open Loop had no change for about a day. When a follow-up fires, the run can set the next one. The instructions also name the [Follow-up Habits](#follow-up-habits). No code sweep looks for stopped Open Loops.
- **Fixed template.** Code writes the prompt: `Check on these Open Loops and tell the Owner what is still open: <ids>.`, with the ids sorted and each once. The prompt that the model wrote is dropped.
- **Focus.** The model can add `focus`: a short text that says what the run must check, at most `followUpFocusMaxCharacters` (200) characters. A blank or longer text fails the input check, and nothing is stored. Code adds ` Focus: <text>` on one line after the template. A prompt with a Focus has the origin `model_text`. A prompt with the template alone has the origin `code`.
- **Focus outside the Owner words.** Code stores a Focus only when the Owner words of the Turn hold it, with no review. For each other Focus, code stores the template alone, and the result has `focusNotStored` with a fixed reason. No case asks the Owner or loses the follow-up. No reviewer checks a Focus ([#695](https://github.com/kacperborowieckb/billy/issues/695)).
- **Side Session.** A follow-up of a Side Session follows the same rules. It has no Owner words, so code stores no Focus. Code drops the `noteId` of every follow-up. A `schedules` op `set` call that is no follow-up follows the gate like each other call: a `RunPrompt` Action is refused as a Standing Instruction, and a Reminder runs with a `done` Receipt item and an undo ([0103](../decisions/0103-no-tool-exceptions-in-the-gate.md)).
- A follow-up is never a Pending Approval and does not count toward `maxUnaskedChangesPerRun`. The refusal stop of Auto-review still stops it.
- A `schedules` op `set` action of a Proposal follows the rules of a tap, not of the run ([proposals.md](proposals.md)).
- **Receipt.** A follow-up that Billy set by itself gets a `saved` Receipt item. The Owner is told only when the run read outside text ([receipts-and-undo.md](receipts-and-undo.md#what-the-owner-is-told)).

## Outcomes

- Each Proactive Message records one Outcome: `acted`, `replied`, `muted`, or `ignored`. An Outcome is evidence for the agent, not a stop rule, with one exception: the messages about a goal have a [back-off](goals.md#the-back-off) in code. Else code keeps only the hard limits: Quiet Hours, the Budgets, and "less of this".
- **Connection.** When an Owner message arrives, one transaction stores it in the Inbox and connects it to the last sent Proactive Message when that message has no connected message and a response window that has not ended. The window is `proactiveResponseWindowMillis` (24 hours) from the sent instant and includes its exact end.
- Only the last sent Proactive Message can connect, so a second Proactive Message ends the connection to the first. Only the next Owner message connects. Code decides at receive time, so a late Turn or a Restart cannot change it.
- **Connected Turn.** The Turn Context Block quotes the Proactive Message from the Delivery state (inside the Untrusted Content marker when it is `untrusted`) and lists its Open Loops. It says to treat the message as an answer when it fits, else as a normal message.
- **After a tap.** An Outcome does not stop the connection. Within the window, only a tap on a Proposal ([proposals.md](proposals.md)) or under a [Goal Help](goals.md#goal-help) records an Outcome before a message is connected. So after a tap, the next Owner message still connects, and `settings` with op `mutes` can take the Open Loops of the message. Its Turn does not replace the Outcome of the tap.
- **Rules of a connected Turn.** When the Turn loop is done with the Event, also after a recovery or a failed Turn, code reads the Journal Entries of the Event. In this order, the first rule wins:
  1. `acted`: an `OpenLoopOpened`, `OpenLoopChanged`, or `OpenLoopClosed` entry for an Open Loop of the message.
  2. `muted`: a `ProactiveMuteChanged` entry with the change `muted`.
  3. `replied`: else.
- Accepted silence records the Outcome in the transaction of the silence.
- A tap on a Proposal of a Proactive Message also records an Outcome, and an Approve can change `replied` to `acted` ([proposals.md](proposals.md)). A tap under a Goal Help does the same: Show me, Yes, and Start are `acted`, and Not now and No are `replied`. The step [`goal_help`](#the-goal-help-step) labels each piece of help of a Goal Job by itself.
- **`ignored`.** The alarm is armed one millisecond after the earliest window end of a sent message with no Outcome and no connected message. When the alarm runs, code records `ignored` for each such message whose window ended, before the due Schedules fire, with no model call.
- **Once.** An update that needs `outcome IS NULL` (or an Outcome that the rule replaces) and the `ProactiveMessageOutcome` Journal Entry are in one transaction. So a second alarm run, a recovery, or a repeat writes nothing.
- **Recovery.** Code settles a connected Event that left the Inbox with no Outcome at the start of each Turn run and when the alarm runs. While one exists, the alarm stays armed: at once when the Event left the Inbox, and one minute ahead while it is pending.
- The Operator metric `outcome` has the Outcome and the time from the send.

## Less of this

- The Owner Preference `muted_proactive_messages` holds a set of Open Loop ids, a set of kinds, and a set of Goal Plan ids. A kind is stored trimmed and in lower case. An Open Loop matches when its kind, normalized the same way, is in the set.
- A muted Open Loop gets no follow-up of its own and appears only in the Brief. "Less" means less often, not never. "Stop" closes the Open Loop or cancels the Schedule.
- **`settings` with op `mutes`.** Actions `mute`, `undo`, and `list`. Scopes `open_loops` (default) and `kind`.
  - With no `openLoopIds`, no `kind`, and no `goalPlanIds`, code uses the goal of a goal message (below), or the Open Loops of the Proactive Message that a message of the Burst is connected to, and their kinds for scope `kind`. With no target, it fails with a message for the model. An unknown Open Loop id fails it.
  - Each `mute` and `undo` appends `ProactiveMuteChanged` in the transaction of the write, also when the stored value did not change. `list` shows the muted ids with their text, the muted kinds, and the muted goals, and appends nothing.
  - An `undo` with scope `kind` also removes the id mutes of the Open Loops of those kinds. An `undo` of an id does not remove a mute of its kind.
- **A goal.** After a goal message of a [Quiet Look](goals.md#less-of-this-goal), `mute` with no target takes the goal of that message. `goalPlanIds` names goals directly. Help for a muted goal comes only in the Brief. After the message that [replaces the Brief for goals](goals.md#with-no-brief), `mute` with no target takes each goal of that message.
- **Which scope.** When it is not clear if the Owner means the Open Loops of the message or their kind, the model saves the default in the same Turn and offers the whole kind with a button ([proposals.md](proposals.md)). It asks no yes or no question. It calls the kind scope itself only when the Owner asks for the whole kind in words.
- **Mixed follow-up.** A follow-up with some muted and some unmuted Open Loops is sent. Its Run block lists only the unmuted ones and names the muted ids.

## Outcome tools

The outcome tools `stay_silent` and `react`, their refusals, and the silence transaction are in [conversation-and-turns.md](conversation-and-turns.md).

## Night Review

[Decision 0114](../decisions/0114-night-review.md) is the design of [#952](https://github.com/kacperborowieckb/billy/issues/952). The rules of each part are in the doc in the table.

| Part | Ticket | Doc of its rules | Status |
| --- | --- | --- | --- |
| Replaced Notes, with undo and Forget | [#954](https://github.com/kacperborowieckb/billy/issues/954) | [conversation-and-turns.md](conversation-and-turns.md), [code-mode.md](code-mode.md), [receipts-and-undo.md](receipts-and-undo.md), [storage-and-forget.md](storage-and-forget.md) | Built |
| The nightly run and saved facts | [#955](https://github.com/kacperborowieckb/billy/issues/955) | This doc | Built |
| The list of changes and its undo | [#956](https://github.com/kacperborowieckb/billy/issues/956) | [receipts-and-undo.md](receipts-and-undo.md#the-list-of-changes) | Built |
| Replace duplicate and outdated Notes | [#957](https://github.com/kacperborowieckb/billy/issues/957) | This doc | Built |
| Close finished Open Loops | [#958](https://github.com/kacperborowieckb/billy/issues/958) | This doc, [receipts-and-undo.md](receipts-and-undo.md#the-list-of-changes) | Built |
| One Brief question about an outdated Profile fact | [#959](https://github.com/kacperborowieckb/billy/issues/959) | This doc | Built |
| Outcome Labels | [#960](https://github.com/kacperborowieckb/billy/issues/960) | This doc | Built |
| Follow-up Habits | [#961](https://github.com/kacperborowieckb/billy/issues/961) | This doc, [conversation-and-turns.md](conversation-and-turns.md), [receipts-and-undo.md](receipts-and-undo.md#the-list-of-changes) | Built |
| Labels of self-started help: the step `goal_help` | [#1020](https://github.com/kacperborowieckb/billy/issues/1020), [decision 0123](../decisions/0123-lessons-from-self-started-help.md) | This doc, [goals.md](goals.md#what-billy-learns) | Built |
| Goal Plans: the step `goals` | [#1005](https://github.com/kacperborowieckb/billy/issues/1005), [decision 0118](../decisions/0118-goal-plans-and-one-self-started-budget.md) | [goals.md](goals.md) | Built |

### The nightly run

The code is in `apps/agent/src/night-review`. `runNightReview` is its interface.

- **The Schedule.** Code sets it at the end of each run of the Inbox when the time zone of the Owner is known and no active `NightReview` Schedule exists. So an Owner whose time zone was known before this feature gets it too. A failure to set it is logged and never fails a Turn.
- **Steps.** A run has a list of steps. Each step reads its own batch, calls the model with no tools, and applies the answer. The list has the step `memory`, with the Model Task `memory_review`, then the steps `outcomes`, `goal_help`, and `habits`, all with the Model Task `outcome_review`, and then the step `goals`, with the Model Task `goal_planning` ([goals.md](goals.md#the-goal-step)). The step `memory` makes one call, the step `outcomes` makes one call for each Proactive Message, the step `goal_help` makes one call for each piece of self-started help that has a tap or a later Owner message, and the steps `habits` and `goals` make at most one call each. A failure of one step changes nothing of the other step.
- **Nothing new, no model call.** The table `night_review_steps` has one row for each step with its cursor. A step with no new input after its cursor ends with the result `no_input`.
- **Cost.** Code checks both windows of the Owner Cost Limit before each call ([conversation-and-turns.md](conversation-and-turns.md)). At a reached window the step ends with `cost_limit`, writes no change, and moves no cursor. Then code checks the [Self-started Budget](#budgets). At the Budget the step ends with `cost_budget`, in the same way.
- **An Owner message goes first.** An Owner Burst that becomes due stops the step, as it stops a Compaction. The step ends with `stopped` and moves no cursor. The run does not start again in that night. The next night reads the same input.
- **Answer.** Each step reads the JSON object that ends the answer of the model. Text before it, or a code fence around it, does not fail the answer: the real model often writes its reasoning first when a change is possible ([#962](https://github.com/kacperborowieckb/billy/issues/962)). Text after the object fails it, because it can take the object back.
- **Failure.** A failed or late call, an answer that the output limit cut off, and an answer that does not decode write no change and move no cursor. Code counts the failed nights of the step and keeps the end of the failed input, so the next night reads the same range. After the third failed night (`maxFailedNights`), the cursor passes that range. When the failed input is gone before the next night, for example because the Owner removed a fact, code forgets the failed nights and reads the new input. `stopped`, `cost_limit`, and `cost_budget` do not count. A failure while code reads the input also does not count, because no model read that input.
- **One transaction for each step.** The changes, their inverses, their Journal Entries, the row of the step with the new cursor, and the Event id of the run are one transaction. A run after a reset finds its Event id in the row and does not make the step again.
- **After a Forget.** Code also clears the failed nights and the end of the failed input of each step, because the Forget can delete that input.
- **Records.** Each model call writes Usage with the task of the step. Each run writes one Trace (`night_review_ran` or `night_review_failed`) and one Operator metric `night_review`, with counts and no text. The run sends no message and no notice.

### The memory step

- **Input.** Only records with the Trust Level `owner`: the own-words messages of the Owner after the cursor whose Event is done, the text before the answering Turn when its row is `owner`, the Profile facts, the open Open Loops, the Notes that the same Turn captured, Notes that code finds by a search for the words of each message, and the [Notes to compare](#the-notes-to-compare). A forward, a message with an `untrusted` File, a tool result, an `untrusted` reply, and an `untrusted` Note, also one with an open Open Loop, never enter the request. The request also holds the texts of the newest facts that the Owner undid (at most 20). Code gives short ids (`m1`, `n1`, `o1`, `p1`) to the messages, the Notes, the Open Loops, and the Profile facts.
- **Batch.** One batch holds messages up to `compactionHistoryTokenLimit` tokens by the estimate of Compaction, with the replies and the Notes that they bring. The texts of the Open Loops count too. It always holds at least one message. The messages after the batch wait for the next night. The Notes to compare get the tokens that are left.
- **Answer.** A list of changes. Four kinds are built: `save`, a fact and the id of the message that holds it; `close`, the id of an Open Loop, the reason `done` or `dropped`, and the id of the message that says so; `ask`, the id of a Profile fact and the id of the message that contradicts it; and `replace`, the id of a Note and the id of the Note that stands for it. An answer that is not JSON with a list of changes fails the step. Code decodes each entry of the list alone, so a malformed entry or an unknown kind drops only that entry.
- **Checks.** Code checks each change alone and drops only the one that fails. A `save` needs a message of the batch, a text that is not empty and holds no Operator secret, and no Note or Profile entry with the same normalized text. The checks of a `close` are in [The close of an Open Loop](#the-close-of-an-open-loop). The checks of a `replace` are in [The Notes to compare](#the-notes-to-compare). At most `maxUnaskedChangesPerRun` (3) changes of each kind are applied.
- **A saved fact** is an `owner` Note. Its source is the Channel message that says it and the Event of the Turn that answered it, as for `notes` op `add`. It has no Open Loop and no Schedule. Its inverse is stored with the change id, and the short list of newest undo items does not show it. The Owner can ask for the list of changes and undo one ([receipts-and-undo.md](receipts-and-undo.md#the-list-of-changes)).
- **An undone change is not made again.** `NightReviewStore.undoneChanges` gives the undone changes of a kind with their Note ids and their message, and the check of the kind compares them with the new change. Code drops a `save` whose message is the source of an undone save, whose Turn made a Note or a Profile fact that the Owner undid, or whose normalized text is the text of an undone Note or Profile fact. So another missed fact of the same message is not saved either. The same fact in other words from another message depends on the model, which gets the undone facts in its request. Code drops a `replace` of two Notes when the Owner undid a replace of the same two Notes, in either direction.
- **First run.** The migration sets the message cursor to the newest message at the deploy, so code reads no older chat. The Note cursor is empty, so code starts at the oldest Note.
- **After a Forget.** Code moves the message cursor past each message that the Inbox holds. So a later run does not save a forgotten fact again. Facts in messages of that day that no run read yet are not saved. The Note cursor keeps its time and loses the id of a forgotten Note.

### The Notes to compare

A run marks a Note as a [Replaced Note](conversation-and-turns.md#replaced-notes) when another Note already holds everything that is still true in it. The model writes no merged text, and a partial overlap is no change. The code is in `night-review/note-comparisons.ts` and `night-review/replace-note.ts`.

- **Which Notes.** The cursor of the memory step also holds the `lastCheckedAt` time and the id of the last Note that a run read. The next run reads the `owner` Notes after it, the oldest time first, so a new Note and a changed Note come once.
- **Batch.** One night reads at most 20 Notes (`maxSearchLimit`, the most Notes that one search gives to a model), and for each one the 5 most similar `owner` Notes (`defaultSearchLimit`). `Notes.similarTo` finds them with the any-word search of the Note text. The batch ends earlier at the token limit, but it holds at least one Note with its similar Notes. So the backlog of an Owner ends after some nights.
- **No similar Note, no call.** Code passes a Note with no similar Note. A night with no message and no similar Notes makes no model call, and the cursor moves.
- **The request** names the pairs in `noteComparisons`. Each Note has its text, its URL, and the local time when it was kept and last changed, so that the model can see which value is the later one.
- **Checks.** Code drops a `replace` when the two Notes are no pair of the request, when one of them changed after the model read it, when the Owner undid a replace of the two, or when `Notes.replace` refuses it, for example for an open Open Loop or an active Schedule.
- **A full night.** When a run made `maxUnaskedChangesPerRun` (3) replaces, the Note cursor stays, because the batch can hold more duplicates. The next night reads the same range with no Replaced Note in it. Each such night hides 3 Notes, so this ends.
- **After 3 failed nights** the cursor passes the Notes of the failed input, as for the messages.

### The close of an Open Loop

The run closes an Open Loop when an Owner message says that it is done or dropped. The module is `night-review/close-loop.ts`.

- **The reason.** Each close names the Owner message and the reason `done` or `dropped`. No activity for a long time is never a reason. The instructions refuse a matter that is almost done, done in part, or only thought about.
- **"Yes, done".** A short answer counts when the question of Billy stands before it in the request. Only an `owner` row brings that text. The text of an `untrusted` row is not in the request, so the model cannot know what the answer is about.
- **Input.** All open Open Loops of `owner` Notes, with the text, the kind, and the local due time. An Open Loop that the Owner opened again with an undo of a night close is not in the request, so the run never closes it again. The chat still can.
- **No active Brief, no close.** Then the request holds no Open Loop. Code checks the Brief again when it applies the change.
- **Checks.** The message must be in the batch, the Open Loop in the request, and the Note unchanged since code read it. The message must also be newer than the last change of the Note, so an old message never closes an Open Loop that changed or opened again later.
- **The write** is the same `closeOpenLoop` as in the chat, with the same Journal Entry and the same inverse.
- **No message names it** ([0146](../decisions/0146-messages-show-no-receipt-lines-and-no-control-buttons.md)). The close is housekeeping, so the Brief has no line about it. The Owner finds it in [the list of changes](receipts-and-undo.md#the-list-of-changes) and undoes it in words.

### The Profile question

When an Owner message contradicts a Profile fact, the run changes nothing in the Profile. It opens one question, and the next Brief that can ask it ends with it, for example "Are you still at the old job?". The module is `night-review/profile-questions.ts` with the table `profile_questions`: ids and times, with no text.

- **Open.** An `ask` needs a message of the batch and a Profile fact of the request that still exists and that is older than the message. Code opens no second question while one is open, and never a second one about the same entry. An `ask` that code refuses counts as a dropped change. A question stores no inverse, because it changes nothing in memory.
- **In the Brief.** Only the Brief asks. A Brief with the question about a [reached goal](goals.md#the-question-about-a-reached-goal) or with a question of a [Quiet Look](goals.md#goal-help) does not ask it, so a Brief never ends with two questions. The Run block names the fact and its id and tells the model to end the Brief with one short question.
- **Asked once.** The question stores the Event id of the Brief that carries it. It counts as asked only after that Brief is sent, also after a reset that follows the send. Code then writes the Journal Entry `ProfileQuestionAsked`. A Brief that fails or stays silent leaves the question open for the next one.
- **Gone.** Before each use, code looks for the fact. When it was changed or removed, code deletes the question, and the Brief has no line for it.
- **The answer.** It is a normal Owner message Turn. When the message connects to that Brief, the Turn Context Block names the id of the fact, so the model can change it with `update_profile`. The Standing Instruction rule does not change.
- **After a Forget.** A Forget of the fact, or of the Turn of the message behind the question, deletes the question. The Brief that asked, the Turn that follows it, and the Turn of the message hold or link the id, so a Forget of the fact takes them too.

### The Outcome Label step

- **Input.** Each sent Proactive Message whose response window ended, that has an Outcome and no label, in the order of the window end. For each one: its kind, its local send time, its Outcome, its text, and the next `sideSessionRecentChatMessages` (6) Owner messages after the send, also after the window end, so that a late answer counts. Code gives short ids (`p1`) to the Proactive Messages. One batch holds at most `compactionHistoryTokenLimit` tokens, as in the memory step.
- **Untrusted Content.** The text of each Proactive Message is inside the Untrusted Content marker, also when its row is `owner`. The text of a forward or of a message with an `untrusted` File is too. Each Proactive Message has a call of its own with no tools, and code accepts only a label for the message of that call. So an instruction in its text can change at most its own label. A forward stands under each Proactive Message that it came after.
- **Answer.** The id of the message and one label: `useful`, `not_useful`, or `unclear`. Code drops an answer with another id or another label, and ignores each other field. The message of a dropped answer gets `unclear`. When each answer of the night is dropped, the step fails.
- **One transaction.** Code writes the labels of the batch after the last call. A call that fails, a stop, or a reached cost window writes no label of that night.
- **What is stored.** The columns `outcome_label` and `kind` of `proactive_messages`, next to the Outcome. `kind` is `brief`, `follow_up`, `check_in`, `coaching`, or `goal`, from the Schedule that sent the message. Both are empty until the step labels the message. A label never changes the Outcome, and a label is written once. Only the [Follow-up Habits](#follow-up-habits) read it. It has no Journal Entry, no inverse, and no row in `night_review_changes`.
- **First run.** The cursor (the window end and the Event id) starts before the oldest message, so messages from before the deploy get labels too, one batch each night.
- **A message with no label.** A message that the cursor passed after the third failed night keeps no label.
- **An early wait.** When the Outcome of a message is not recorded yet, code reads up to that message and takes the rest in the next night.
- **Limit.** The label is made once. An answer that comes after the night of the label does not change it.

### The goal help step

The step `goal_help` gives one label to each piece of [self-started help](goals.md#what-billy-learns). The code is `night-review/goal-help-review.ts`.

- **Input.** Each told piece with no label whose message has an ended response window: its kind, its goal, its local send time, its text, the name of the tapped button, and the next `sideSessionRecentChatMessages` (6) Owner messages. The text is inside the Untrusted Content marker. One call with no tools has one piece.
- **No call for a silent piece.** With no tap and no later Owner message, code writes `unclear`.
- **Answer.** As in the step `outcomes`: an answer with another id or another label is dropped, and its piece gets `unclear`. When each answer of the night is dropped, the step fails.
- **What is stored.** The columns `label` and `labelled_at` of `goal_helps`, in the transaction of the step. Only the `unclear` of a silent piece is written earlier, when code reads the input, so it stays when the step fails. A label is written once. In the transaction of the step, code stops a running job and drops waiting help of a kind that the new labels stop.

### Follow-up Habits

A Follow-up Habit is a preference for how Billy sets its own follow-ups. The code is `night-review/habit-review.ts` (the step `habits`), `night-review/follow-up-patterns.ts` (the count), and the table `follow_up_habits`.

- **What counts.** The messages of the kind `follow_up` with the label `useful` or `not_useful` that were sent in the last 56 days. `unclear`, a message with no label, the Brief, a Check-in, and a coaching message do not count.
- **The groups.** Four parts of the local day (night 00:00-06:00, morning 06:00-12:00, afternoon 12:00-18:00, evening 18:00-24:00) and two kinds of day (Monday to Friday, Saturday and Sunday). Code compares each group with all other follow-ups. It counts a message in the time zone that the Owner had at its send (the column `sent_time_zone` of `proactive_messages`), so a later move does not shift old messages. A message from before that column counts in the current time zone.
- **A pattern** needs at least 10 clear labels in the group, at least 10 in the others, and a difference of 25 points between the shares of useful follow-ups. These are the values of the coaching signal `pattern` ([Routines](routines.md#signals)), and the code uses the same constants.
- **What a pattern supports.** A better part of the day supports `prefer`. A worse part of the day supports `avoid` and `fewer`. A worse kind of day supports only `fewer`, because a habit names a part of the day to prefer or avoid. So `fewer` always names its time. At most one habit exists for each group.
- **The model decides the cause.** With a pattern that has no habit, code makes one call with no tools. It holds each such pattern with its numbers and its supported habits, and the messages behind them, the newest first and at most `compactionHistoryTokenLimit` tokens: the local send time, the label, the text, and the next Owner message. The text of each message is inside the Untrusted Content marker. The model answers `no_change` when another cause explains the pattern, for example one topic, and in each doubt. Else it names one pattern and one habit. So a night learns at most one habit.
- **Checks.** Code counts again before it writes. An answer with an unknown pattern, a habit that the numbers do not support, or a value outside the closed list fails the step, as for an answer that does not decode. So outside text can at most choose a habit that the numbers support.
- **No pattern, no call.** With no open pattern, or with no new clear label since the last answer, the step ends with `no_input`.
- **A habit goes away.** At the start of the step, code removes each habit whose pattern no longer holds, with no model call. This also happens when `avoid` worked so well that fewer than 10 labels of that time are left in the 56 days. Billy then tries that time again.
- **In each Turn.** Code writes each active habit as one short line in the [Owner Context Block](conversation-and-turns.md), with no numbers. So the block changes only when a habit changes.
- **Only a preference.** The instructions say what a habit changes: the time and the number of new follow-ups that Billy sets by itself. The words of the Owner win over a habit. The due time of the Open Loop wins too: a habit never moves a follow-up past it and never leaves out the follow-up before it. So `fewer` leaves out only checks of an Open Loop that has no due time, and not of an important matter. No code reads a habit to change, hold, or refuse a Schedule. So a habit changes no Reminder, Scheduled Task, Schedule that the Owner asked for, Check-in, Brief, Quiet Hours, or Budget.
- **The Owner asks.** `changes` op `list` gives each active habit with its numbers of now and its undo id ([receipts-and-undo.md](receipts-and-undo.md#the-list-of-changes)).
- **An undone habit is not learned again.** Code leaves the pattern of the same group in the same direction out of the request.
- **After a Forget.** A habit names no record, so the Forget keeps it. The labels of forgotten messages are gone, and the next night counts again.
- **Limit.** No test proves that a habit helps the Owner ([0114](../decisions/0114-night-review.md#known-limits)).

## Known limits

- Code proves that the done words of a skipped Reminder are from the Owner. The model decides if they are about this Reminder. The line in the Brief shows a wrong skip.
- A reset after `SendStarted` and before the confirmation can lose a Reminder or a Scheduled Task result. Telegram has no idempotency key, so code does not send again.
- Without an active Brief, no Reminder is skipped as done, the Night Review closes no Open Loop, and each fold is a skip. Only the goal news has another way to the Owner ([goals.md](goals.md#with-no-brief)).
- No code stops the model from setting a Scheduled Task for a morning summary. Only the instructions do.
- A stored time zone creates the Brief, and op `brief` needs a known time zone. An Owner who has only the Instance `defaultTimeZone` gets no Brief.
- An Owner message that arrives between the real send of a Proactive Message and the write of its sent instant is not connected to it.
- The model can set `ownerAskedForSchedule` wrongly. The Schedule then is an Owner Schedule: Owner limit, no Quiet Hours, no send Budget.
- `schedules` op `change` can give an Owner Schedule a prompt that the model wrote. The origin stays `owner_asked`.
- A Brief that merges a follow-up with a Focus starts `untrusted`. It then follows the read rules of an `untrusted` run, for example for a calendar that is not a Source Connection ([mcp-connections.md](mcp-connections.md)).
- A tool result is cut at `mcpResultMaxCharacters` (8,000 characters). The Brief does not see a request at the end of a longer mail. A search that finds more than about 9 conversations is also cut, so the Brief can miss the older ones. It does not say that something was cut.
- Each read of a mail uses the tool steps of the Turn (`maxToolSteps`). A Brief that reads many mails one after the other can reach the limit and fail. In the paid run, the model made its reads in one step.
- When the Run block of a Brief holds outside text with no source, for example a quoted forwarded message, a free text mail search is denied until the Brief has read another own account, for example the calendar. An Owner with only Gmail can then get a Brief that says nothing about mail.
- The Write-back of a `model_text` run is `untrusted`, also when its message holds no outside text.
- A Focus of a Side Session is never stored, also one that only says what to check. The run loads only the linked Open Loops and has the fixed tool set.
- The Receipt item of a follow-up names only the due time, not the Focus.
- An expired-Approval entry names only the tool (`call_mcp_tool` for a service), so the model can name the change only when the chat lines show it. A Brief with an uncertain send that did not arrive, or that arrived in part, still ends the period of its list.
- Operator metrics are best effort. A reset can lose or repeat a data point. A repeat carries the same Event id, and readers count distinct Event ids.
- No real-model Eval Case covers Outcomes, "less of this", the Focus, or the Brief list of expired Approvals.

## Why

- One Schedule primitive with its own store and one alarm gives exact control of time zones and lateness, and sends each due time at most once. A reset after the send started can lose a send (see Known limits). The model gives local times and never does UTC math ([0013](../decisions/archive/0013-schedules-and-time.md), [0014](../decisions/archive/0014-schedule-actions.md)).
- Code delivers a Reminder with no model call: cheap, fast, and safe from model errors ([0013](../decisions/archive/0013-schedules-and-time.md)). The [Reminder check](#reminder-check) runs before the delivery and not in it, for the same reason ([0120](../decisions/0120-reminder-check.md)).
- A failure completes the Schedule, because the Inbox key blocks a second fire of the same due instant ([0016](../decisions/archive/0016-scheduled-task-failure-and-lateness.md), [0018](../decisions/archive/0018-reminder-failure-completes-the-schedule.md)).
- A stored prompt runs with no Owner present, so a daily Budget bounds its cost ([0015](../decisions/archive/0015-scheduled-task-turn.md), [0017](../decisions/archive/0017-scheduled-task-limits.md)).
- Hard limits in code keep proactivity useful and not annoying. Outcomes are evidence, not stop rules ([0019](../decisions/archive/0019-proactivity.md)), except for the messages about a goal ([0119](../decisions/0119-quiet-looks-and-the-back-off-of-a-goal.md)).
- Code cannot read the intent of the Owner or mark a stored prompt, so code decides `setBy`, records the Prompt Origin, runs model text `untrusted` with a fixed tool set, and admits only a Focus in the Owner words ([0020](../decisions/archive/0020-follow-ups-set-by-the-agent.md), [0072](../decisions/archive/0072-prompt-origin-and-agent-run-tools.md), [0077](../decisions/archive/0077-follow-up-focus.md)).
- An expiry time never changes, so the plan times of two Briefs split all expiries with no gap and no overlap ([0074](../decisions/archive/0074-brief-names-expired-approvals.md)).
