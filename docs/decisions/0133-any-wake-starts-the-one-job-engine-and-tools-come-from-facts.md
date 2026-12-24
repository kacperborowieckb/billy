# 0133: Any wake starts the one job engine, and tools come from facts

Status: accepted

Date: 2026-12-23

Issues [#1110](https://github.com/kacperborowieckb/billy/issues/1110) for the tools and [#1111](https://github.com/kacperborowieckb/billy/issues/1111) for the start, spec [#1108](https://github.com/kacperborowieckb/billy/issues/1108), sections 1 and 2. The repository owner approved the scope of the spec on 2026-12-23. Terms follow [CONTEXT.md](../../CONTEXT.md).

The mark **(chosen in this record)** shows a rule that the spec does not say.

Section 1 is built. Section 2 is built for `owner_message`, `schedule`, and `trigger` (#1111). [0136](0136-a-goal-uses-the-normal-job.md) builds it for `goal_plan`, and the engine Goal Job is gone. [Background Jobs](../areas/background-jobs.md) says what is built.

[0108](0108-background-job.md) section 4 leaves the consent of a Schedule and of a Trigger open. This record closes it.

## Decision

### 1. Tools come from facts, not from the kind of run

- **Each tool declares facts about itself**: what it reads, what it changes, if it needs the Owner, if it can take minutes, and if it starts work.
- **Each run declares its facts**: who started it, how the Owner takes part, what it may read and change, if it has minutes, and if it may start work. The starter of [0132](0132-the-pause-of-own-work-and-the-reasons.md) is one of these facts, so there is one declaration and not two.
- **One function gives the tool set from both.** No kind of run keeps its own list of tools. A run that lacks a tool lacks it for a reason that the facts give.
- **A tool can have a second, narrower declaration under the same name** (chosen in this record). The first one that the facts of the run permit is used. So a job gets `change_routine` with only `log`, and `triggers` with only `set_up`, and the chat keeps the full tools.
- **The steps of a job engine are a fact too** (chosen in this record). A tool that ends or continues a step, such as `finish_job`, names its engine: Background Job or Goal Job. The two engines have different ends, so this fact stays until the Goal Job engine goes away.
- **A run of a Stored Script** gets its tools from its facts too: it reads and changes connected services. No model chooses there, and its manifest still bounds each call (chosen in this record).
- **A job can also** save a Note, log a Tracker entry, close an Open Loop, and offer a watch. The class of each call, the Undoable rule, the change limit, the Receipt, the cards, and the Grants do not change.
  - A Note of a job has the message that started the job as its source, with the Trust Level of the least trusted of the two (chosen in this record).
  - A Tracker entry of a job is always a `draft`, also after a tap on its card (chosen in this record).
  - An offered watch starts only with a tap. Its stored goal is the Owner words of the job (chosen in this record).
- **Scheduled Task Turns, Trigger Turns, follow-ups, the Brief, and Quiet Looks can run Scripts.** An Intent of a Script gets the same decision as a call of the model in that run, so a Script gives no new authority.
- **The browser stays inside a job**, because it takes minutes.
- **Never in a job**: Forget, a connect or a disconnect of a service, and a change of a Standing Instruction.

### 2. Any wake can start a job

- **One start function** serves each Job start: `owner_message`, `schedule`, `trigger`, and `goal_plan`. It is the one place that checks the consent, the Pause of own work, the limits, and the Budget.
- **The goal text is always words that the Owner wrote or approved**: the Burst, the stored prompt of a Scheduled Task with the Prompt Origin `owner_asked`, the stored goal of a Trigger version, or the goal of a Goal Plan. A Schedule with the Prompt Origin `model_text` starts no job.
- **All other text is data.** The values of a match and the text of a page go into the start context with their Trust Level and their source.
- **The short run stays the default.** A Scheduled Task Turn and a Trigger Turn start a job only when the work needs more than one short run, and then they send no message of their own.
- **No second job for a running subject.** A fire of a subject whose job still runs or waits starts no other one. The short run answers that fire (chosen in this record).
- **The short run decides before it reads** (chosen in this record). Code refuses the start after the run read text that other people may have written in a tool result, made a change, or got a failed or a waiting call. So text of a page or a mail cannot cause a job, and no work runs two times. The values of a match come with the wake. At most, they can let the fire start its one job, with the goal that the Owner approved.
- **Jobs that no chat message started have 3 places of their own and a queue** (`maxRunningOwnBackgroundJobs`). They never take a place of the chat, and a full queue refuses no start.
- **The jobs of a Scheduled Task count toward the Scheduled Task Budget.** At the Budget no job starts, and a running job asks "Keep going?". After that tap, only the job limits hold the job (chosen in this record).

## What this changes in earlier records

- [0108](0108-background-job.md) section 3: the tool set of a Job Turn comes from the facts and has four more change tools. Section 4: a Schedule and a Trigger can start a job, with the consent rule of section 2.
- [0109](0109-trigger.md) section 5: a Trigger Turn can run Scripts and can start a job. Section 10: the consent for a job of a fire is the stored goal that the Owner approved, and the card of the Trigger does not name the job.
- [0121](0121-goal-job.md): a goal uses the normal job. Its own engine, tool set, limit of one a day, and cap go away in a later ticket of the spec. Until then, its rules hold.

## Why

- A capability belongs to Billy and not to a kind of run, because the Owner does not see the borders between runs. With a list for each run, each new capability needed a change of each list, and a missing one looked like a decision.
- The facts say why a tool is missing. A list does not.
- Permission comes from words that the Owner wrote or approved. So the stored prompt or goal is the consent of a start, and text of a page, a mail, or a model is not.
- A job has no Owner in the chat. A draft entry and a card keep the last word with the Owner.

## Rejected options

- **A special job for each Job start.** Each one needs its own tools, limits, and end, and new capabilities do not reach it.
- **Each tool added by hand to each run.** It is the state before this record.
- **A full job for each short task.** It costs more, and most tasks need one short run.
- **The full `change_routine` and `triggers` in a job, with a refusal for the other operations** (chosen in this record). The model would read operations that always fail.

## When to look at this again

- A tool needs a fact that no run declares, and the fact is true for only one kind of run. That is a list with another name.
- Owners confirm nearly all draft entries of jobs.

## Known limits

- The facts say what a run may use. They do not say how well the model uses it. The prompts and the tool texts are not tuned.
- A draft entry of a job is confirmed in the chat. A job has no button for it.
