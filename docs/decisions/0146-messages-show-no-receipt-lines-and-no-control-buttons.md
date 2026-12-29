# 0146: Messages show no Receipt lines and no control buttons

Status: accepted

Date: 2026-12-24

Partly superseded: [0152](0152-the-brief-is-permanent.md): with no active Brief, the line about a new plan of the night comes in a message of a Quiet Look. [0171](0171-the-live-view-of-a-browser-task.md): in Telegram, Show me opens the live view, which has a Stop button (rule 6).

Issue [#1154](https://github.com/kacperborowieckb/billy/issues/1154). The repository owner approved the scope of the spec. The current rules are in [Receipts and undo](../areas/receipts-and-undo.md#what-the-owner-is-told). Terms follow [CONTEXT.md](../../CONTEXT.md).

It supersedes [0098](archive/0098-undo-button-on-receipt-lines.md): a message no longer has an Undo button for each Receipt line. The buttons of messages that were sent before still work.

The mark **(chosen in this record)** shows a rule that the spec does not say.

## Decision

1. **Say a change once.** The reply of Billy says it, in its own sentence. A message has no code line about a change, such as "Done: ..." or "New habit: ...".
2. **Code adds a sentence only when the Owner would else not know.** This holds for a change with an `Outside` value that the text does not name, and for a change that failed or that code cannot confirm. The sentence is plain, for example "I could not move the dentist reminder.", and has no button. Each such change has its sentence: the limit of 5 lines ([0071](archive/0071-receipts.md)) goes away.
3. **The name decides.** Code looks for the name of the changed record in the text, or for its time when it has no name. The text of a Reminder is words that the model wrote and not a name, so one sentence with its day and its time is also enough. The time alone is not, because a sentence about something else can hold it. A run that made such a change cannot end with a reaction or with silence.
4. **Housekeeping is silent.** A style rule, a follow-up, and an Open Loop that Billy closes by itself give no sentence, except when the change ran and the run read outside text.
5. **A failed change always gets the sentence** (chosen in this record). Code does not read if the text of the model already says it, because it cannot tell "I could not move it" from "I moved it".
6. **A button answers a question of Billy or saves typing.** The Undo buttons and the Stop buttons of a watch message, of the start of a job, of a list of jobs, and of the Brief go away. The button Show me of a running job ([0139](0139-billy-picks-the-form-of-a-job-result.md)) stays, because it asks for a picture and changes nothing. The Owner undoes and stops in words ([0145](0145-an-undo-in-the-owners-own-words-needs-no-tap.md)).
7. **One Undo button stays:** a queued send that nobody can take back keeps its cancel button for the 20 seconds that it waits, because typing is too slow. A queued change that can be undone shows no line and no button. Rule 2 still holds for it: when the text does not name it, code adds a plain sentence, "I will add ..." or "I added ...".
8. **A job tells its changes in its next message.** It sends no message about them. When the Brief comes first, or when the job sends no message, the Brief names them in plain sentences. A queued send that nobody can take back still gets its own message, because of rule 7 (chosen in this record).
9. **The Brief has no code line about the night.** A closed Open Loop is housekeeping and is only in the list of changes. A new Goal Plan that the Owner did not start is told once, in one sentence, before work for it starts: a Quiet Look and a Planned Job wait for that Brief.
10. **The record stays.** The Receipt items, the stored inverses, the `receipt` row for the model, and the Operator metrics do not change.

## Why

- A line under the reply repeats the reply, in system words. An undo is rare, so its button is one more thing to scan past under each message.
- A model can say that a change is done when it is not. So code still knows what ran, and tells what the text leaves out.

## Consequences

- Billy can name a change and add wrong details about it. Code checks only the name.
- A sentence of code can repeat what the text of the model says about a failed change.
- The sentences of code are in English, as the other code texts are.
- The Owner can learn of a change of a job as late as the next Brief.
- The Owner learns of a wrong close of the night only from the list of changes, or when the Open Loop is missed.
- The Owner must know that "undo that" works. The system text tells the model to mention it only when the Owner asks.

## Considered options

- **A small gray line with no button.** It is still noise, and it still uses system words.
- **A line and an Undo button only for outside values.** The repository owner chose the sentence of Billy.
- **Trust the text of the model for a failed change.** The model alone cannot be trusted to say that a change failed.

## Review when

An Owner finds a change that no message named and that the rules above should have told.
