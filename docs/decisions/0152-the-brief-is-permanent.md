# 0152: The Brief is permanent, and goal news does not depend on it

Status: accepted

Date: 2026-12-25

Issue [#1230](https://github.com/kacperborowieckb/billy/issues/1230). The issue gives the wanted behavior. The rules marked "(chosen in this record)" are choices of this record. Terms follow [CONTEXT.md](../../CONTEXT.md). The current rules are in [the Brief](../areas/schedules-and-proactivity.md#the-brief) and [goals with no Brief](../areas/goals.md#with-no-brief).

It supersedes in part:

- [0019](archive/0019-proactivity.md): the Owner no longer changes and cancels the Brief with the Schedule tools.
- [0119](0119-quiet-looks-and-the-back-off-of-a-goal.md): Goal Help that is not urgent waits for the Brief only while a daily Brief is active.
- [0146](0146-messages-show-no-receipt-lines-and-no-control-buttons.md) point 9: the line about a new plan of the night comes in another message when no daily Brief is active.

## Context

The Owner asked for the Brief at one time. `change_schedule` with a single time made the daily Brief a one-time Schedule. It ran once, was `done`, and nothing made a new one. In production no Brief was active from 2026-11-21. Each finished result of a goal then waited 7 days for a Brief and was dropped, and no person saw it.

## Decision

1. **The Brief is a fixed part of Billy.** It always repeats. The Owner changes its time and its content, and turns it off and on again, in words.
2. **One way to change it** (chosen in this record). `settings` op `brief` does all changes. `change_schedule` and `cancel_schedule` refuse the daily Brief and name this op. So no call can make the Brief a one-time Schedule.
3. **An extra Brief is a Schedule of its own.** "Send it now" and "in 5 minutes" make a one-time Brief with the content of the daily one. The daily one does not change.
4. **An extra Brief also comes in Quiet Hours** (chosen in this record), because the Owner named its time.
5. **The repeat is each day or named weekdays** (chosen in this record). A Brief once a month is no Brief.
6. **A wish for a morning summary changes the content of the Brief** and makes no second task. The content is in the words of the Owner, and code refuses other words. The usual instructions stay, and the wish comes after them.
7. **A Brief that ended comes back** with the same Schedule, its earlier time, and its earlier content. No migration turns on a Brief by itself (chosen in this record), because code cannot know if an Owner cancelled it on purpose.
8. **Goal news does not depend on the Brief.** With no active daily Brief, a Quiet Look first sends the new plan lines, at most one question, and the Goal Help that waits, in one message that code writes. It needs no Quiet Hours now and room in the send Budget. The look then ends (chosen in this record).
9. **A muted goal stays silent with no Brief** (chosen in this record). Its help waits, because the Mute refuses a message of its own.
10. **The Operator sees each finished result that waits more than one day**, with its way to the Owner, in the goals report.

## Why

- A Brief that can end in silence takes other features with it, and no test or report showed this.
- One op with closed fields cannot express the fault. A check inside `change_schedule` leaves two ways to do one thing.
- A Quiet Look already runs three times a day outside Quiet Hours, and it has the send rules, the Outcome, and the repair after a reset. A new Schedule for goal news would copy them.

## Consequences

- An Owner whose Brief ended in the past gets goal news from the next Quiet Look after the deploy, and can turn the Brief on again in words.
- With no active Brief, no Reminder is skipped as done, the Night Review closes no Open Loop, and a fold is a skip. Each of these needs a place where the Owner reads about it.
- The measuring period of the goals report starts again at the release of this record.

## Considered options

- **Let `change_schedule` keep the repeat of the Brief.** Then "in 5 minutes" moves the daily Brief to that time for good.
- **Make a new Brief when the old one is `done`.** It hides the fault, and an Owner who wanted no Brief gets one.
- **Send each waiting Goal Help as its own message.** An Owner without a Brief then gets more messages than an Owner with one.

## Review when

- A real conversation shows a second morning task next to the Brief.
- An Owner with no Brief misses another thing that only the Brief brings.
