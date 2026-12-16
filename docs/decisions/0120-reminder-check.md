# 0120: A short check before a Reminder adds help, or skips a Reminder that the Owner already did

Status: accepted

Date: 2026-12-16

Issue [#1007](https://github.com/kacperborowieckb/billy/issues/1007), spec [#1003](https://github.com/kacperborowieckb/billy/issues/1003). The repository owner approved the spec on 2026-12-16. Terms follow [CONTEXT.md](../../CONTEXT.md).

The mark **(chosen in this record)** shows a rule that the spec does not say.

The current rules are in [Schedules and proactivity](../areas/schedules-and-proactivity.md#reminder-check).

## Decision

### 1. The check runs before the due time, beside the delivery

- Each Reminder of the Owner gets one check for each due time, `reminderCheckLeadMillis` (5 minutes) before it (chosen in this record).
- The check is one model call with no tools, with the Model Task `reminder_check` on the `secondary` route. Code gives it the Reminder, the Notes that fit it, the Profile facts, and the messages that the Owner sent since the Reminder was set or last fired.
- The check runs in the background and writes its outcome in one row. The delivery only reads that row. It never waits for the check and never makes a model call.
- A check that is down, slow, wrong, or not finished leaves a plain Reminder at its due time.
- With no Note, no Profile fact, and no message to read, code makes no call (chosen in this record).

### 2. Help stands below the text of the Owner

- The text of the Owner is first and unchanged. One empty line and then the help come after it.
- The help is one line of at most 200 characters (chosen in this record). An answer that is too long or empty is no help.

### 3. Code decides a skip

- The model names one message and copies the words that say that the Reminder is done. Code looks up the message in the list of own Owner messages that it showed, and the words must be in it letter by letter.
- A forward, an email, an event, a web page, a Note, and a message of Billy are not in that list. So they can never cause a skip.
- The Reminder is skipped only when an active Brief exists, because the Brief tells the Owner about the skip. With no Brief, the plain Reminder arrives.
- A newer Owner message after the check cancels the skip (chosen in this record). That message can take the words back, and no model call runs at the due time.
- A skip is for one due time. A repeating Reminder moves to its next time.

### 4. The Brief names each skip

The next Brief has one code line for each skipped Reminder: its text, its due time, and the words of the Owner. The line stays due until a Brief is sent.

### 5. The check counts as work that Billy starts

- `reminder_check` is in `selfStartedTasks`, so its cost counts toward the $0.50 a day of [0118](0118-goal-plans-and-one-self-started-budget.md). At that Budget, or at a reached Owner Cost Limit, code makes no check and the plain Reminder arrives.
- A Reminder is still no Proactive Message. It does not count toward the Send Budget.

### 6. No Web Search

The check reads only what Billy already has. The one question before a Web Search for a health, money, or relationship goal belongs to [#1006](https://github.com/kacperborowieckb/billy/issues/1006), so this record needs no such question.

## What this changes in earlier records

- [0013](archive/0013-schedules-and-time.md): code still delivers a Reminder with no model call. A check can now run before it, and the delivery reads its stored outcome.
- [0082](0082-model-route-format.md): the `secondary` route gets the Model Task `reminder_check`.
- [0118](0118-goal-plans-and-one-self-started-budget.md): the Self-started Budget counts one more Model Task.
- [0089](0089-forget-contract-and-storage-manifest.md): a Forget deletes each check that skipped nothing. A Forget of the message with the done words takes the Brief that quoted them.

## Why

- **A check before and not during the delivery.** A Reminder must arrive on time also when the model is down. A stored outcome gives that with no timer in the delivery.
- **The own table.** One row for each Schedule and due time gives one check after a reset, and the row of a changed Reminder no longer fits, because it holds the change time of the Schedule.
- **Code checks the words.** A wrong skip loses a Reminder with no message. A wrong plain Reminder costs one tap of attention. So each doubt sends the Reminder.
- **No tools.** With no tool, the check can change nothing and send nothing, whatever the text in its input says.

## Rejected options

- **A model call at the due time.** A slow or failed model would delay the Reminder, or the delivery would need a timer and a second path.
- **A check with tools or a Web Search.** It could change data or send text to other services, and the Owner did not ask for that. A search for a sensitive goal also needs the question of [#1006](https://github.com/kacperborowieckb/billy/issues/1006).
- **A skip on the word of the model alone.** Text from an email or a web page could then hide a Reminder.
- **A skip with a message at the due time, such as "skipped, you did it".** It interrupts the Owner as much as the Reminder itself.
- **A new text that mixes the Reminder and the help.** The model could change or lose the words of the Owner.

## Revisit if

- The Owner reports a Reminder that was skipped by mistake.
- The first approved paid Eval shows wrong skips, or help that says nothing useful.
- The check often ends after the due time, so that 5 minutes are too short.
- The checks take so much of the Self-started Budget that the Night Review often stops.

## Known limits

- Code proves that the words are from the Owner. The model decides if they are about this Reminder. The line in the Brief lets the Owner see a wrong skip.
- When another Reminder with the same text fired since this one was set, the check reads no messages, because code cannot know which one the words are about.
- A skip has a Journal Entry, its row, and an Operator metric, but no Trace.
- A check that a reset stops is not made again. The plain Reminder arrives.
- A late Reminder has no help and is never skipped.
- No real model has judged the check yet.
