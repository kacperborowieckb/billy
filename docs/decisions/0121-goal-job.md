# 0121: Billy starts one small research job a day for a goal, and its answer comes in the Brief

Status: superseded by [0136](0136-a-goal-uses-the-normal-job.md), except section 2 on the consent of the start, section 3 on the private words of a query, and section 5 on the Goal Help

Partly superseded: [0122](0122-suggested-watch.md): section 5: the end of the job can also suggest one watch, which starts only after a tap. [0123](0123-lessons-from-self-started-help.md): section 2: a job that writes a draft has only `finish_goal_job`, and a kind that the Owner does not use stops for a goal. Section 5: after one useful result, an urgent one can be a message of its own, and a research answer always names a source. [0133](0133-any-wake-starts-the-one-job-engine-and-tools-come-from-facts.md): a goal uses the normal job. [0136](0136-a-goal-uses-the-normal-job.md) removes the own engine. [0137](0137-planned-jobs.md): section 2: a job can also start at the time of a Planned Job, whose task the model wrote.

Date: 2026-12-16

Issue [#1018](https://github.com/kacperborowieckb/billy/issues/1018), spec [#1004](https://github.com/kacperborowieckb/billy/issues/1004). The repository owner approved the spec, the cap of $0.50 a day for all work that Billy starts, the limit of $0.15 for one job, and the one question before a Web Search about a health, money, or relationship goal on 2026-12-16. Terms follow [CONTEXT.md](../../CONTEXT.md).

The mark **(chosen in this record)** shows a rule that the spec does not say.

The current rules are in [Goals](../areas/goals.md#the-goal-job).

## Decision

### 1. A Background Job with the origin `goal_plan`

A Goal Job is a Background Job that Billy starts for an active Goal Plan, with no request of the Owner. It uses the engine of [0108](0108-background-job.md): the job row, the Workflow, the Job Turns, and the Stop. It has its own tools, instructions, limit, and end.

- **A Quiet Look starts it.** Before its usual work, a look asks in one small model call: can facts from the web or a draft move the next step of a goal now? When yes, the look starts the job and does no other work. A look that starts no job goes on as before.
- **At most one in each local day.** The look that starts a job has the result `job_started`, and code starts no job when a look of the day has it. So a job that failed or was stopped counts too.
- **The start survives a restart.** The job row and the result of the look are one transaction. After it, code starts the Workflow with the job id as its instance id, so a second start is the same job.
- **An active goal only.** A pause, an end, or a Forget of the plan stops the running job in the same transaction, and the job brings nothing. A change of the goal text or of "done when" stops it too (chosen in this record), because the answer would be for the old goal.

### 2. The consent rule

[0108](0108-background-job.md) section 4 lets only the Owner's own words start a job. This record adds one more origin, with this rule:

- The start needs no words and no tap, because the job only reads public pages and writes text in Billy.
- **The job has three tools**: `search_web`, `read_page`, and `finish_goal_job`. Code refuses each other call, with no Approval card. The job cannot read the Notes, the Profile, the Files, or a Connection.
- **Outside text starts nothing.** The choice of the goal sees only records with the Trust Level `owner`. A plan with notes from outside text gets no job (chosen in this record). The job itself changes no plan text.
  - Note (2026-12-18, [#1025](https://github.com/kacperborowieckb/billy/issues/1025)): this rule did not change. The notes Trust Level now follows the value source of the goal and the notes. A goal and notes in the Owner words are `owner` also in an `untrusted` Turn ([Goals](../areas/goals.md#the-plan)).
- A tap on its result that changes something outside shows the exact change on an Approval card first.

### 3. What leaves Billy

- A query goes to the search provider, and a read of a page goes to the page. The job knows the goal, its notes, and the earlier help of the goal. It does not get the Profile (chosen in this record), so it cannot leak it.
- Code refuses a query that has an email address, a phone number, a private word of the goal or of its earlier help, or a number with five or more digits that is in the input of the job. The call that picks the goal names the private words. Code keeps only words that are in the plan or in the earlier help that the job gets.
- The question of [0119](0119-quiet-looks-and-the-back-off-of-a-goal.md) section 5 holds for the job too. The topic call runs before the first job of a goal. For health, money, and relationship, the Brief asks once, and no search runs before the Yes. An answer from a look counts for the job, and the other way round.

### 4. The money

- **$0.15 for one job** (`goalJobCostCapUsd`). It is not a new Budget. Its model calls, searches, and page reads count toward the Self-started Budget of $0.50 a day too.
- **It starts only with the full amount.** When less than $0.15 of the day is left, no job starts. After the start, the Budget of the day does not stop the job, so a finished result is not lost.
- **Code counts before it spends.** Each Job Turn has one model call. Before it, code takes the size of the request at the most expensive input price, and sets the output limit to the money that is left. Before a search or a page, code cuts the text to the size that leaves the money for the next call and for the answer. A search also leaves the room for one full page (chosen in this record).
- **No "Keep going?".** When there is no money for one more read, the job must finish with what it has.

### 5. The result

- One answer with the URLs of its sources, or one draft. Code takes a source only when a search or a page of this job gave it.
- It is a Goal Help of the kind `result` and comes in the next Brief, never in its own message. The buttons are Show me and Not now. When the answer is one event with a known time, and Google Calendar is connected, the first button is Add to calendar in place of Show me (chosen in this record).
- **Nothing useful** sends nothing and leaves a note in the plan. **A failure** sends nothing too. Billy tries once more on another day, and then leaves a note. The choice of the next job reads the note, so the same question does not come back each day.

### 6. The Owner comes first

- The job runs in its Workflow and not in a Turn, so a reply does not wait for it.
- It does not count in the limit of 3 running jobs of the Owner.
- `list_background_jobs` shows it with its goal and says that Billy started it. A Stop button comes under that reply.

## What this changes in earlier records

- [0108](0108-background-job.md): section 4 gets the origin `goal_plan` and its consent rule. The limit of 3 jobs, steering, "Keep going?", and the result message hold only for jobs that the Owner asked for.
- [0119](0119-quiet-looks-and-the-back-off-of-a-goal.md): a look can start a job in place of its own work, so the sentence "a look only reads" gets this one exception. The question before a Web Search holds for both.
- [0118](0118-goal-plans-and-one-self-started-budget.md), section 3: the Budget counts the Model Task `goal_job`.
- [0082](0082-model-route-format.md): the `secondary` route of the repository value has the Model Task `goal_job`.

## Why

- **The engine of 0108 and not a longer look.** A look blocks the Inbox of the Owner while it runs. The job must not delay a reply.
- **A separate call for the choice.** The usual first call of a look sees calendar text. This choice starts work that costs money, so outside text must not reach it.
- **The most expensive price before the call, the real price after it.** Code cannot know before a call how much of it is cached. So the job can stop a little early, and it does not pass the limit because of a cache miss.
- **The Brief and not a message.** Nothing that the Owner did not ask for is urgent enough to interrupt.

## Rejected options

- **The job limits of 0108 with a smaller number.** They are checked between Job Turns of many steps, so one Job Turn could spend far more than $0.15. They also end with a question to the Owner.
- **The full Job Turn tool set with a stricter gate.** A list of three tools is simpler to prove than a list of refusals.
- **The name check by the model at each query.** It costs a call for each search, and the same model wrote the query.

## When to look at this again

- Most jobs end with nothing useful, or the Owner taps Not now on most results.
- Jobs often end with the note that there is no more money before they read a page.
- A query with a private detail is found in a review.

## Known limits

- **What code cannot see in a query.** A name of a person that the choice call did not mark as private, a private word in another grammatical form (such as a Polish case), a detail that points to a person only together with others, and a name that is only in earlier help from outside text, because the choice call does not see that text. The instructions forbid them, and code cannot prove it.
- **How far one step can pass the $0.15.** Code estimates the tokens from the bytes (2.4 bytes for each token). Text with more tokens, such as long tables of numbers, can cost more. At 2 bytes for each token, the last call can pass the limit by at most about $0.024. A model call that a restart cut can be paid and not counted.
- **The cap of the day.** The job reserves no money. When a look, a Reminder check, or the Brief runs at the same time as the job, the day can end above $0.50 by the part of the $0.15 that they used.
- A read page is data of the page owner. The search provider keeps the searches, and a Forget in Billy cannot delete them. The Forget preview says so.
- No real model has run a Goal Job. Only the scripted model proves the rules.
