# 0099: The Owner can choose the lines of a Batch

Status: accepted

Date: 2026-12-08

Issue [#672](https://github.com/kacperborowieckb/billy/issues/672), part of [#663](https://github.com/kacperborowieckb/billy/issues/663).

## Decision

- A Batch can be answered with a selection of its lines. In Telegram, Choose shows one toggle for each line and `Run <n>`. In the app, each line has a checkbox, and `PressApproval` carries the indexes of the ticked lines ([#673](https://github.com/kacperborowieckb/billy/issues/673)). Only the ticked calls run, in order, and each unticked line ends as `Skipped`.
- The selection is a bit mask over the lines (at most 10 lines). The button data holds it, so a toggle press stores nothing. `Run <n>` holds the shown mask, so the answer is exact.
- The Pending Approval stores the selection of the answer. The run, the Target Fingerprint check, the status line, the Journal Entry, and the Operator metric use only the ticked calls.

## Why

To approve 3 of 4 lines, the Owner had to type a message, and the model withdrew the Batch and drafted a new one, so one decision took two cards. Telegram buttons hold no local state. A stored draft of the selection would need a row for each tap and a rule for two fast taps. With the selection in the button data, the last shown buttons are the whole state.

## Considered options

- Store the selection on the Pending Approval for each toggle press. Rejected: each tap writes a row, and two fast taps need an order rule.
- Let the Owner type which lines to skip. Rejected: this is the old flow with two cards.

## Revisit if

- A Batch can hold more lines than the button data can encode, or Owners want to change the input of a line before it runs.

## Supersedes

- [0087](0087-batch-one-approval-for-the-waiting-calls-of-one-run.md): "Approve all runs the calls in order" as the only way to run a part of a Batch, "the data of a button holds only the id and the answer", and the revisit condition about a selection of single calls. A Batch is still one Pending Approval with one answer.

## Known limits

- The ticks of the app are local to the app. A restart of the app ticks every line again.
- A toggle press that arrives while `Run` closes the card can bring the toggle buttons back. A later press runs nothing and gets "This was already answered".
- A version before this record ignores the stored selection. Answer each running Batch before a rollback.
