# Routines

The current rules for Routines, Trackers, Check-ins, and the Metrics that code computes for them. Terms follow [CONTEXT.md](../../CONTEXT.md). The design and the later steps are in [decision 0094](../decisions/0094-routines-trackers-and-coaching.md). The code is in `apps/agent/src/routine`.

This doc holds five slices of 0094: a daily habit from a chat message to a Check-in that code sends (issue [#629](https://github.com/kacperborowieckb/billy/issues/629)), logs and changes in words, with drafts and the Manifest card (issue [#630](https://github.com/kacperborowieckb/billy/issues/630)), and the query language with the gym log (issue [#631](https://github.com/kacperborowieckb/billy/issues/631)), smart Check-ins: rhythms, conditions, merged Check-ins, snooze, and day states (issue [#632](https://github.com/kacperborowieckb/billy/issues/632)), and coaching: signals, suggestions, and the Sunday review (issue [#633](https://github.com/kacperborowieckb/billy/issues/633)). Each later ticket of [#187](https://github.com/kacperborowieckb/billy/issues/187) updates this doc.

## Parts

- **Routine.** A row of `routines` with a name, a state (`active`, `paused`, or `held` with a `held_until` date), a current version, an origin (`owner_asked`), the Trust Level of the run that set it up, and the source Event. The table `routine_versions` holds the typed manifest of each version: the Tracker ids, the Check-in (its Schedule id, local time, rhythm, and conditions), the state of the Routine in that version, the weekly target, and the Coaching Level of the Routine. A manifest written before #632 has no rhythm, conditions, or state; code reads it as daily, with both conditions on, and `active`.
- **Weekly target.** Optional, in the manifest: `{perWeek, field?, effectiveFrom}`. With no field it counts the done days of a week (a whole number from 1 to 7). With a field it is the weekly sum of a `number`, `duration`, or `count` field, in the current unit of the field. `effectiveFrom` is the local day of the change, so a new target never rewrites a past week. A change that keeps the same `perWeek` and field keeps the earlier date.
- **Tracker.** A row of `trackers` with the Routine id, a name, and a current version. `tracker_versions` holds the field list of each version. A setup makes one Tracker with a `done` field (the yes or no habit preset), the fields of the preset that it names, and the fields that the setup names.
- **Workout set preset.** `preset: "workout_set"` adds `exercise` (text), `weight` (number in `kg`, or `lb` with `unit: "lb"`), `reps` (count), and `sets` (count, optional). It is a composition of field types, not a new type. "Bench 80x5x3" is `{"exercise": "bench", "weight": 80, "reps": 5, "sets": 3}`.
- **Field.** A key that never changes, a closed type (`done`, `number`, `count`, `duration`, `choice`, `scale` from 1 to 5, `text` of at most 200 characters, `time` as HH:mm), and optional: a label, a unit (`number` needs one; `duration` is in `min` unless it names a time unit), the options of a `choice`, and `optional`. The fields of a setup are required. A field that a change adds is optional, so old entries stay valid.
- **Entry.** A row of `tracker_entries`: the Routine id, the Tracker id and version, the period, the values, the origin (`check_in` or `words`), the record state (`confirmed` or `draft`), the Trust Level of its source, and the source Event. An amount is stored with the unit that the Owner gave (`{"amount": 5, "unit": "km"}`). A check-in tap stores `{"done": true}` or `{"done": false}`.
- **Revision.** A row of `entry_revisions`: the earlier values of an entry after a correction, with the Event of the correction.
- **Check-in answer.** A row of `check_in_answers`, keyed by the Routine id, the Routine version, and the period. It points to its entry.
- **Query miss.** A row of `query_misses`: a miss kind from a closed list, the Tracker id (or NULL), and the time. It holds no Owner text. It is the input for code mode ([decision 0107](../decisions/0107-code-mode-and-read-only-compute.md), [#192](https://github.com/kacperborowieckb/billy/issues/192)). The Operator reads the query misses of one Owner with `pnpm control query-misses`. The command uses the Operator route `GET /operator/query-misses`. It gives the count for each miss kind and for each Tracker id. Each count has the first and the last time recorded. A miss with a NULL Tracker id counts under "no Tracker".

## Setup

- The model calls `change_routine` with `op: "set_up"` and `values: {"name", "checkInTime", "rhythm"?, "onlyIfNotLogged"?, "nudge"?, "preset"?, "unit"?, "fields"?}`. The name is at most 40 characters. The time is a local `HH:mm`. Each field has a key (lowercase, at most 30 characters), a type other than `done`, and its unit or options. With no known time zone, the call fails and tells the model to ask for it.
- In one transaction, code writes the Routine (version 1), its manifest, the Tracker and its version, and a Daily `CheckIn` Schedule at the check-in time in the time zone of the Owner. The Schedule is Daily for each rhythm; code skips the days that the rhythm does not ask ([Check-in rhythm and conditions](#check-in-rhythm-and-conditions)).
- **Exactly once.** A repeated call with the same name in the same Event returns the stored Routine and changes nothing.
- **No card for the Owner's own words.** When the Turn answers the Owner's own message, the call runs at once. Its output gives a `saved` Receipt item: "Routine set: <name>, check-in <rhythm> at <time>", for example "check-in daily at 21:00" ([Receipts and undo](receipts-and-undo.md)). This holds also when the history of the Conversation is `untrusted` ([Owner words](#owner-words)).
- **A card in each other case.** For a forwarded message and a Turn with no Owner message (for example the reply after a tap), the call needs a tap. The gate asks the Owner with the Manifest card, and nothing changes before the tap. A run that cannot ask the Owner refuses the call ([Approvals and trust](approvals-and-trust.md)).
- **Undo.** The setup stores the inverse `DeleteRoutine` (the Routine id and its `changedAt`). An undo in words cancels the Check-in Schedule and deletes every row of the Routine. Code refuses the undo when the Routine has an entry, a later version, or another `changedAt` (a pause, a hold, or a resume changes it).

## Logs in words

- `change_routine` with `op: "log"` and `values: {"entries": [{"routineId", "values", "period"?}]}` writes each entry. One call logs several entries, also of several Routines ("ran 5k, read 30 min").
- **One fit or one question.** Code checks each entry against the current Tracker version: each key is a field, each required field has a value, and each value parses for its type and unit. A log that omits `done` logs `done: true`. When one entry does not fit, code writes nothing and tells the model why, and the model asks the Owner one question with Choices of `log` calls. When no Routine fits, the model offers a `set_up` as a Choice. The model picks the Routine; it logs with no question only when exactly one Routine fits.
- **Periods.** A log with a period (`YYYY-MM-DD`) backfills that day. A period after today fails. A log with no period counts for the local day, and before 04:00 local time for the day before (the 04:00 rule of 0094 section 4). Code reads the local clock, so the rule holds on the days the clocks change.
- **Record state.** In an `owner` Turn with Owner words a log writes `confirmed` entries with the Trust Level `owner`. With no Owner words (for example in the reply after a tap) it writes `draft` entries with the Trust Level `untrusted`, also in an `owner` run. In an `untrusted` Turn with Owner words, code checks each entry against the Owner's words: an entry whose values are all in the words is `confirmed` with the Trust Level `owner`, and each other entry is a `draft` ([Owner words](#owner-words)). The model cannot set the record state. A `log` from a tap of a Choice writes `confirmed` entries with the Trust Level of the Choice's Turn.
- **"Log this?"** The result of a draft log tells the model to offer the drafts with `make_proposal`: one Choice "Log this" with the action `change_routine` `confirm` and the entry ids. `confirm` runs only from a tap, and it fails as a direct call. The tap sets the record state to `confirmed` and keeps the Trust Level of the source.
- **Correction.** `correct` with `{"entryId", "values"}` merges the new values into the entry, checks them against the current Tracker version, keeps the earlier values in `entry_revisions`, and changes the entry in place.
- **Delete.** `delete_entry` with `{"entryId"}` deletes the entry, its revisions, and its Check-in answer.
- **Undo.** A `log`, `correct`, `delete_entry`, and `confirm` each store the inverse `RestoreEntries`, so the Owner can undo them in words ([Receipts and undo](receipts-and-undo.md)).
- The model finds entry ids in the log result and with `routines` op `entries`.
- **Numbers of a set.** For a Tracker with a `weight` number and a `reps` count, each entry in a log result, a correction, and `entries` has `fromCode`: `volume` (weight × reps × sets, with 1 set when `sets` is empty) and `e1rm`, the estimated 1RM by the Epley formula (weight × (1 + reps / 30), and the weight itself for 1 rep), in the current weight unit and rounded to 2 decimals.

## Changes in words

- **Versions.** `change` with `{"routineId", "version", "name"?, "checkInTime"?, "rhythm"?, "onlyIfNotLogged"?, "nudge"?, "addFields"?, "renameFields"?, "units"?, "target"?, "coachingLevel"?}` makes a new Routine version. `target` is `{perWeek, field?}`, or `null` to remove it; code refuses more than 7 days a week and a field that is not a number, duration, or count. `coachingLevel` is a level for this Routine, or `null` to follow the Owner's level. Each later version keeps the target and the level. A field change also makes a new Tracker version. A rename changes the label of a field, and its key stays. A new check-in time moves the Check-in Schedule. Old entries keep their shape and their Tracker version.
- **Units.** A unit change converts at query time and never rewrites an entry. Known units convert inside their kind: `m`, `km`, `mi`; `g`, `kg`, `lb`; `s`, `min`, `h`; `ml`, `l`. Code refuses a unit of another kind. Another unit (for example `pages`) only matches itself.
- **Pause, hold, resume.** `pause` and `resume` take `{"routineId", "version"}`; `hold` also takes `until` (a date, included). They change the state and make a new Routine version, so an older card or Check-in button fails as stale. A `hold` date before today fails. A paused Routine, and a held Routine up to and including its date, sends no Check-in: the Schedule stays active, and each occurrence completes with no send. After the date, a held Routine sends again with no call; its state stays `held` with the past date until a resume. Logs in words still work in each state.
- **Stale calls.** Each change, pause, hold, and resume names the version that it expects. When the Routine has another version, the call changes nothing, the model gets the current version, and a tap of an older card or Choice fails with "The Routine changed after this was offered". A tap for a gone Routine fails with "The Routine is gone", and for a gone entry with "The logged entry is gone".

## Owner words

- **Owner words.** The text of the Owner's own messages of a Burst with none forwarded ([Approvals and trust](approvals-and-trust.md#value-source)). What the history, the Turn Context Block, or a tool of the Turn holds does not remove them. A Proactive Turn, a Scheduled Task, and the reply after a tap have none.
- **Runs at once.** In a Turn with Owner words, `set_up`, `change`, `pause`, `hold`, `resume`, and `coaching` run with no card, also when the run is `untrusted` because of its history. The gate records the untapped path `owner_words`.
- **Receipt line and undo in words.** A setup gets the `saved` line "Routine set: <name>, check-in <rhythm>". A change, pause, hold, and resume that run with no tap get the `saved` line "Routine changed: <name>, version <n>" ("Routine paused", "Routine held until <date>", "Routine resumed"), and a coaching op gets "Coaching set: <change>". Each one can be undone in words: a setup with `DeleteRoutine`, a change, pause, hold, or resume with `RestoreRoutine`, and a coaching op with `RestoreCoaching` (the Coaching Level and the muted coaching kinds that the call changed, put back together) ([Receipts and undo](receipts-and-undo.md)). A setup that a tap of an `untrusted` card ran, and a change, pause, hold, resume, or coaching op that any tap ran, get no line, because the Owner saw the card. A setup from a tap of an `owner` Choice keeps its line.
- **Trust Level.** Code stores a setup or change of such a run with the Trust Level `owner` when it finds each label that the call writes (the name, each new field key as written or with spaces for underscores, each choice option and unit that is not a known unit, and each new label) in the Owner's words, because those labels come from the Owner. A pause, hold, resume, or coaching op writes no label and keeps the Trust Level of the Routine. When a label is not in the words, the Routine is `untrusted`, and it stays so after later changes, except a rename in the Owner's words of a habit whose name is its only written label (its only field is `done`): that rename gives the Trust Level of the run, `owner` when the new name is in the words. So the labels that code reads from storage (the Owner Context Block, the `routines` tool, and later results) come to the model inside the Untrusted Content marker. A marked label in the Owner Context Block makes each later Turn `untrusted`, like an untrusted history row: an Owner message Turn keeps its Owner words, and a Scheduled Task or Proactive Turn gets the checks of an `untrusted` run. The tool result gives the model the `saved` line with the marked label, and code removes the markers only from the line that the Owner sees. A log or a correction whose values are in the Owner's words keeps the Trust Level `owner` for its entry.
- **Runs when the values are in the words.** `correct` runs with no card only when code finds each of its new values in the Owner's words; otherwise the gate asks the Owner. A correction keeps the earlier values as a revision.
- **A delete always asks.** The undo of a delete helps only when the Owner knows of the delete, and a delete gets no Receipt line. So it always asks with one short card ("Delete the entry ..."), also when the words name its values. The tap deletes the entry.
- **The undo list names no outside text.** The list of changes that can be undone in the Turn Context Block names an `untrusted` Routine as "a Routine", for example "Routine set: a Routine, check-in daily at 21:00", so the next Turn keeps its Owner words.
- **How code finds a value.** A number with or without a unit, with unit words such as "5k" for 5 km, "miles", and "min", the same number with no unit word or in the same unit, or a number in another known unit of its kind that converts to within 0.5%; a number followed by any other word ("5 oz", "5 today") does not count; a count or a scale as the same number; a choice label or a text as written, as whole words ("bad" is not in "badminton"); a number only at the start of a word ("room5" holds no 5); a time as "7:30" or "7pm". `done: true` needs a done word ("did", "done", "went", "finished", "completed", "yes") or another value of the entry in the words, and no skip word. `done: false` needs a skip word ("skip", "skipped", "missed", "didn't", "not", "no").
- **Trade-off.** Untrusted text in the history can steer such a setup or change. The bound: the Owner wrote the message, the Routine reaches only the Owner's records and sends only to the Owner through the send Budget, a setup shows its Receipt line, and the Owner can undo it in words ([0095](../decisions/0095-routine-changes-in-the-owners-own-words.md)). The gate has no Routine rule: `change_routine` declares what each op needs from the Owner words ([0103](../decisions/0103-no-tool-exceptions-in-the-gate.md)).
- **Not for reach beyond the Owner.** A Routine that uses a Connection or sends to another person always needs the card. No Routine can do so yet; a member kind that adds such reach must make `change_routine` ask for it.

## The Manifest card

- In a Turn with no Owner words, each op except `log` needs a tap, so the gate asks the Owner and nothing changes before the tap.
- **One line.** For `set_up`, `change`, `pause`, `hold`, `resume`, and `coaching`, the card is one code-written question with three buttons and no header, for example `Start "Gym": check-in weekdays at 21:00?` with [Start] [Details] [No]. The verb is Start, Change, Pause, Hold, Resume, or Set (`Set coaching: Coaching level: strong?`). A change line lists its diff lines. A message with other Approvals keeps the header "This waits for your Approval:".
- **Details.** [Details] sends the full manifest that code writes: "Routine card. Nothing changes before your tap.", the Routine and its version (with the next version for a change), the Tracker fields and the Check-in (the send slot) of a setup, one diff line for each change (`+` a new field, `~` a name, a check-in time, a label, or a unit), the coaching change, the line of what it can do ("Can: write the entries of your Routines and send their check-ins to you."), the line of what it reaches (only the Routine records, no Connection, sends only to the Owner), and the cost line (Check-ins make no model call and count toward the daily message Budget). The Pending Approval stores it in `owner_details`, and the button labels in `answer_labels`.
- A `correct`, `delete_entry`, or `confirm` asks with its code line, for example "Correct Run, Sun 6 Dec: distance 8.5 km".
- The full manifest is still the summary of a Choice action of an `untrusted` Proposal. In an `owner` Proposal the action shows its code line.
- **Card statuses are code text.** The model gets each card status marked as code text ([Conversation and Turns](conversation-and-turns.md)).
- **Trust after a change.** A change, pause, hold, or resume that a tap of an `untrusted` card approved sets the Trust Level of the Routine to `untrusted`, and it stays so. The name, field keys, labels, and choice options of an `untrusted` Routine, and the values of each entry of an `untrusted` Routine or with the Trust Level `untrusted`, come to the model inside the Untrusted Content marker. A correction that a tap of an `untrusted` card approved makes the entry `untrusted`. A setup tapped from an `untrusted` card gives no `saved` Receipt line, because the Owner saw the card.
- **The Owner sees the plain name.** Text that code sends to the Owner shows the name of an `untrusted` Routine with no Untrusted Content marker: the Short line of a `change_routine` call (the Approval line of a `log`, `correct`, `delete_entry`, or `confirm`), the Check-in message and the Short lines of its Choices, the code line after a Check-in tap, the Short lines of the coaching Choices, and the `saved` Receipt line. Code makes the Owner text from the model text and removes only the markers around the label. The model keeps the marked label: in the summary of the Pending Approval, in the Conversation row of the Check-in and of its code line, and in the tool result.

## Check-in rhythm and conditions

- **Rhythm.** `rhythm` is `"daily"` (the default), `"weekdays"` (Monday to Friday), `{"weekdays": ["Monday", ...]}`, or `{"everyDays": n}` with n from 2 to 30. Every n days counts from the local day of the setup or the change. Code checks the rhythm of the period when the Check-in fires, and a day that the rhythm skips completes the Schedule with no send.
- **Only if not logged today.** `onlyIfNotLogged` (default on): code sends no Check-in for a period that has a `confirmed` entry, from a tap or from a log in words. A draft does not count.
- **Nudge.** `nudge` (default on): when exactly the 2 due periods before the period of the Check-in are `missing`, the Check-in text adds "The last 2 check-ins had no answer, and that is fine." A third missing period gets no second nudge. The nudge is part of the Check-in, so it goes through the proactive gate and counts toward the send Budget like each Check-in.
- A change of the rhythm or a condition makes a new Routine version, and the Manifest card shows a `~` line for it.

## Check-in

- The Schedule Action `CheckIn { routineId, period? }` is stored as `check_in` with the Routine id in the `text` column, or `<routine id>/<period>` for a snoozed Check-in. Its `setBy` is `owner`, so it does not count toward `maxActiveAgentSchedules` or `maxActiveScheduledTasks`.
- `change_schedule` and `cancel_schedule` refuse a Check-in Schedule with a message for the model. The Owner stops a Routine with the undo of its setup or a Forget.
- **The gate.** A Check-in goes through the proactive gate, also for a Routine that the Owner asked for. Quiet Hours hold it to their end. When the Proactive Messages sent today are at or over the send Budget, code folds it: the Schedule completes, the Journal gets `ProactiveMessageFolded` (or `ProactiveMessageSkipped` with no active Brief) with no Open Loops, and nothing is sent. The cost Budget and the Owner Cost Limit do not apply, because a Check-in makes no model call.
- **Merge.** A Check-in is never merged into a Proactive Turn, and a Proactive Turn never takes a Check-in. When a Check-in passes the gate, it takes each other active `CheckIn` Schedule due at most the merge window after now (`proactiveMergeWindowMillis`, 30 minutes), also a snoozed one. The Journal records the merged Schedules (`ProactiveMessageMerged`), so a retry sends the same set. Code completes each merged Schedule, checks each one as if it fired alone, and sends one Proactive Message: one text that names each Routine and its day ("Check-ins:" and one line each, "Did you do them?"), with the buttons of each Check-in. Two Check-ins of the same Routine and period become one. The merged message counts once toward the send Budget.
- **The send.** Code makes no model call. It plans a Proactive Message row, drafts one Choice Proposal for each Check-in with the Choices Done, Skip, Later, and Tomorrow, and sends the text "Check-in: <name>, <date>. Did you do it?" with the buttons. Done and Skip each hold one frozen call of `answer_check_in` with the Routine id, the Routine version, the name, the period, and the answer. Later and Tomorrow each hold one frozen call of `snooze_check_in` ([Snooze](#snooze)). Each action is quick, so the message has only the four buttons. The Proposal expires after `proactiveResponseWindowMillis` (24 hours).
- A confirmed send records the Proactive Message as sent (it counts toward the Budget), writes the Operator metric `proactive_message`, completes the Schedule, and appends a Write-back of the kind `Check-in`.
- Code sends no Check-in when the Routine is gone, when it is paused or held for the period, when the rhythm skips the period, when an answer for the Routine version and the period exists, or when `onlyIfNotLogged` is on and the period has a `confirmed` entry. It completes the Schedule.
- **The period.** A snoozed Check-in keeps the period that its action names. The period of each other Check-in is the local date of its occurrence: the local date of the fire, or the day before when the local time of the fire is earlier than the check-in time. So a Check-in that Quiet Hours held from 23:00 to 08:00 asks about the day before, and a late tap at 01:30 logs the day of its Check-in.

## Snooze

- A tap of Later or Tomorrow runs `snooze_check_in`, a tool of a tap only, like `answer_check_in`. Each button is bound to the Routine version and the period: a tap of a Check-in of an older version moves nothing and code answers "I could not move this check-in: the Routine changed or is gone." It writes a one-off `CheckIn` Schedule with `setBy: owner` and the period of the Check-in. The action is stored as `check_in` with the text `<routine id>/<period>`.
- Later asks again 2 hours after the tap. Tomorrow asks again on the next day at the check-in time of the Routine; before 04:00 local time, the next day is the day after the day before (the 04:00 rule), so a tap at 00:30 asks again the same calendar day.
- The snoozed Check-in goes through the same gate, merge, and checks as each Check-in, except the rhythm, because the Owner asked for it. It asks about its own period, so a tap of Done logs that period.
- After the tap, code sends one line and starts no model Turn: "Moved: <name>, <date>. I will ask again in 2 hours." or "... tomorrow at <time>." When the Routine is gone or changed, the line is "I could not move this check-in: the Routine changed or is gone."
- A Forget of the Routine finds the snoozed Schedule, because its text holds the Routine id.

## Day states

- Code gives each period of a Routine one state: `done` (a `confirmed` entry with `done: true`), `skipped` (only `confirmed` entries with `done: false`), `paused` (the Routine was paused, or held up to and including its date, in the version of that day), or `missing` (a due period of the rhythm before today with no `confirmed` entry). An ignored Check-in is `missing`, never failed.
- The version of a day is the last version whose local creation day is on or before that day. The first version starts on the day of the first Check-in after the setup, and no later version starts before that day, so a setup after the check-in time gives that day no state, also with a change on the same day. For the current version, code takes the state from the `routines` row.
- A day before the setup, a day that the rhythm skips with no entry, and today with no entry have no state.
- `routines` op `describe` gives the states of the last 14 days. The nudge counts the `missing` states just before a period.

## A tap

- A tap answers the Proposal and runs its `answer_check_in` call, as each Choice runs ([Proposals and Choices](proposals.md)). The tap records the Outcome `acted` of the Check-in.
- `answer_check_in` is a tool of a tap only. The model never gets it, so model text cannot write an answer.
- In one transaction, code inserts the Check-in answer for the Routine version and the period, and only when that insert wrote a row, the entry. So a second tap for the same Routine version and period writes nothing.
- The record state is `confirmed` for a tap of an `owner` Proposal. A tap of an `untrusted` Proposal writes a `draft`. A tap never changes the Trust Level of its source.
- A tap of a Check-in of an older Routine version fails with "The Routine changed after this check-in was sent". A tap for a Routine that is gone fails with "The Routine is gone".
- **The code line.** After the tap, code sends one line and starts no model Turn: "Logged: <name>, <date>. Streak <n>, <done> of <days> this week." or "Skipped: <name>, <date>. <done> of <days> this week." When the answer did not write, the line is "I could not log this check-in: the Routine changed or is gone." The line goes to the Conversation as a `receipt` row.

## Metrics

- A Metric is a typed query that code runs (origin `code`). The model never computes a number: it reads each number from the `routines` tool.
- **Code line and describe.** The code line after a tap and `describe` use `Streak` (the count of `done` periods that end at a period) and `DoneCount` (the `done` periods in a range, both ends included). The week starts on Monday. "<done> of <days> this week" counts the done days from Monday to the period, and the days so far in that week. `describe` gives the streak ending today, or yesterday when today has no done entry.
- A period counts as done when it has a `confirmed` entry with `done: true`, from a tap or from a log in words.

### The query language

`routines` with `op: "query"`, a `routineId`, and one `query` object runs one Metric over the entries of the Tracker of that Routine, in all Tracker versions, with the fields of the current version. The grammar comes back in the result of `describe` and of a query that does not fit it, not in the tool definitions.

- **Shape.** `{aggregate, field?, where?, from?, to?, groupBy?, compareTo?, derived?, drafts?}`. `to` is today when it is not given (the local day, with the 04:00 rule). `from` is the first entry when it is not given.
- **Filters.** `where` holds at most 10 `{field, op, value}`. `op` is `=`, `!=`, `>`, `>=`, `<`, or `<=`. A number field compares with a number in its current unit or with a text such as "80 kg", which converts. A text or choice compares with `=` and `!=` only, ignoring case and spaces at the ends. A `time` compares in order with a value as HH:mm. `done` compares with `true` or `false`.
- **Aggregates.** `count` (the entries, or the entries with the field), `sum`, `average`, `min`, `max`, `last` (the value of the newest entry and its day), `best` (the highest value and its day), `streak` (the done days in a row up to `to`, or up to the day before when `to` has no done entry), `distinct_count` (ignoring case), and `done_rate` (done days divided by all days from `from` to `to`, with the counts). Sum, average, min, max, and best need a number field. Streak and done rate take no field.
- **Groups.** A group of a number field has the rounded number as its name, in number order. `groupBy` is `{period: day | week | month | weekday | weekpart}`, `{field: key}`, or `{routineDays: routineId}` (the days with a done entry of that Routine, against the other days). A period group of `done_rate` counts each day of the range in its group, also a day with no entry.
- **Compare.** `compareTo: {from, to}` runs the same Metric over a second range and gives both values and the difference.
- **Derived fields.** `derived` holds at most 5 `{key, expression}`. An expression has `+`, `-`, `*` (or ×), `/` (or ÷), parentheses, numbers, number fields of the Tracker, and `e1rm(weight, reps)`. A Tracker with `weight` and `reps` also has `volume` and `e1rm`. A division by zero gives no value for that entry.
- **Numbers.** Amounts come in the current unit of the field, and the answer names it. Each number is rounded to 2 decimals. The answer says `includesDrafts`.
- **Drafts.** A query reads only `confirmed` entries unless it has `drafts: true`.
- **Limits.** At most 10,000 entries read from the first `from` to the last `to` of the query (also of the Routine of `routineDays`), 50 groups, 10,000 days in a range, 10 filters, 5 derived fields, 1 level of derived fields (a derived field uses only Tracker fields), and 1 query for each call. A query over a limit gets `refused` with the reason, and the model tells the Owner the reason or runs a narrower query.
- **Not computable yet.** A question outside the language gets "I cannot compute this yet". When the model sees that the grammar cannot answer it, it calls `op: "cannot_compute"` with a `kind` (`percentile_or_median`, `correlation`, `forecast`, `trend`, `time_of_day`, `across_more_routines`, `text_search`, or `other`). When code finds a query that it cannot run (`compare_with_group`, `streak_by_group`, `done_rate_by_field`), it answers the same. Both write a query miss with the kind and the Tracker id, and nothing else. The tool stays `Read`, because the miss holds no Owner content ([0094](../decisions/0094-routines-trackers-and-coaching.md) section 7).
- A query that does not fit (an unknown field, a sum of a text, `from` after `to`) fails with the problems and the grammar, and writes nothing.
- `routines` also lists the Routines with their version and state, describes one Routine with its fields and the numbers above, and lists the entries of one Routine (op `entries`, newest first, at most 50, with an optional date range). Amounts come in the current unit of each field and labels replace keys. `entries` reads only `confirmed` entries, unless it asks for drafts with `drafts: true`, and its result says `includesDrafts`.

### Pinned Metrics

- Code pins the Metrics of each Routine: **Done days** (`done_rate` grouped by period, its `doneDays`, unit "days") for every Routine, and **Volume** (`sum` of `volume`, in the weight unit) for a workout set Tracker. The Owner cannot pin or unpin a Metric yet, and the Routine version stores no pins (`src/routine/pinned-metrics.ts`).
- Each pinned Metric has two windows that end today (the local day, with the 04:00 rule): **Week** (the 8 weeks from the Monday 7 weeks back, grouped by week) and **Month** (the 6 months from the first day of the month 5 months back, grouped by month). Each window is one query of the query engine. A period with no entries is 0 for Volume, because a sum of no entries is 0.
- The delta line compares the last two periods: "+2 vs last week", "-1 vs last month", or "Same as last week". Code writes it from the numbers of the query.
- A window whose query is refused (for example, over 10,000 entries) is left out, and a Metric with no window is left out.

### The progress screen

- The app sends `ReadProgress` over the device socket, and the Personal Agent answers `Progress` with each Routine (in setup order), its name, its state (`active`, `paused`, or `held` with `heldUntil`), and its pinned Metrics with their windows (`@repo/contracts/routine-progress`). Each window has at least 2 numbers. The app computes no numbers.
- The Progress screen of the app opens from the ... menu. It shows each Routine as a section with its pinned Metrics as metric tiles (the Week and Month chips of the tile switch the window). With 2 or more Routines, choice chips pick All or one Routine. A paused or held Routine says so next to its name.
- The phone cache keeps the newest list. The screen shows it at once, also offline, and the app reads a new list when the screen comes into focus, after each connect, and after each `TranscriptChanged`. Each new list replaces the cached one, so a forgotten Routine leaves the screen and the phone cache at the next read. An unpair clears it with the rest of the phone cache ([Mobile Channel](mobile-channel.md)).

## Coaching

The design is in [0094](../decisions/0094-routines-trackers-and-coaching.md) section 8. The code is in `apps/agent/src/coaching`.

### Coaching Level and Mutes

- The Owner Preference `coaching_level` is `off`, `light`, `active` (the default), or `strong`. A Routine version can hold its own `coachingLevel`, which wins for the signals of that Routine.
- The daily allowance of suggestions in their own message: `off` 0, `light` 0, `active` 1, `strong` 3. With `light`, code adds at most 1 suggestion to the Brief instead, in words with no button, and the Sunday review comes as with each other level. The news in the code line after an entry comes with `active` and `strong` only.
- The Owner changes it in words with `change_routine` op `coaching` `{level?, mute?, unmute?}`: "coach me harder" is `strong`, "less tips" is `light`, "stop coaching" is `off`. "Less of this" is `mute: "last"`: code mutes the kind of the newest sent suggestion. `mute` and `unmute` also take a list of signal kinds. The Owner Preference `muted_coaching_signals` holds the muted kinds. A muted kind is sent less often, not never, as the CONTEXT.md term Mute says: it comes in no daily suggestion, no Brief, and no code line, but it can be the one extra suggestion of the Sunday review.
- In a Turn with no Owner words, op `coaching` waits for the Owner.

### Signals

Code finds each signal from the `confirmed` entries of the last 84 days of each active Routine (a paused Routine, and a held one up to its date, gets none). Each signal has a kind, a stable key, its numbers, and, for a change of the setup, a frozen `change_routine` call. The thresholds are constants in the code of each kind.

| Kind | Finds | Minimum sample and threshold |
| --- | --- | --- |
| `target_lower` | a target under half in each of the last 2 full weeks; suggests the mean of the 2 weeks, at least one step lower | 2 full weeks after `effectiveFrom` |
| `target_raise` | a target hit in each of the last 3 full weeks; suggests at most +10% | 3 full weeks after `effectiveFrom`; no raise when +10% rounds to no step (a days-a-week target) |
| `progression` | the same top weight of an exercise in the last 2 sessions with all reps of each set at it; suggests +2.5 kg (+5 lb), at most +10% | 2 sessions |
| `log_time` | logs in words far from the check-in time; suggests the usual log time (to 30 minutes) | 8 logs in words in 28 days, 75% of them 2 hours or more away |
| `missed_weekday` | a weekday missed in 6 or more of the last 8 full weeks, while the other days are done at least half the time | 8 full weeks of records |
| `trend` | a rise or a fall of 20% or more (the mean of the last 3 full weeks against the 3 before), or a plateau of a summed field (under 3%) | 6 full weeks of records and 8 entries in them |
| `pattern` | the done rate of a Routine on the days that another Routine is done against the other days | 10 days in each group, in the last 56 days, and a difference of 25 points; worded as "a pattern, not proof" |
| `new_metric` | fields that allow a derived Metric: volume and estimated 1RM of a workout set, pace of a distance and a duration | 5 entries with both fields; offered once |

The news kinds come only in the code line after an entry: `best` (a new best of a number field, or of the weight of an exercise, after 3 earlier values), `streak_milestone` (7, 14, 21, 30, 50, 100, 150, 200, 365 days in a row), and `count_milestone` (10, 25, 50, 100, 200, 300, 500, 1000 done days).

### The rank, the cool-down, and the allowance

- Code ranks the suggestions by kind in the order of the table above, then by key.
- It skips a muted kind (except for the Sunday review), a key in its cool-down, a `new_metric` key that was sent once, and a signal whose Routine level is `off`.
- **Cool-down.** A sent key waits 4 weeks (`cool_down_until` = the send + 28 days) before code offers it again, whatever the Owner answered. When the scan finds the key again after its cool-down, the key starts again as `new` (a `new_metric` key never does), so each send has its own 4 weeks. A key names the numbers that it is about (for example the current target), so a new target makes a new key.
- **Allowance.** Code picks at most the allowance of the level of each signal, less the suggestions sent since the start of the local day.
- **State.** `coaching_signals` keeps each found key: `new`, then `sent` when its Proactive Message is sent, then `applied` (the Outcome `acted`), `rejected` (`replied` or `muted`), or `ignored`, read from the Outcome of the message at the next scan.

### The coaching scan

- The setup of the first Routine sets one Schedule with the Action `Coach`, daily at 19:00 in the Owner's time zone, with `setBy: owner`. The Schedule tools refuse to change or cancel it ([Schedules and proactivity](schedules-and-proactivity.md)).
- When it fires, code settles the states of the sent signals, scans each active Routine, stores the signals, and picks. With nothing to send, the Schedule completes with no model call and no send.
- Else the message goes through the proactive gate: Quiet Hours hold it, and a spent send Budget or cost Budget folds it with no Open Loops. Then the Owner Cost Limit: at the limit, code skips the run with no model call. A fold or a skip sends nothing, and the picked signals stay `new`.
- Then one Proactive Turn writes the words. Its Write-back has the kind `Coaching`. Its input holds only the numbers that code computed, its only tool is `routines`, and its instructions forbid advice about calories, medicine, and pain. Code drafts the Choice Proposal (the model does not call `make_proposal`) and adds it to the message: one Choice for each suggestion that changes the setup, with its frozen `change_routine` call, and "Not now" with no action. Nothing changes before a tap; a tap runs the frozen call with its version check.

### The Sunday review

- On a Sunday, the scan sends the review instead of the daily suggestions, when at least one Routine has a level other than `off` (also `light`).
- Code builds the numbers of each coached Routine for the week from Monday to Sunday: the done days, the streak, the main measure this week and last week, and the target with hit or missed.
- The buttons ask about the Routine whose target is the most missed: Keep (no action), Lower the target (the done amount of this week, at least one step lower), and Pause. They come only when a target was missed. At most one other suggestion joins, the first that code picks, never a target change of the same Routine.
- The review is a Proactive Message like each other, through the gate and the Owner Cost Limit.

### The code line after an entry

- After a Check-in tap, code adds the news of the entry to its line, for example "Logged: Read, Wed 9 Dec. Streak 7, 3 of 3 this week. 7 days in a row." With a weekly target it adds "Target 4 days a week: 3 so far." A log in words gives the same lines as `news` in the result of each confirmed entry.

## Tools and context

- `routines` and `change_routine` are in the tool set of the Owner message Turn and the reply Turn after an answer. The coaching Proactive Turn gets only `routines`. A Side Session does not get them as tools. `change_routine` can be an action of `make_proposal` in each Turn kind that offers Choices.
- The tool definitions are the same bytes in each Turn. To stay under 1,000 tokens, the `values` line names the conditions only for `change` (a setup takes them too, with both on by default) and gives no grammar for `confirm`, whose call the draft log result writes out. The schema of a Tracker never enters them; the grammar of each op is one line of the `values` description, and a failed call gives the problems and the grammar again. `test/routine-tool-definitions.test.ts` keeps the two tools and their share of `make_proposal` under 1,000 tokens (3 characters a token). Coaching adds the op `coaching` and the change keys `target` and `coachingLevel`; the Coaching Level words, the shape of a target, and the health rules are in the system prompt.
- The Owner Context Block lists each Routine: id and version, name, check-in time, and `paused` or `held until <date>`, then each Tracker: id and version, field keys with units, `since` the day of its first `confirmed` entry, and the day that an entry counts for (`dayMeaning`). A Routine with the Trust Level `untrusted` has its name, its field keys, and its `dayMeaning` inside the Untrusted Content marker. With no Routine, the block has no Routine section, so its bytes do not change. A first entry or a change of `dayMeaning` changes the block, a planned miss.
- **`dayMeaning`.** Each Tracker version has an optional `dayMeaning` text of at most 80 characters, for example "the night that ends on the morning of this day" for sleep logged in the morning. With none, it is the code text "the local day of the entry". `change_routine` sets it in `set_up` or in `change` (null resets it) as a new Tracker version; a field change and an undo carry it over. It is a written label: in a run marked untrusted it must be in the Owner's words, else the Routine is `untrusted` by the rule above. A rename does not clear the mark of a Routine whose Tracker keeps a `dayMeaning`, unless the change also sets or resets it. The system prompt explains it, so the Routine tools stay under their token budget. A Script pairs the days of two Trackers with it ([code mode](code-mode.md)).
- **`run_script`.** A question that the query language cannot answer can go to a Script over frozen Tracker snapshots ([code mode](code-mode.md)). The `routines` op `cannot_compute` stays until the typed refusal of #744.
- **Onboarding.** The topic `goals_habits` tells the model to set up a Routine when the Owner names a habit to do each day.

## Storage and Forget

- Each Routine table has a storage manifest entry with the scope "one Durable Object for each Owner", the export `rows`, and the treatment `delete`, found by `routine_id` (and `tracker_id` for the Tracker tables, entries, and revisions) ([Storage and Forget](storage-and-forget.md)). `tracker_versions` holds Owner content (labels and choice options). `query_misses` has no Owner content and the treatment `redact`, found by `tracker_id`: a Forget, and the undo of a setup, set its Tracker id to NULL and keep the kind.
- `forget_preview` takes `routineIds`. A Forget of a Routine deletes the rows of the Routine in each Routine table, cancels and deletes its Check-in Schedule, cancels the open Pending Approvals that name the Routine (for example an unanswered Check-in), and empties the Turns that set it up. The Tombstone keeps the Routine ids and the counts.

## Known limits

- A Routine has one Tracker and one Check-in, with Done, Skip, Later, and Tomorrow. Fields are logged in words; the Check-in asks only for `done`. The quantity and mood presets and a pin or unpin of a Metric by the Owner are later tickets of 0094.
- The coaching scan runs at 19:00 local time, not at night, so the Sunday review comes on Sunday evening and a suggestion does not wait for the end of Quiet Hours. A coaching message of `active` or `strong` never merges into the Brief or a Check-in reply; only `light` puts its one suggestion in the Brief.
- A `target_raise` never comes for a days-a-week target, because one more day is over +10%. The +10% cap holds for suggestions; the Owner's own words can set any target.
- `progression` and `missed_weekday`, `trend`, `pattern`, and `new_metric` are words only: they have no button, because no `change_routine` op fits them yet (a pin of a Metric by the Owner and a rhythm change by suggestion come later).
- The state `applied` or `rejected` comes from the Outcome of the whole message, so a Sunday review that the Owner paused marks its extra suggestion `applied` too. A `light` suggestion in the Brief takes the Outcome of the whole Brief in the same way. Code marks a Brief suggestion `sent` when the Brief is sent, also when the model left its line out. The Brief runs the scan only when the Owner or a Routine has the level `light`.
- A query reads one Routine, and `routineDays` adds the done days of a second one. A percentile, a median, a correlation, a trend line, a forecast, and the time of day of a log are query misses.
- `done_rate` counts each day of the range, also the paused and held days, because the store keeps no history of the states.
- A group by field and a text filter compare text that the Owner gave ("bench" and "bench press" are two exercises).
- The Check-in Schedule is Daily for each rhythm, so on a day that the rhythm skips it fires and completes with no send.
- A version written before #632 has no state, so its days read as `active`: a pause before #632 shows as `missing`, not `paused`.
- A Check-in that the send Budget folds gives `missing` for that day. A pause on the day of an unanswered Check-in makes that day `paused`.
- In Telegram, merged Check-ins are one text and one message with buttons for each Check-in.
- A Check-in time before 04:00 asks about the new local day, but a log in words before 04:00 counts for the day before, so such a log does not stop that Check-in.
- The Manifest card is the Owner Summary of a Pending Approval of the kind `approval`, not a stored kind `routine_manifest`. It names no expiry line: the expiry is the one of each Approval.
- Code finds a value in the Owner's words by its form, not its meaning: "did 3 sets, not 5" holds both 3 and 5, and a log of 5 is `confirmed`. A paraphrased text value, a number in words ("five"), and a done verb that is not a done word ("meditated") make a `draft`. A delete of an entry whose values the words do not name ("delete today's gym") asks with a card.
- A version change does not reach a Check-in that is already sent: its buttons fail as stale. A snoozed Check-in takes the current version when it is sent.
- A `choice` value must be one of the options; a new option needs a change.
- The model reads only the local time of the Turn, not the logged day. Between 00:00 and 04:00, a "yesterday" that the model writes as a date can land one day early; with no period, code applies the rule.
- A Check-in that the send Budget folds is not sent and not listed in the Brief, so that day stays without an answer. Merged Check-ins count once, so Check-ins at the same time use one send of the Budget.
- The line after Skip names no streak, because a skipped day ends it.
- A Check-in is a text message and a separate message with the buttons in Telegram.
- A reset after the send started and before its confirmation leaves the Check-in Proposal as a draft, so its buttons do not answer.
- Real-model Evals are deferred ([#463](https://github.com/kacperborowieckb/billy/issues/463)). No real model run shows when the model sets up a Routine or how it reads the numbers.

## Why

- Code sends each Check-in, writes each entry, and computes each number, because a number that the model counts is not reliable and a send that the model makes costs a Turn ([0094](../decisions/0094-routines-trackers-and-coaching.md)).
- The Check-in uses the Choice Proposal, so it gets the buttons of each Channel, the expiry, the one-answer rule, and the Outcome with no new path.
- An answer of a tap is a tool that the model does not have, so only a tap writes a `confirmed` entry from a Check-in.
- A log is all or nothing and checks the values in code, because a half-written log or a guessed value is a wrong number later.
- Outside text writes only drafts, and a tap confirms them, so a forwarded message can never add to a streak with no Owner action ([0094](../decisions/0094-routines-trackers-and-coaching.md) section 4).
- The Owner's own message runs a Routine change with no card also after untrusted history, because a tap where the only reach is the Owner's own records and messages adds friction and no protection that the Receipt line and the undo do not give. Logs need each value in the Owner's words, so untrusted history cannot add a number that the Owner did not write ([0095](../decisions/0095-routine-changes-in-the-owners-own-words.md)).
- Card statuses come to the model marked as code text, because the model took "Approved, done" as its own words and apologized for it.
- A unit change converts when read, so old entries keep the unit that the Owner gave and stay exact.
- The query language is typed and closed, with limits, so code answers questions that no fixed list covers and each query stays short. A query miss holds only a kind, so the record of what Owners ask needs no Owner text ([0094](../decisions/0094-routines-trackers-and-coaching.md) section 6).
- Merged Check-ins, snooze, and conditions run in code with no model call, because a Check-in that costs a Turn would cost more than the habit is worth ([0094](../decisions/0094-routines-trackers-and-coaching.md) section 9).
- An ignored Check-in is `missing`, never failed, and the nudge comes once after 2 misses, so the Owner gets a gentle reminder and not a stream of them.
- The rhythm runs in code on a Daily Schedule, so each rhythm uses the Schedule rules that exist, and the Schedule time never changes with the rhythm.
- Code finds, ranks, and limits each coaching signal, and the model gets only its numbers, so a suggestion never holds a number that the model made, and a model Turn runs only for a message that code will send ([0094](../decisions/0094-routines-trackers-and-coaching.md) section 8).
- Code drafts the buttons of a suggestion with the frozen `change_routine` call, so the model cannot change what a tap does, and the version check makes an old button fail.
- The cool-down starts at the send, so a suggestion that the Owner rejected or ignored waits 4 weeks with no separate answer path.
