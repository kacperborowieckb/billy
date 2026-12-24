# 0136: A goal uses the normal job, and a job at its Budget waits for the next day

Status: accepted

Date: 2026-12-23

Issue [#1117](https://github.com/kacperborowieckb/billy/issues/1117), spec [#1108](https://github.com/kacperborowieckb/billy/issues/1108), sections 1, 3, and 7. The repository owner approved the scope of the spec on 2026-12-23. Terms follow [CONTEXT.md](../../CONTEXT.md).

The mark **(chosen in this record)** shows a rule that the spec does not say.

The current rules are in [Goals](../areas/goals.md#the-goal-job) and [Background Jobs](../areas/background-jobs.md#the-budget-wait).

## Decision

### 1. One engine

- A job of a goal starts with `startJob` of [0133](0133-any-wake-starts-the-one-job-engine-and-tools-come-from-facts.md), with the Job start `goal_plan` and the Goal Plan as its subject. It has the tools, the job limits, the Waits, the Parts, the Trace, and the Stop of each other job.
- The own engine of [0121](0121-goal-job.md) is gone: its set of three tools, its single-answer end, its limit of one job a day, its $0.15, and its Model Task `goal_job`. The engine of a run is Background Job or Part.
- The Goal Help and its delivery, the Suggested watch, the lessons, the back-off, the Mute, and the question before a search about health, money, or a relationship stay, and hold for each job of a goal.
- **`finish_job` has an answer for the goal** in a Goal Job, because code needs the source, the event, and the suggestion as fields.
- **A draft has no web tools** (chosen in this record). Else a stopped `research` comes back as a draft that searches.
- **The Owner can steer a Goal Job** as each other job (chosen in this record).

### 2. The Work Log of a goal

- Each Goal Plan has a [Work Log](0135-the-work-log-and-the-wait.md). A run is one Goal Job. The done and open steps of the goal come from it, and the research note moved into it.
- The migration writes the old note as end entries of the Work Log, two for a goal that had failed two times. It keeps no text of the model, because the note had none.

### 3. The Budget Wait

- Before each Job Turn and before each Part, code checks the daily Budget: the Scheduled Task Budget for `schedule`, and the Self-started Budget for `goal_plan`.
- At the Budget, the job waits for the next local day and then goes on from its checkpoint. It holds no place, and nobody gets a question.
- **The daily Budget is the one limit of cost for such a job** (chosen in this record). `jobCostCapUsd` of $0.50 is as large as the Self-started Budget, so a goal job that used the Budget by itself would ask "Keep going?" on the next day. The limits of 30 Job Turns and 1 hour of job time stay, and at them the job asks as today. A job of the chat or of a watch keeps `jobCostCapUsd`.
- A question "Keep going?" that a job sent at its Budget before this record still works. After the tap, the job waits for the Budget as each other job (chosen in this record).

### 4. More than one goal

- A Quiet Look names each goal that has work. Code starts one job from each look, for the goal whose last job is the oldest (chosen in this record: one job from each look). The Budget and the 3 places of own work are the limits.

### 5. Private words

- A job that knows more than the plan can also say more. The rule of [0121](0121-goal-job.md) section 3 for a query holds for each `search_web` of a Goal Job, and also for the goal of a Browser Task. A Part Brief with a private word waits for the tap of the Owner (chosen in this record).
- The rules of [0125](0125-own-accounts-together-and-the-web-after-private-text.md) and [0134](0134-parts-and-the-part-brief.md) hold too: after private text, the job searches through a Part.

## What this changes in earlier records

- [0121](0121-goal-job.md): superseded, except the consent (an active goal in the words of the Owner, a plan with the Trust Level `owner`), the private words of a query, and the result as a Goal Help.
- [0133](0133-any-wake-starts-the-one-job-engine-and-tools-come-from-facts.md): `goal_plan` uses the one start.
- [0118](0118-goal-plans-and-one-self-started-budget.md) section 3: the Budget counts the cost of the jobs of goals by their Job start, not by a Model Task.

## Why

- **Two engines mean each ability is built two times.** The Goal Job had no Notes, no Connection, no Script, and no browser only because its engine had none.
- **The money of a day is the limit that the owner approved.** A smaller limit for one job made good work end early and protected nothing more.
- **A Wait and not a question.** The Owner did not ask for this work, so a question about its cost is one more thing to do.

## Rejected options

- **A reserve of money before a goal job starts.** A job at the Budget now waits and loses nothing.
- **One job for each goal in one look.** The jobs then fill the 3 places of own work, and a goal with much news still comes first. The next look starts the next one.

## When to look at this again

- Jobs of goals wait at the Budget on most days.
- One goal uses the Budget of most days, also with the oldest goal first.

## Known limits

- A job can pass the Budget by the cost of one Job Turn or one Part.
- A job whose Part waits at the Budget keeps its place until the next local day, because the job itself waits for the Part.
- The private words of a goal are the words that the choice call marked in the plan and in the earlier help. Code does not see a private word from a Note, the Profile, the Work Log, or a steering message in a query. This is the rule of each other job ([0125](0125-own-accounts-together-and-the-web-after-private-text.md)).
- The Goal Help has no pictures, so the screenshots of a Goal Job do not reach the Owner.
- A rollback to a version before this record does not work. The migration drops columns that the older version writes, so there no Background Job and no Goal Plan can start. A fault gets a fix that goes forward, as [0084](0084-model-call-cost-and-cost-budgets.md) says.
- A Forget of a goal takes its job rows, so the cost of these jobs leaves the Self-started Budget of that day. The jobs of Scheduled Tasks work the same way.
- A page read with no browser time in the answer of the service writes no Usage row. A job that read only such a page can finish with no source, and code still refuses a URL that it did not find.
- The arguments of a call to a Connection have no check for private words. The Trust Level rules and the taps of each job hold there.
- What code cannot see in a query stays as [0121](0121-goal-job.md) says: a name that the choice call did not mark, and a marked name in another grammatical form.
- No real model has run a job of a goal on this engine. Only the scripted model proves the rules.
