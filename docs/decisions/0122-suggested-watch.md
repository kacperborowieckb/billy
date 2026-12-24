# 0122: Billy can suggest a watch for a goal, and one tap starts it

Status: accepted

Partly superseded: [0123](0123-lessons-from-self-started-help.md): section 4: after one useful suggestion for a goal, an urgent one can be a message of its own. Three that did not help stop the suggestions for that goal for 30 days. [0136](0136-a-goal-uses-the-normal-job.md): the field is in `finish_job` of a Goal Job.

Date: 2026-12-16

Issue [#1019](https://github.com/kacperborowieckb/billy/issues/1019), spec [#1004](https://github.com/kacperborowieckb/billy/issues/1004). The repository owner approved the spec on 2026-12-16. Terms follow [CONTEXT.md](../../CONTEXT.md).

The mark **(chosen in this record)** shows a rule that the spec does not say.

The current rules are in [Goals](../areas/goals.md#the-suggested-watch).

## Decision

### 1. A second origin of a watch

[0109](0109-trigger.md) section 4 lets only an Owner message Turn set up a watch, with the Owner's words. This record adds one more origin: a [Goal Job](0121-goal-job.md) can suggest a watch for its active Goal Plan.

- **Only the tap starts it.** A suggestion is a `proposed` Trigger. Code never checks it. No, no answer, and an expired suggestion start nothing.
- **The stored goal** is the goal of the Goal Plan, in the words of the Owner. The model still writes no stored instruction.
- **Only a web page.** A watch over records or over a Connection stays a request of the Owner.
- **After Start it is a normal watch**: 30 days, a check each hour, Stop, and the words of the Owner change, pause, and stop it. It goes on when the goal is later paused or ended (chosen in this record), because the Owner started it.

### 2. Who suggests, and how often

- The suggestion is an optional field of `finish_goal_job`, also with `nothing_useful` (chosen in this record). Billy makes no extra run or call for it.
- At most one in any 7 days for each Owner. The time is on the row of the Quiet Look, so a No, no answer, and a Forget do not free it. It counts from the Brief that told it, or from the job when no Brief did.
- Code offers the field only when a suggestion can be made: the 7 days are over, and fewer than 10 page watches are active.

### 3. What code checks

The answer of the job never depends on the suggestion. A suggestion that fails a check is dropped in silence. Only an unexpected error writes a warning in the log.

- The page is one that this job read with success. So a URL that only a page or the model names is not enough.
- The name and the "when" line have no link, and no field has an Operator secret.
- The Owner has no watch with the same page or the same name, also not one that ended or that they stopped (chosen in this record).
- The dry run on the page works.

### 4. The question

- It is a Goal Help of the kind `watch`, and the one question of its Brief. The text of the model is only the name and the "when" line; code writes the sentence. The buttons are Start, Details, and No.
- Details sends what the card of [0109](0109-trigger.md) shows: the exact page, the rhythm, the last day, and what the check found. It is read from the stored Trigger version, and Start activates that same version. No later text can change it.
- The last day is 30 days after the Brief that told it (chosen in this record).
- It stays open for 24 hours after the Brief, as an Approval does (chosen in this record).
- Start checks again: the goal is active, its Web Search rule allows it, and there is room for one more page watch. With no room, a plain line says so, and the suggestion stays open (chosen in this record).
- Before the Brief tells it, code checks the cap and the other watches again, and drops it when it no longer fits (chosen in this record).
- A pause, an end, and a change of the goal or of "done when", or a No to Web Search, delete the open suggestion in the same transaction.

### 5. The money

The search, the reads, and the dry run are part of the $0.15 of the job and of the $0.50 of the day. Code keeps the price of the dry run and 500 output tokens free before each read and each call. The checks of a started watch count as for a watch that the Owner asked for, so not toward the Self-started Budget.

### 6. Forget

A Forget of the goal deletes the suggestion and the watch that came from it. The preview names the watch. A Forget of the watch works as in [0109](0109-trigger.md).

## What this changes in earlier records

- [0109](0109-trigger.md) section 4: "Only the Owner message Turn can set up" gets this one exception, and the tap is on the Brief and not on an Approval card. Each change of a watch still needs the Owner's words and a card.
- [0121](0121-goal-job.md) sections 2 and 5: the job still has three tools. Its end can also leave one suggestion.
- [0119](0119-quiet-looks-and-the-back-off-of-a-goal.md): Goal Help gets the kind `watch`. One message can now bring an answer and a suggestion, so the back-off counts messages and not pieces of help.

## Why

- **A field and not a tool.** A tool call is one more model call, which costs about $0.04 of the $0.15 in the worst case.
- **A `proposed` Trigger and not a copy of its text.** The thing that the Owner sees and the thing that starts are one row.
- **The page must be read in the job.** The dry run then reads nothing new, so there is no Look card.

## Rejected options

- **An Approval card.** It expires in the chat as a second message. The spec wants the question in the Brief.
- **Start with no Details.** The Owner must be able to see the exact page before the tap.

## When to look at this again

- Most suggestions get a No or no answer.
- Started watches often pause because their check stops working.

## Known limits

- Code compares the page and the name with the other watches. It does not see that a watch with another name and another page is about the same thing, or that a service or record watch already covers it.
- The line "Right now" in Details is from the time of the job.
- A tap on Details with no Start, No, or other answer can count as no answer to the Brief.
- The last day, the rhythm, and the page are in Details and not in the question.
- No real model has suggested a watch. Only the scripted model proves the rules.
