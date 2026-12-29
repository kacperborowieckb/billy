# 0118: A goal of the Owner gets a Goal Plan, and one daily cost Budget covers all work that Billy starts

Status: accepted

Partly superseded: [0145](0145-an-undo-in-the-owners-own-words-needs-no-tap.md): the list of changes also shows a Goal Plan that the Night Review started, with an undo. [0146](0146-messages-show-no-receipt-lines-and-no-control-buttons.md): the Brief tells only a new plan of the night, in one sentence with no Stop button.

Date: 2026-12-16

[0119](0119-quiet-looks-and-the-back-off-of-a-goal.md) adds the Model Task `quiet_look` to the Budget of section 3, and builds the question that section 4 leaves open. [0121](0121-goal-job.md) adds `goal_job`, and [0136](0136-a-goal-uses-the-normal-job.md) takes it away: the jobs of goals count by their Job start. [0123](0123-lessons-from-self-started-help.md) gives section 1 one exception: a change that only stops or starts a kind of help needs no goal in the message and no tap after outside text. [0137](0137-planned-jobs.md) changes "gives no permission" in section 1: an active plan permits Billy to plan the next job of the goal.

Issue [#1005](https://github.com/kacperborowieckb/billy/issues/1005), spec [#1003](https://github.com/kacperborowieckb/billy/issues/1003). The repository owner approved the spec and the cap of $0.50 a day on 2026-12-16. Terms follow [CONTEXT.md](../../CONTEXT.md).

The mark **(chosen in this record)** shows a rule that the spec does not say.

The current rules are in [Goals](../areas/goals.md) and in [Schedules and proactivity](../areas/schedules-and-proactivity.md#budgets).

[0177](0177-one-tool-for-each-object-with-operations.md) changes the tool: `goals` takes the place of `goal_plan`.

## Decision

### 1. The Goal Plan

- **One plan for each goal.** A Goal Plan holds the goal in the words of the Owner, and four short notes of Billy: why, what "done" means, the next step, and what Billy can do. Each text has at most 200 characters (chosen in this record: the Focus of a follow-up has the same limit).
- **A plan is data.** It is never a Standing Instruction, raises no Trust Level, and gives no permission. It is not in the Owner Context Block. The model reads it with a tool, and notes that were written in an `untrusted` run are in the Untrusted Content marker.
- **Two ways to start one.** In the chat, the model calls `goal_plan` when the Owner names a goal. Each night, a new step of the Night Review finds the goals that have no plan, in the Profile facts and in the new messages of the Owner. The second way covers the goals from before this record, and needs no data migration.
- **Code checks the words.** A goal must be a part of an own message or a Profile fact of the Owner. A plan starts or changes only in a reply to a message that the Owner wrote, or after a tap of the Owner. When the run read outside text, a change also needs the goal in the message of the Owner, and else a tap (chosen in this record).
- **A plan keeps the ids of its Profile facts.** An ended plan stays in the store, so the same fact starts no second plan.
- **The Routine counts.** A plan holds the ids of its Routines and no numbers.

### 2. What the Owner sees

- The next Brief has one code line for each new plan, from the chat or from the night, with a Stop button. The line stays due until a Brief is sent.
- When a goal looks reached, the Brief asks one time, with the buttons Done and Keep going. Code keeps the id of the evidence, so the same evidence does not ask twice, unless the goal or the meaning of "done" changed.
- A Brief has one question. The order is: the goal, the Profile fact (chosen in this record; [decision 0170](0170-the-onboarding-is-one-chat.md) removed the onboarding topic, which came first).

### 3. One Budget for the work that Billy starts

- `selfStartedDailyCostBudgetUsd` is 0.5. It replaces `proactiveDailyCostBudgetUsd` (1).
- It counts four Model Tasks: `proactive`, `memory_review`, `outcome_review`, and `goal_planning` (on the `secondary` route). It also counts each other cost of the same Event, such as a Web Search in the Brief. [0120](0120-reminder-check.md) adds `reminder_check`.
- At the Budget, no step of the Night Review makes a call, and a follow-up and a coaching message fold into the Brief.
- The Brief, the Check-ins, and the Reminders still arrive. The cost of the Brief counts.
- Work that the Owner set or asked for does not count: replies, Scheduled Tasks, watches, and Background Jobs. They keep their own limits.
- The Owner Cost Limit of [0090](0090-owner-cost-limit.md) stays above all of this. It can stop the Brief too.

### 4. No Web Search in the planning

The goal step has no tools, and the text of `goal_plan` tells the model to search nothing for a plan. So this record adds no Web Search for a goal. The one question before the first Web Search about a health, money, or relationship goal comes with the first work that searches ([#1006](https://github.com/kacperborowieckb/billy/issues/1006)). Its answer belongs to the Goal Plan, so that all work on that goal reads one answer.

## What this changes in earlier records

- [0084](0084-model-call-cost-and-cost-budgets.md): the proactive cost Budget is now `selfStartedDailyCostBudgetUsd`. The Scheduled Task Budget does not change.
- [0114](0114-night-review.md), section 2: the list of steps gets the step `goals`, and the Budget of this record now counts the Night Review. A step that the Budget stops ends with `cost_budget`, moves no cursor, and does not count as a failed night.
- [0114](0114-night-review.md), section 6: the Brief also gets the lines and the question of section 2. The Goal Plans have their own list and undo, so `list_memory_changes` does not show them.
- [0089](0089-forget-contract-and-storage-manifest.md): a Forget Plan can also pick Goal Plans. A forgotten Profile entry takes the plans that link to it, and the plans whose goal it names.

## Why

- **A step of the Night Review and not a new run.** The run already has a cursor, a stop by an Owner message, a limit of failed nights, and one transaction for each step. Its input holds only `owner` content, so outside text cannot start a plan.
- **Plans outside the prompt.** A plan changes often. In the Owner Context Block, each change would break the prompt cache, and the text of the model would stand next to facts of the Owner.
- **One Budget.** Several Budgets for the same kind of work add up to a sum that nobody chose. With one sum, the next work that Billy starts needs one check and one name in a list.
- **The Budget is checked before a call, not during it.** One call can pass it by its own cost, as for the other Budgets.

## Known limits

- The evidence of a Routine is used one time for each plan. After Keep going, only a message of the Owner can bring the question again.
- Code compares the words of two goals. The model decides if two goals in other words or in another language are the same.
- No real model has judged the goal step yet.
