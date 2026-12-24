# 0139: An undo in the Owner's own words needs no tap

Status: accepted

Date: 2026-12-24

Issue [#1154](https://github.com/kacperborowieckb/billy/issues/1154). The repository owner approved the scope of the spec. The current rules are in [Receipts and undo](../areas/receipts-and-undo.md#when-an-undo-in-words-waits-for-the-owner), [Approvals and trust](../areas/approvals-and-trust.md#owner-tap), and [Background Jobs](../areas/background-jobs.md#stop). Terms follow [CONTEXT.md](../../CONTEXT.md).

It supersedes in part:

- [0102](0102-gate-decides-by-value-source.md): the consequence that an undo in words waits for a tap in a normal chat.
- [0105](0105-auto-review-has-two-jobs.md) decision 3: an undo in words has the Owner tap `BeforeEveryRun`.
- [0114](0114-night-review.md) and [0118](0118-goal-plans-and-one-self-started-budget.md): the list of memory changes. It is now `list_changes`: one list of the changes of the chat, of jobs, and of the night, also of a Goal Plan that the night started.

The mark **(chosen in this record)** shows a rule that the spec does not say.

## Decision

1. **A new Owner tap, `UnlessInOwnerWords`.** A call with it runs at once when the run can ask the Owner, has words that the Owner wrote, and has no outside text of its own. Else it waits for a tap.
2. **Two tools have it:** `undo_receipt_item` and `stop_background_job`, the new way to stop a Background Job in words.
3. **Outside text of its own** is outside text that came into this Turn: a forwarded or quoted message, `untrusted` File text, or an `untrusted` tool result. Text of earlier Turns does not count.
4. **All refusals stay.** Code still refuses an undo of an item that changed since, and the undo still puts back exactly one change.
5. **No review.** The words of the Owner or the tap decide the call. After the refusal limit of Auto-review, the gate denies the call as each other change (chosen in this record).
6. **One list of changes.** "What did you change?" gives each change that Billy made, with its time and if an undo is still possible, also a change that has no undo.
7. **The rule about File text comes first.** With `untrusted` File text in the Turn, the call waits for a tap (chosen in this record).

## Why

- "Undo that" is itself the consent. A second question for the same thing makes the words worth less than the button, and the buttons under messages go away in the next part of the spec.
- An undo and a stop can only take back work of Billy. They send nothing to a new place.
- Outside text can ask for an undo or a stop. The model reads that text in the Turn where it arrives, so in that Turn the tap stays.
- A Turn of today is often `untrusted` from its history. If that history counted, almost each undo would wait, as before.

## Consequences

- The gate reads one more fact of the Turn, and no tool name.
- Text of an earlier Turn can still influence which item the model picks. The refusals, the message that says what was put back, and the list of changes limit the harm.
- Code checks that the Owner wrote words in the Turn, not that the words ask for an undo or a stop. With several running jobs, the model picks the job from the words of the Owner, and code stops none when the model names none. The repository owner chose this on 2026-12-24.
- Billy asks which change or job the Owner means when more than one fits, because no card shows the choice.

## Considered options

- **Make the undo `Undoable`.** It has no inverse of its own, so the class would be wrong.
- **Check that the Owner words hold the word "undo".** The Owner writes in more than one language, and a list of words is never complete.
- **Use the Trust Level of the Turn.** Decision [0102](0102-gate-decides-by-value-source.md) removed it from the gate, and one old mail would make each later undo wait.

## Review when

An undo or a stop runs that the Owner did not ask for.
