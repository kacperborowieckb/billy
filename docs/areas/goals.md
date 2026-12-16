# Goals

The current rules for Goal Plans: the plan that Billy keeps for each goal of the Owner. The design is [decision 0118](../decisions/0118-goal-plans-and-one-self-started-budget.md), spec [#1003](https://github.com/kacperborowieckb/billy/issues/1003). Terms follow [CONTEXT.md](../../CONTEXT.md). The code is in `apps/agent/src/goal-plan`.

## The plan

- **Fields.** `goal` is the words of the Owner, copied from a message or a Profile fact. `why`, `doneWhen`, `nextStep`, and `billyCan` are notes of Billy. Each text has at most `maxPlanTextCharacters` (200) characters.
- **State.** `active`, `paused`, or `ended`. An ended plan has the reason `reached` or `stopped` and stays in the store.
- **One plan for each goal.** Code starts no plan when another plan has the same goal. It compares the words with no regard to case, spaces, and punctuation. In the Night Review, a goal whose words hold the goal of a plan, or the other way round, is the same goal too.
- **A plan is data.** It is no Standing Instruction, raises no Trust Level, and gives no permission. It is not in the Owner Context Block: the model reads the plans with `goal_plan`.
- **Untrusted notes.** A plan has a Trust Level for its notes. Notes from an `untrusted` run are in the Untrusted Content marker when a tool gives them to the model, and they never enter the goal step.
- **Routines.** A plan holds the ids of its [Routines](routines.md) and no numbers. The Routine counts, and the model reads the numbers with the Routine tools.
- **Links.** A plan holds the ids of the Profile facts that name its goal. So an ended plan also stops a new plan from the same fact.
- **Records.** The Journal Entries are `GoalPlanStarted`, `GoalPlanChanged`, and `GoalPlanQuestionAsked`, with ids and no text.

## In the chat

- **The tool.** `goal_plan` has the ops `list`, `start`, `change`, `pause`, `continue`, and `end`. It is a Deferred tool of the main Conversation, in each Channel. `list` is `Read`, and each other op is `Undoable`.
- **Start.** When the Owner names a goal, the model starts a plan with no question. Code refuses a `goal` that is not in an own message or a Profile fact of the Owner.
- **Owner words.** A start or a change runs only in a reply to a message that the Owner wrote, or after a tap of the Owner. The goal of a start, and the `ownerSaid` of a change (the words that ask for it), must be in that message. A forward has no Owner words.
- **After outside text.** When the run read outside text, such as a web page or an email, a change, a pause, a continue, or an end also needs the goal in the Owner's message. Else it waits for a tap. So outside text cannot order a change of a plan.
- **Receipt and undo.** Each change that ran with no tap has a Receipt line and an Undo button ([receipts-and-undo.md](receipts-and-undo.md#saved-a-change-that-billy-made-by-itself)). The undo of a start ends the plan.

## The goal step

The Night Review has the step `goals` with the Model Task `goal_planning`. It follows the rules of [the nightly run](schedules-and-proactivity.md#the-nightly-run). It runs after the steps `memory`, `outcomes`, and `habits`.

- **Input.** Only records with the Trust Level `owner`: the Profile facts that no plan links to, the new own messages of the Owner with the reply before each one, all plans, and the Routines. A linked Routine of an active plan has its streak and its numbers of the week, unless it was the evidence of an earlier question.
- **Goals from before this feature.** The fact cursor starts at the oldest Profile fact, so the first nights read them all, about `maxUnaskedChangesPerRun` (3) facts each night. The message cursor starts at the newest message of the migration.
- **No new input, no call.** A night with no new fact, no new message, and no changed number of a linked Routine makes no call.
- **Answer.** `newPlans`, `sameGoals` (a fact that names the goal of a plan), and `reached`. Code checks each entry alone and drops only the one that fails.
- **Checks.** The goal must be a part of its source, letter by letter. A goal that a plan has gets only the link to the fact. Code drops a text that holds an Operator secret.
- **A refused plan.** When code refuses a new plan and nothing else of the answer was used, the step counts as failed and reads the same input again, at most 3 nights. When a part was used, the fact cursor stays, so the next night reads the other facts again. The message cursor moves, so a refused goal that only a message names is not planned at night.
- **No tools.** The step and the tool make no Web Search. The question before the first Web Search for a health, money, or relationship goal is not built. It comes with the first work that searches for a goal ([#1006](https://github.com/kacperborowieckb/billy/issues/1006)).

## In the Brief

- **New plans.** The next Brief has one code line for each plan that no Brief showed, from the chat or from the night: `New plan for your goal "run a marathon". Next step: <text>`, with a Stop button. A plan that ended before the Brief gets no line.
- **Once.** A plan counts as shown only after that Brief is sent. A Brief that fails leaves the lines for the next one. An unconfirmed send leaves them too, so the Owner can see a line twice but never zero times.
- **Stop** ends that plan only. The same fact or the same goal starts no new plan at night. The Owner can continue it in words.
- The Run block gives the model only the counts. When the model writes no text, the message is the code lines alone.

### The question about a reached goal

- The goal step names an active plan and its evidence: an Owner message, or a linked Routine. Code then opens a question. Each plan has at most one question that waits.
- The next Brief with no onboarding question asks it: `Your goal "learn Spanish" looks reached. Is it done?`, with the buttons Done and Keep going. One Brief asks about one goal. A Brief with this question has no [Profile question](schedules-and-proactivity.md#the-profile-question).
- **Done** ends the plan with the reason `reached`. **Keep going** and no answer keep the plan active.
- The same evidence never opens a second question. A change of the goal or of `doneWhen` deletes the questions of the plan, because "done" means something else then.

## The cost

The goal step is work that Billy starts, so it counts toward the [Self-started Budget](schedules-and-proactivity.md#budgets) of 0.5 USD a day and stops there. The chat and its `goal_plan` calls are part of a reply and do not count.

## Forget

`forget_preview` takes `goalPlanIds`. A forgotten Profile fact takes the plans that link to it and the plans whose goal is in its text. The preview names each one. The rules are in [storage-and-forget.md](storage-and-forget.md).

## Known limits

- A Routine is evidence one time for each plan. After Keep going, only an Owner message can open the question again.
- A Forget of a Profile fact finds a plan by its link or by the words of the goal in the fact. The tool text tells the model to pick a plan in other words too.
- Code compares words. The model decides if two goals in other words or languages are the same.
- The goal step sees the streak and the numbers of the week of a Routine, and no other Metric.
- No real model has run the goal step or the tool. Only the scripted model proves the rules.

## Why

- The goal stays in the words of the Owner, so that Billy cannot change what they want.
- A plan needs no tap to start, because it changes nothing outside, the Owner sees it in the next Brief, and Stop or an undo ends it.
- An ended plan stays, because a deleted one would come back from the same Profile fact.
