# 0137: Planned Jobs: Billy plans the next job of an active goal

Status: accepted

Partly superseded: [0146](0146-messages-show-no-receipt-lines-and-no-control-buttons.md): the Brief tells the plan in one sentence with no Stop button. The permission still starts only after that Brief.

Date: 2026-12-24

Issue [#1118](https://github.com/kacperborowieckb/billy/issues/1118), spec [#1108](https://github.com/kacperborowieckb/billy/issues/1108), section 6. The repository owner approved the scope of the spec on 2026-12-23. Terms follow [CONTEXT.md](../../CONTEXT.md).

The mark **(chosen in this record)** shows a rule that the spec does not say.

The current rules are in [Goals](../areas/goals.md#planned-jobs).

[0177](0177-one-tool-for-each-object-with-operations.md) changes the chat tool: `goals` with op `list`, `plan_job`, `change_job`, and `stop_job` takes the place of `planned_jobs`.

## Decision

### 1. An active Goal Plan is the permission

- Billy can plan the next job of an active goal with no tap: a task, a due time, a reason, the kind of the job, and the Findings that the job needs.
- The task text gives no consent, covers no Grant, and does not count as words of the Owner in a Part Brief. Each change in a service still waits for its tap.
- A plan that the Night Review started gives this permission only after a Brief has shown its line with the Stop button. A plan with `untrusted` notes gives none (chosen in this record).
- The question before a search about health, money, or a relationship, and a kind of help that the Owner or a lesson stopped, hold for planning and again at the start of the job.

### 2. Three planning steps

- A Quiet Look that started no job, the end of a job of a goal, and the chat can plan.
- The first two make one small model call with the Model Task `quiet_look`, so it counts toward the Self-started Budget. Code picks one goal: the one whose last job is the oldest. It asks about a goal again only after news, or when the days of an unchanged goal passed (chosen in this record).
- A goal in the back-off, with a running job, or with an open Planned Job gets no call.
- A planning step that fails changes nothing. The next Quiet Look plans.

### 3. The planning input holds no untrusted text

- It holds the goal, the notes of the plan, and the lines of the Work Log that hold only text of code or of trusted runs.
- A Finding gives its id, its time, if it is new, its hosts, its dates, and its numbers. Its text and its Finding key are in the input only when the Finding has the Trust Level `owner`, and the key only when the Owner did not correct the text.
- The answer names a Finding by its id. Code checks the id against the input and attaches the entry to the job as data, with its trust facts and its Untrusted Content marker.
- Code drops the whole answer when it names an unknown Finding, a past time, or a kind that the goal cannot get.

### 4. The Planned Job is a row, and its time is a Schedule

- The table `planned_jobs` holds the task, the reason, and the state. The Schedule Action `PlannedJob` holds only the id. So the alarm, the pause, and the Inbox are the same as for each other due time (chosen in this record).
- A goal has at most one open Planned Job. A new one replaces it. A pause, an end, or a change of what "done" means closes it.
- At its time, the job starts with `startJob` and the Job start `goal_plan`, so its Work Log, Budget, places, and answer are those of each Goal Job.
- The Budget and the Owner Cost Limit move the job to their next reset. With no free place it tries again after `jobRetryMinutes`. When a job of the same goal runs, the time counts as missed (chosen in this record).
- In a Pause of own work the time is missed and the job is not repeated. The next planning step sees the missed task.

### 5. The Owner is in control

- The chat tool `planned_jobs` lists, plans, changes, and stops Planned Jobs. Each change has a Receipt line and an undo.
- After outside text, a task that is not in the words of the Owner waits for a tap (chosen in this record).
- The Owner gets no message about a Planned Job. Its answer waits for the Brief, with today's rule for urgent help.
- After a stop, the planning step sees the stopped task and does not plan it again at once (chosen in this record).

## What this changes in earlier records

- [0118](0118-goal-plans-and-one-self-started-budget.md) section 1, "a plan gives no permission": an active plan now permits the planning of its next job. It still permits no change in a service.
- [0121](0121-goal-job.md) section 2: the choice call no longer is the only start of a Goal Job, and the model can store a task for a later job.
- [0077](archive/0077-follow-up-focus.md): a follow-up still stores no free prompt. Only a Planned Job stores a task that the model wrote, and only from the input of section 3 or from the chat.
- [0119](0119-quiet-looks-and-the-back-off-of-a-goal.md): a Quiet Look that started no job can plan one.

## Why

- **Work over days needs a next step with a time.** Three looks a day know what is new. They do not know that a page changes on Friday.
- **Outside text must not write its own order.** A task is text that Billy obeys later. So the step that writes it never reads what a page, a mail, or a stranger wrote.
- **A Planned Job can do no more than a Goal Job.** The new part is only when it starts and what it looks for, so the taps, the Budget, and the pause need no second set of rules.

## Rejected options

- **A tap for each planned job.** The Owner would steer each step by hand, and an active goal already is their request for help.
- **A free prompt in a Schedule.** Code could not see the goal, the Findings, or their trust, and an end of the goal would not remove it.
- **Untrusted text in the planning input, with a marker.** The marker is an instruction to a model, and here the answer becomes an order for a later run.

## When to look at this again

- Owners stop many Planned Jobs, or the jobs often end with nothing useful.
- The planning calls use a large part of the Self-started Budget.

## Known limits

- A host, a date, or a number of a Finding can come from outside text. A host can hold words. Code permits only the characters of a host name.
- An undo of a pause or an end of a goal does not bring back its Planned Job. The next Quiet Look plans again.
- When the Durable Object stops between the end of a job and its planning call, that call is lost. The next Quiet Look plans.
- The words of a task that the planning call did not mark as private are not hidden from a web query of the job. A Part Brief shows a detail that only the task holds on a card.
- A goal that the Night Review started before this record is known as such only while its Journal Entry and its Schedule row exist. Its Brief most often came before.
- When the Durable Object stops in a Pause of own work at the exact due time, a Planned Job can stay open with no Schedule. The Owner then stops or changes it, or a change of the goal closes it.
- A Forget during the few seconds of a planning call after a job does not stop that call, so its plan can still hold the forgotten detail. The same is true when the Owner first deletes the entry of the Work Log and later forgets the Note that it came from.
- No real model planned a job in the proof. Only the scripted model proves the rules.
