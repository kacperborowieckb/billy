# Routines

The current rules for Routines, Trackers, Check-ins, and the Metrics that code computes for them. Terms follow [CONTEXT.md](../../CONTEXT.md). The design and the later steps are in [decision 0094](../decisions/0094-routines-trackers-and-coaching.md). The code is in `apps/agent/src/routine`.

This doc holds the first slice of 0094 (issue [#629](https://github.com/kacperborowieckb/billy/issues/629)): a daily yes or no habit, from a chat message to a Check-in that code sends. Each later ticket of [#187](https://github.com/kacperborowieckb/billy/issues/187) updates this doc.

## Parts

- **Routine.** A row of `routines` with a name, a state (`active`), a current version, an origin (`owner_asked`), the Trust Level of the run that set it up, and the source Event. The table `routine_versions` holds the typed manifest of each version: the Tracker ids and the Check-in (its Schedule id and local time).
- **Tracker.** A row of `trackers` with the Routine id, a name, and a current version. `tracker_versions` holds the field list of each version. A setup makes one Tracker with one `done` field (the yes or no habit preset).
- **Entry.** A row of `tracker_entries`: the Routine id, the Tracker id and version, the period, the values (`{"done": true}` or `{"done": false}`), the origin (`check_in`), the record state, the Trust Level of the tap, and the source Event.
- **Check-in answer.** A row of `check_in_answers`, keyed by the Routine id, the Routine version, and the period. It points to its entry.

## Setup

- The model calls `change_routine` with `op: "set_up"` and `values: {"name", "checkInTime"}`. The name is at most 40 characters. The time is a local `HH:mm`. With no known time zone, the call fails and tells the model to ask for it.
- In one transaction, code writes the Routine (version 1), its manifest, the Tracker and its version, and a Daily `CheckIn` Schedule at the check-in time in the time zone of the Owner.
- **Exactly once.** A repeated call with the same name in the same Event returns the stored Routine and changes nothing.
- **No card in an `owner` Turn.** The call runs at once. Its output gives a `saved` Receipt item: "Routine set: <name>, check-in daily <time>" ([Receipts and undo](receipts-and-undo.md)).
- **An `untrusted` Turn.** The call has the write class `routine_change`. The gate asks the Owner with a Pending Approval of the call, and nothing changes before the tap. A run that cannot ask the Owner refuses the call ([Approvals and trust](approvals-and-trust.md)). The Manifest card of 0094 comes with a later ticket.
- **Undo.** The setup stores the inverse `DeleteRoutine` (the Routine id and its `changedAt`). An undo in words cancels the Check-in Schedule and deletes every row of the Routine. Code refuses the undo when the Routine has an entry, a later version, or another `changedAt`.

## Check-in

- The Schedule Action `CheckIn { routineId }` is stored as `check_in` with the Routine id in the `text` column. Its `setBy` is `owner`, so it does not count toward `maxActiveAgentSchedules` or `maxActiveScheduledTasks`.
- `change_schedule` and `cancel_schedule` refuse a Check-in Schedule with a message for the model. The Owner stops a Routine with the undo of its setup or a Forget.
- **The gate.** A Check-in goes through the proactive gate, also for a Routine that the Owner asked for. Quiet Hours hold it to their end. When the Proactive Messages sent today are at or over the send Budget, code folds it: the Schedule completes, the Journal gets `ProactiveMessageFolded` (or `ProactiveMessageSkipped` with no active Brief) with no Open Loops, and nothing is sent. The cost Budget and the Owner Cost Limit do not apply, because a Check-in makes no model call.
- **Merge.** A Check-in is never merged into a Proactive Turn, and a Proactive Turn never takes a Check-in. Several Check-ins that are due together are separate messages until the Check-in ticket of 0094 merges them.
- **The send.** Code makes no model call. It plans a Proactive Message row, drafts a Choice Proposal with the Choices Done and Skip, and sends the text "Check-in: <name>, <date>. Did you do it?" with the buttons. Each Choice holds one frozen call of `answer_check_in` with the Routine id, the Routine version, the name, the period, and the answer. Both actions are quick, so the message has only the two buttons. The Proposal expires after `proactiveResponseWindowMillis` (24 hours).
- A confirmed send records the Proactive Message as sent (it counts toward the Budget), writes the Operator metric `proactive_message`, completes the Schedule, and appends a Write-back of the kind `Check-in`.
- Code sends no Check-in when the Routine is gone, or when an answer for the Routine version and the period exists. It completes the Schedule.
- **The period.** The period of a Check-in is the local date of its occurrence: the local date of the fire, or the day before when the local time of the fire is earlier than the check-in time. So a Check-in that Quiet Hours held from 23:00 to 08:00 asks about the day before, and a late tap at 01:30 logs the day of its Check-in.

## A tap

- A tap answers the Proposal and runs its `answer_check_in` call, as each Choice runs ([Proposals and Choices](proposals.md)). The tap records the Outcome `acted` of the Check-in.
- `answer_check_in` is a tool of a tap only. The model never gets it, so model text cannot write an answer.
- In one transaction, code inserts the Check-in answer for the Routine version and the period, and only when that insert wrote a row, the entry. So a second tap for the same Routine version and period writes nothing.
- The record state is `confirmed` for a tap of an `owner` Proposal. A tap of an `untrusted` Proposal writes a `draft`. A tap never changes the Trust Level of its source.
- A tap of a Check-in of an older Routine version fails with "The Routine changed after this check-in was sent". A tap for a Routine that is gone fails with "The Routine is gone".
- **The code line.** After the tap, code sends one line and starts no model Turn: "Logged: <name>, <date>. Streak <n>, <done> of <days> this week." or "Skipped: <name>, <date>. <done> of <days> this week." When the answer did not write, the line is "I could not log this check-in: the Routine changed or is gone." The line goes to the Conversation as a `receipt` row.

## Metrics

- A Metric is a typed query that code runs (origin `code`). This slice has two: `Streak` (the count of `done` periods that end at a period) and `DoneCount` (the `done` periods in a range, both ends included).
- A query reads only `confirmed` entries.
- The week starts on Monday. "<done> of <days> this week" counts the done days from Monday to the period, and the days so far in that week.
- `routines` (Risk Class `read`) lists the active Routines, and describes one Routine with its fields, its streak (ending today, or yesterday when today has no done entry), and the done days of this week. The model takes each number from this tool and counts nothing by itself.

## Tools and context

- `routines` and `change_routine` are in the tool set of the Owner message Turn and the reply Turn after an answer. A Side Session does not get them as tools. `change_routine` can be an action of `make_proposal` in each Turn kind that offers Choices.
- The tool definitions are the same bytes in each Turn. The schema of a Tracker never enters them. The two tools and their share of `make_proposal` add about 1,900 characters (about 640 tokens at 3 characters a token).
- The Owner Context Block lists the active Routines: id, name, check-in time, and field keys. A Routine with the Trust Level `untrusted` has its name inside the Untrusted Content marker. With no active Routine, the block has no Routine section, so its bytes do not change.
- **Onboarding.** The topic `goals_habits` tells the model to set up a Routine when the Owner names a habit to do each day.

## Storage and Forget

- Each new table has a storage manifest entry with the scope "one Durable Object for each Owner", the export `rows`, and the treatment `delete`, found by `routine_id` (and `tracker_id` for the Tracker tables) ([Storage and Forget](storage-and-forget.md)).
- `forget_preview` takes `routineIds`. A Forget of a Routine deletes the rows of the Routine in each Routine table, cancels and deletes its Check-in Schedule, cancels the open Pending Approvals that name the Routine (for example an unanswered Check-in), and empties the Turns that set it up. The Tombstone keeps the Routine ids and the counts.

## Known limits

- Only the yes or no habit with a daily Check-in exists. Pause, hold, resume, change, correction, delete of an entry, logs in words, other field types, units, targets, and coaching are later tickets of 0094.
- The Manifest card does not exist yet. An `untrusted` setup asks with the Approval line of the call.
- A Check-in that the send Budget folds is not sent and not listed in the Brief, so that day stays without an answer. An Owner with more Routines than the Budget allows loses some Check-ins until merged Check-ins exist.
- The line after Skip names no streak, because a skipped day ends it.
- A Check-in is a text message and a separate message with the buttons in Telegram.
- A reset after the send started and before its confirmation leaves the Check-in Proposal as a draft, so its buttons do not answer.
- Real-model Evals are deferred ([#463](https://github.com/kacperborowieckb/billy/issues/463)). No real model run shows when the model sets up a Routine or how it reads the numbers.

## Why

- Code sends each Check-in, writes each entry, and computes each number, because a number that the model counts is not reliable and a send that the model makes costs a Turn ([0094](../decisions/0094-routines-trackers-and-coaching.md)).
- The Check-in uses the Choice Proposal, so it gets the buttons of each Channel, the expiry, the one-answer rule, and the Outcome with no new path.
- An answer of a tap is a tool that the model does not have, so only a tap writes a `confirmed` entry.
