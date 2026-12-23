# 0132: One control pauses all work that Billy starts, and each wake gives one reason

Status: accepted

Date: 2026-12-23

Issue [#1109](https://github.com/kacperborowieckb/billy/issues/1109) for the pause and [#1112](https://github.com/kacperborowieckb/billy/issues/1112) for the reasons, spec [#1108](https://github.com/kacperborowieckb/billy/issues/1108), sections 8 and 9. The repository owner approved the scope of the spec on 2026-12-23. Terms follow [CONTEXT.md](../../CONTEXT.md).

The mark **(chosen in this record)** shows a rule that the spec does not say.

The current rules and what is built are in [Own work](../areas/own-work.md).

## Decision

### 1. One pause for all own work

- The **Pause of own work** is an Owner Preference. It holds each run that no Owner message started. It does not hold replies, Reminders, jobs of the chat, and Approval taps.
- **One check** decides if a run may start or go on. Each kind of run declares who started it, the Owner or Billy. The type checker refuses a new Schedule Action, a new kind of Turn, or a new Job origin with no such declaration.
- **Three ways** to pause and to resume: the words of the Owner, a button, and the fixed commands `/pause` and `/resume`. Code reads a command and a tap when the message arrives, with no model call and also while a Turn runs.
- A running run stops at its next checkpoint. The checkpoints are those that a restart uses: the recorded tool calls of a Turn, and the last committed Job Turn of a job.

### 2. A missed run is not made up for

- A due time in the pause is skipped, and the Schedule goes to its next time. A one-time Schedule is done.
- A run that already started goes on after the resume.
- After the resume, a Trigger takes a new first look: it stores what matches and fires for nothing.
- Code compares the due time of a run with the time of the last resume. So no list of missed runs is stored (chosen in this record).

### 3. One reason for each wake

- Each wake that could start work writes one reason from a closed list for each subject, for example `job_started`, `nothing_new`, `budget`, or `paused`. It holds no text of the Owner.
- The Operator reads the reasons by Owner and day. The Owner can ask why Billy worked on a goal or not.
- A **subject** is a Goal Plan, a Schedule, a Trigger, or, for a job of the chat, the Event of the Owner message. A Quiet Look has one reason for each active goal (chosen in this record).
- The row is written at the start of the wake as `unfinished`, and the end of the run replaces it. So a run that dies still has a row (chosen in this record).
- A wake is a run that Billy starts, and each start of a job. A check of a Trigger that fires for nothing, and a Reminder, write no reason: the first would fill the list each few minutes, and the second is the plain text of the Owner (chosen in this record).
- The reasons are kept as long as the Traces, 30 days, and the same step deletes them (chosen in this record).

## Why

- An agent that wakes itself cannot be stopped one run at a time. Before this record, the Owner had to cancel each Schedule, watch, and plan.
- The control must work when the model does not. A model that fails, or that is the problem, cannot be the one that reads "stop".
- A pause of two weeks with ten late Briefs after it would be worse than no pause.
- Silence that is correct and silence that is a fault look the same from outside. A reason makes the difference visible with no content of the Owner.

## Rejected options

- **A pause of each part alone.** The Owner does not see the borders between the parts, and a new part would start with no pause.
- **A long Quiet Hours or a send Budget of 0.** They hold messages. The model calls and the outside calls go on.
- **A resume that makes up for the missed runs.** It costs money at once, and most of the results are old.
- **A new Inbox kind for a command.** It needs a rebuild of the largest table for one text. The command is a done Owner message, and code answers it at once (chosen in this record).
- **A reason only on silence.** Then no row could mean "it worked" or "code forgot it".
- **A full Trace in place of a reason.** A Trace holds content, and a silent wake has none.

## When to look at this again

- Owners ask to pause one kind of own work and keep the others.
- An Owner misses a one-time Scheduled Task because of a pause and expected it after the resume.

## Known limits

- An older version cannot read the preference `own_work`. After a rollback, own work runs again, and the stored row does no harm.
- A step that already runs when the pause comes ends first. For a Turn this is one model answer, whose tool calls code then refuses. A call that already went to a service cannot come back.
