# 0123: Billy learns from each piece of help that it started, and code counts

Status: accepted

Date: 2026-12-16

Issue [#1020](https://github.com/kacperborowieckb/billy/issues/1020), spec [#1004](https://github.com/kacperborowieckb/billy/issues/1004). The repository owner approved the spec on 2026-12-16. Terms follow [CONTEXT.md](../../CONTEXT.md).

The mark **(chosen in this record)** shows a rule that the spec does not say.

Partly superseded: [0136](0136-a-goal-uses-the-normal-job.md): a `draft` job has the normal tools without the web tools.

The current rules are in [Goals](../areas/goals.md#what-billy-learns).

## Decision

### 1. One label for each piece of help

- Self-started help is a piece of Goal Help that a [Goal Job](0121-goal-job.md) made. Its kind is `research`, `draft`, or `watch` (a [suggested watch](0122-suggested-watch.md)). The help of the usual work of a Quiet Look has no such kind (chosen in this record).
- The Night Review gives each told piece one label: `useful`, `not_useful`, or `unclear`. The Outcome Label of [0114](0114-night-review.md) belongs to a whole message. A Brief holds many things, so its label says nothing about one piece.
- It is a step of its own, `goal_help`, with the Model Task `outcome_review` (chosen in this record). It makes one call with no tools for each piece, after the response window. The input is the piece, the button that the Owner tapped, and their next messages.
- **No tap and no later Owner message: no call.** Code writes `unclear`, because silence alone is never a no (chosen in this record).
- The instructions say that Not now and No are `not_useful`, and that Show me, Add to calendar, and Start are `useful`, when the Owner wrote nothing else about the piece (chosen in this record).

### 2. The two lessons

Code counts the labels by goal and kind. The model never sees the numbers and writes no lesson.

1. **Its own message.** A kind that is new for a goal comes in the Brief only. After one `useful` label, help of this kind for this goal can be a message of its own, when its time matters. The gate of [0119](0119-quiet-looks-and-the-back-off-of-a-goal.md) section 2 still decides: Quiet Hours, the send Budget, and the Mute.
2. **The stop.** Three `not_useful` in a row stop this kind for this goal for 30 days. `unclear` and no label do not count and do not break the row. After the 30 days the kind is new again and starts in the Brief.

- A stop covers the one kind and the one goal. Code checks it before the call that picks a job, so a goal with no open kind costs nothing there. A stop also ends the running job of the kind and drops the help that waits for a Brief.
- A lesson is not stored. Code computes it from the labels each time (chosen in this record). So a Forget of the goal takes the lesson with the labels, and nothing can be out of step.
- **What a lesson never changes:** the number of jobs, watches, and messages, each amount of money, the tools, and the answer about the Web Search.

### 3. The words of the Owner win

- "Stop researching this" and "you can look again" write a rule in the Goal Plan (`help_rules`): the kind, `stopped` or `start_again`, and the time. `stopped` has no end. `start_again` ends each stop, and labels from before it do not count again. So an undone lesson does not come back from the same labels.
- The two fields `stopHelp` and `startHelpAgain` of `goal_plan` need the words of the Owner in their message. A call that changes only these fields runs at once, also after outside text (chosen in this record), because it only changes how much Billy does by itself. It has a Receipt with Undo.
- A stop of `research` in the words of the Owner also ends the Web Search of the Quiet Looks for the goal (chosen in this record). It also drops a question about the Web Search that still waits for a Brief. A learned stop does neither: it is about the jobs.
- `goal_plan` with op `list` gives each lesson with its kind and its reason in plain words.

### 4. Research and drafts are two kinds of job

- The call that picks a job gets `mayGet` for each goal: the kinds that are open. It answers with one kind.
- A `draft` job has only the tool `finish_goal_job` (chosen in this record). Without it, a stopped `research` could come back as a draft that searches. So a research answer always names a source, and a draft has none.
- A suggested watch comes from a research job. So a stop of `research` also means no new watch for the goal.

### 5. Outside text

Page text is never a lesson. The label call has the text of one piece inside the Untrusted Content marker and accepts one label for that piece. So a page can at most change one label, and three are needed for a stop. The tap and the messages of the Owner are the evidence.

### 6. The report

`pnpm control goals-report` also shows, for each Owner, the share of told pieces that were used, by kind, the Proactive Messages a day for the 14 days before a release and the 28 days after it, whether each target is met, and the cost of the jobs next to the cap of $0.50 a day. **Used** means: the label is `useful`, or the Owner tapped Show me, Add to calendar, or Start and the label is not `not_useful`. A piece with no answer is not used and stays in the divisor.

## What this changes in earlier records

- [0114](0114-night-review.md), section 2: the list of steps gets `goal_help`. Section 7: a piece of self-started help has a label of its own, next to the label of its message.
- [0119](0119-quiet-looks-and-the-back-off-of-a-goal.md), section 2: help of a job can now also be a message of its own, after the first lesson. Section 4: the back-off stays. It is about silence, and these lessons are about a no.
- [0121](0121-goal-job.md), section 2: a draft job has one tool. Section 5: a result is not always in the Brief.
- [0122](0122-suggested-watch.md), section 4: a suggested watch can be a message of its own, after the first lesson.
- [0118](0118-goal-plans-and-one-self-started-budget.md), section 1: after outside text, a change of only `stopHelp` or `startHelpAgain` needs no goal in the message. Section 3: nothing changes. The label calls count toward the Self-started Budget.

## Why

- **Code counts and not the model.** The Owner can ask why, and the answer is three dates. A model that learns in words cannot show that.
- **One useful, three not useful.** The first lesson only lets the gate decide, so one is enough. The second takes help away, so it needs a row.
- **A step of its own.** The step `outcomes` judges a message by its id. A second rule in it would make both harder to prove.

## Rejected options

- **A table of lessons.** It would need its own undo, its own Forget, and a rule for labels that change.
- **One label for a Brief, shared by its pieces.** One good answer would then save a kind that the Owner does not want.
- **More jobs for a goal whose help is used.** The spec says that learning changes no amount.

## When to look at this again

- Most labels are `unclear`.
- Owners often say "you can look again" after a learned stop.

## Known limits

- The help of a Quiet Look itself has no kind and no lesson. After a stop of `research`, a look can still bring help for the goal, with the Web Search that the plan permits, until the Owner stops it or the back-off does.
- A label is given once. An answer that comes after the night of the label does not change it, and a late tap does not either.
- A job can send at most one message of its own: its first urgent piece. The other piece waits for the Brief.
- When the job ends before its look is closed, the urgent piece waits for the Brief.
- The migration gives the jobs' help from before this record its kind from the text: a source link means `research`. The first nights label it too.
- No real model has given these labels. Only the scripted model proves the rules.
