# 0165: A form of own work becomes an errand of the Owner

Status: accepted

Date: 2026-12-27

Issue [#1262](https://github.com/kacperborowieckb/billy/issues/1262), part of the spec [#1253](https://github.com/kacperborowieckb/billy/issues/1253). It extends [0132](0132-the-pause-of-own-work-and-the-reasons.md), [0158](0158-form-actions-of-the-browser.md), [0161](0161-the-one-send-of-a-form.md), and [0162](0162-words-withdraw-a-form-card-before-the-job-looks-again.md). The current rules are in [Browser](../areas/browser.md#a-form-errand), [Goals](../areas/goals.md#a-form-for-a-goal), and [Own work](../areas/own-work.md#during-the-pause).

## Decision

1. **Own work can prepare a form.** A job of a Scheduled Task, a watch, or a `research` job of a goal has the same form tools as a job of the chat. The tap, the gate, the private-text rule, the Budgets, Quiet Hours, and the Pause are the same. No code path of own work sends a form.
2. **The card says why it comes.** The Owner did not ask at that moment, so the message names the task, the watch, or the goal.
3. **A Goal Job changes its end when the Owner knows its form.** Before that, it ends with help for the Brief. After the Owner saw a question about the form, tapped its card, or sent words to the job, it is an **errand**: it ends as each other job, with a message at once, and a failure also has a message.
4. **The result of a tap passes the Pause.** Each message with `answers_tap` is work of an Approval tap, which the Pause never held. All other messages of own work wait.
5. **Billy judges the next step.** The instruction gives one principle for "nothing fits" and for a confirmed form: the one step that helps this Owner most now, and nothing when nothing helps. It has no list of steps. A `not_found` result of the browser says why and what the site has in its place. After a confirmed form, code adds no state line to the text of the job, because the message of the send stands above it.
6. **No errand ends in silence after new words.** Code refuses the first end while no form holds the new words, also an end with no text. When the job then ends with only the withdrawn form, code says that nothing was sent.

## Reasons

- A Goal Job answers in the next Brief. That is right for help that nobody asked for, and wrong for "one hour later": the Owner waits for that answer now.
- A tap is a request of the Owner. When the Pause held "I sent it", the Owner did not know if the table is booked.
- A list of next steps gives the same step each time. The situation decides, and the model knows it.

## Rejected options

- **A new kind of job for a form of a goal.** The engine, the limits, and the money are the same. Only the end is different.
- **A stop of the errand in the Pause.** The Owner answered the card, so the words stay with the job. Billy says that the job goes on after the resume.

## Known limits

- A card that waits in the Pause or in Quiet Hours can end before the Owner sees it, because its end is the start of the offer.
- A later look at the same goal can prepare the same form again. It sends nothing without a tap.

## Rollback

Go back to the earlier version. This decision has no migration.
