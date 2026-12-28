# Own work

The current rules for the Pause of own work, the one control that stops all work that Billy starts, and for the reason that each wake gives. The design is [decision 0132](../decisions/0132-the-pause-of-own-work-and-the-reasons.md), spec [#1108](https://github.com/kacperborowieckb/billy/issues/1108). Terms follow [CONTEXT.md](../../CONTEXT.md). The code is in `apps/agent/src/own-work`, `personal-agent/own-work-control.ts`, and, for the reasons, `apps/agent/src/wake-reason`.

## The control

- **The state.** The Owner Preference `own_work` is `on` or `paused`. With no stored value it is `on`. The time of the last change is the start of the pause, or the time of the resume.
- **In words.** `settings` with op `own_work` and `ownWork` (`paused` or `on`). With no `ownWork` it reads the state. The change is `Undoable`: it has an undo item, and its undo puts the earlier state back. A resume needs a message that the Owner wrote. After outside text, that message must also have the word "resume". Else it waits for a tap. A pause needs neither.
- **With a button.** [Resume] is under each message of a pause, and [Pause] is under each message of a resume. A reply in which the model read or changed the state has the button for the other state too.
- **With a command.** `/pause` and `/resume`, as the whole text of an own message, in each Channel. A forward, a File, and a longer text are no command. A bot name after it (`/pause@name`) is permitted.
- **No model.** Code reads a command and a tap when the message arrives, in the transaction that stores it. So they work with a failing model and while a Turn runs. Code answers a command at once with one fixed text. The command never joins a Burst.
- **What Billy knows.** While the pause is on, the Turn Context Block of a reply says so, with its start and what it holds.

## What it holds

The declared facts of each run say who started it, the Owner or Billy (`run-tools/facts-of-run.ts`, [Tools of a run](background-jobs.md#tools-of-a-run)). The type checker needs an entry for each Schedule Action, each kind of Turn, and each Job origin. `isRunHeld` is the one check.

| Held | Not held |
| --- | --- |
| The Brief, follow-ups, coaching, Check-ins | Replies, the work of an Approval tap, and [the first look](mcp-connections.md#the-first-look) at a service that the Owner connects |
| Scheduled Tasks and Stored Scripts | Reminders |
| Watches: checks, fires, and their lines | Background Jobs that the Owner asked for in the chat |
| The Night Review, Quiet Looks, the planning of jobs, [Planned Jobs](goals.md#planned-jobs), and the jobs of goals, Scheduled Tasks, and watches with their [Parts](background-jobs.md#parts) | The expiry of a card and its one reminder |
| The Reminder check | Compaction |

- **A Reminder** comes as the plain text of the Owner. No [Reminder check](schedules-and-proactivity.md#reminder-check) runs, and no Reminder is skipped, because its line would need the Brief.

## During the pause

- **A due time is skipped.** The Schedule fires, and code completes it with no run: a repeating Schedule goes to its next time, and a one-time Schedule is done. A Planned Job is then `missed`, and the next planning step sees its task.
- **A running Turn** stops before its next model call. Code refuses each tool call that the model asks for after the pause. The finished tool calls stay in the Turn progress, and the Event waits in the Inbox.
- **A job of a goal, a Scheduled Task, or a watch** starts not at all in the pause. One in the queue gets its place and waits. In a running one, code refuses each tool call, saves no checkpoint of the cut Job Turn, and sends no message. After the resume, the cut Job Turn goes on from its finished tool calls. A job in a [Wait](background-jobs.md#the-wait) or a [Budget Wait](background-jobs.md#the-budget-wait) keeps it until the resume, also when its time comes. An answer that was complete before the pause is saved, and its message waits. A [Form Card](browser.md#the-form-card-and-the-send) that was not sent yet waits too. A card that the Owner already has still works: the tap sends the form, and the message about the send comes at once (`answers_tap`), because the work of an Approval tap is not held. The other work of the job waits.
- **The Night Review and a Quiet Look** end after the model call that runs, with the result `stopped`. They change nothing and leave their input for the next run. Help of a look that was ready waits for the Brief.
- **A Stored Script** that runs ends before its changes, with no message. It is not run again.
- **The Outbox.** Code withdraws each waiting call of a held run, edits its line when a message shows one, and writes one row in the Conversation. A call of a reply or of a chat job stays.
- **Watches** make no check, and the alarm does not wake for them.

## After the resume

- **No missed run is repeated.** A run whose due time is before the resume, and that did not start, is skipped. This holds also when no alarm ran in the pause.
- **A started run goes on** from its finished steps and sends its one message.
- **A job of a goal, a Scheduled Task, or a watch goes on** at the Job Turn where they stopped, and a message that waited is sent.
- **A watch takes a new first look.** Code checks each active watch at once, stores the matches, and fires for nothing. A failed first look is tried again. The next check fires only for what is new then. A fire that waited for the end of the Quiet Hours is dropped.
- A watch that the Owner paused by itself stays paused. After its own resume it also takes a first look, when the Pause of own work ended after its last check.

## One reason for each wake

Each wake that could start work writes one row in `wake_reasons` for each subject: the Event id of the wake, the subject, the reason, and the time. A row holds no text of the Owner.

- **The wakes and their subjects.**

| Wake | Subject |
| --- | --- |
| A Quiet Look | Each active Goal Plan |
| A Schedule whose run Billy starts: Brief, follow-up, coaching, Check-in, Scheduled Task, Stored Script, Night Review | The Schedule |
| The time of a Planned Job, and the step that plans one | The Goal Plan |
| A Trigger fire | The Trigger |
| The start of a job (`startJob`) | The subject of the job; for a job of the chat, the Event of the Owner message |

- **The list is closed.** `wakeReasons` in `wake-reason-values.ts` is the list, and each reason has one sentence for the Owner in `wake-reason-text.ts`. The handler of a fired Schedule or Trigger returns a `WakeReason`, and a Quiet Look maps its closed results to reasons (`look-reasons.ts`), so the type checker asks for a reason for each new end of a run.
- **From the start of the run.** `recordWake` writes `unfinished` before the run and replaces it at the end. A run that throws ends as `failed`. A run that dies keeps `unfinished` until the next run of the same Event.
- **A planned job.** The step that makes one writes `planned`. When the same look also brought help, `help_ready` stays.
- **A started job wins.** After `job_started`, the end of the wake changes nothing. A refusal of a job stays when the short run then ends as usual.
- **A job that could not start.** When a look brings no help and a goal that could have a job got none, the reason is `already_running` while an earlier job of the goal still runs or waits, and `not_trusted` for outside text in the plan, and not `nothing_new` or `nothing_useful`. A refusal of `startJob` gives its own reason, for example `budget`.
- **Early ends** have a reason too: `paused`, `budget`, `cost_limit`, `message_limit`, `daily_limit`, `quiet_hours`, `not_trusted`, `no_consent`, `too_late`, `failed`, and others.
- **No row.** A Reminder, a check of a Trigger that does not fire, and a Quiet Look with no active goal write none.
- **The Operator** reads the reasons of one Owner and one local day with `GET /operator/wake-reasons` or `pnpm control wake-reasons`. With no time zone, the day is the UTC day.
- **The Owner** asks in the chat. `goal_plan` with op `list` gives `lastLooks`: the last three looks at each goal, with the time and the sentence of the reason. The model tells these facts.
- **How long.** 30 days, as a Trace. The retention step of the Traces deletes them. A Forget of the goal, the Schedule, or the watch deletes its rows, and the deletion of the Owner deletes all.

## Known limits

- A Quiet Look that itself pauses a goal after ignored messages writes no reason for that goal. The Brief says that the goal is paused.
- The time of a reason is the first start of its wake. A run that waited for the end of a pause shows its reason under the earlier day.
- The refusal `already_running` of a fire whose earlier job still runs stays the reason, also when the short run then did the work.
- In the chat, the Owner gets the reasons of goals only. The reasons of Schedules and watches are for the Operator.
- A one-time Scheduled Task or follow-up that was due in the pause never runs. The text of the pause says so.
- A first look also takes what happened between the last check and the start of the pause.
- A model call that the pause cut in a job is made again after the resume, so it costs twice.
- When a restart comes between the resume and its follow-up, a job goes on up to an hour later, and a watch over records takes its first look at its next write.

## Why

- Silence that is correct and silence that is a fault look the same from outside. The reason makes the difference visible with no text of the Owner.
- One check and one declaration for each kind of run, so that a later kind of run cannot miss the pause.
- Code compares times and keeps no list of missed runs, so an undo and a restart give the same result as a resume.
