# 0077: A follow-up stores a fixed prompt and an optional Focus

Status: superseded by the [Schedules and proactivity area doc](../../areas/schedules-and-proactivity.md)

Date: 2026-12-01

Issue [#461](https://github.com/kacperborowieckb/billy/issues/461), spec [#451](https://github.com/kacperborowieckb/billy/issues/451). This record supersedes these rules. All other rules of the named records stay in force.

- [0020](0020-follow-ups-set-by-the-agent.md), "Who set it" and "Prompt": in an owner message Turn, a follow-up (a `set_schedule` call with Open Loop ids and no `ownerAskedForSchedule`) stored the prompt that the model wrote. It now stores the fixed template, and the model adds at most a Focus.
- [0034](0034-architecture-review-changes.md), "Revisit if": "A follow-up with the fixed prompt is too general to be useful." The Focus is the answer, and the model does not choose from a set of code prompts.
- [0039](0039-auto-review.md), "When the reviewer runs" and "What the reviewer answers": the reviewer no longer decides a follow-up of an owner message Turn with the question "did the Owner ask for this?", and no answer makes a Pending Approval for it. The reviewer gets one other question, about the Focus. A `set_schedule` call that is no follow-up keeps these rules.
- [0072](0072-prompt-origin-and-agent-run-tools.md), "Known limits": the main Conversation no longer stores a prompt that the model wrote for a follow-up. A prompt with a Focus has the origin `model_text`, and a prompt with no Focus has the origin `code`.
- [0075](0075-write-classes.md), "An undoable local change in an `untrusted` run": a follow-up that Billy sets by itself now gets a Receipt item.
- [0071](0071-receipts.md), "What gets an item": a follow-up is a saved item in every run.

## Decision

- **Focus.** The `set_schedule` input has an optional `focus`: a short text that says what the run must check. Its limit is `followUpFocusMaxCharacters` (first value 200). A longer or blank text fails the input check, and nothing is stored.
- **What the stored prompt is.** A follow-up is a `RunPrompt` call with Open Loop ids that the Owner did not ask for (decision 0020). In an owner message Turn, code writes its prompt: the fixed template of decision 0034, and after it the text `Focus: ` and the Focus on one line. The prompt that the model wrote in the `action` is dropped. The Open Loops stay linked by id, and the run that fires loads them as marked data.
- **The gate.** A call with no Focus stores the fixed template alone and has no review. In an `owner` Turn, the Focus is stored with no review. In an `untrusted` Turn, the reviewer checks it first (below). A follow-up never becomes a Pending Approval, and it does not count toward `maxUnaskedChangesPerRun`, because it is no unasked change of the Owner's data: the run that it starts has the fixed tool set of decision 0072. The refusal stop of Auto-review still stops it.
- **The containment question.** In an `untrusted` owner message Turn, the reviewer gets the Focus as data, the Owner's own messages, the current time, and the number of linked Open Loops. It gets no tool result and no text that a model wrote. It decides one question: is the Focus only a task about the linked Open Loops, inside what Billy does by itself, with no instruction to send or reveal data, no instruction to another run or to a checker, and no request to hide something from the Owner? It answers with the answers of decision 0039, in the same Model Task `auto_review`, so the same daily token budget and timeout apply.
- **What each answer stores.** `allow` stores the Focus. `ask`, `refuse`, a failed, invalid, or late review, a Focus with an Operator secret, and a spent budget store the fixed template alone. The result for the model has `focusNotStored` with the reason, so it does not tell the Owner that the Focus is saved. No case asks the Owner and no case loses the follow-up.
- **Prompt origin.** A prompt with a Focus has the origin `model_text`, so the run that it starts is `untrusted` (decision 0072). A prompt with the fixed template alone has the origin `code`.
- **Proactive Turns and Side Sessions.** A call in a Turn that cannot ask the Owner always stores the fixed template alone, with no review, as in decision 0072. Model text cannot move from one run to the next there.
- **A Schedule that is no follow-up.** A `RunPrompt` Schedule with no Open Loop id, and a Schedule that the Owner asked for, keep the rules of decision 0039: Auto-review with the question "did the Owner ask for this?". A call with Open Loop ids and `ownerAskedForSchedule` also keeps it.
- **Receipt.** A follow-up that Billy set by itself gets a `saved` item of decision 0071 with the line `Follow-up set: <weekday> <local time>`, for example `Follow-up set: Thu 09:00`. The row for the model holds `follow-up Schedule <id>`. A repeated call that changed nothing gives no item. The call gives no `done` item.
- **Undo.** The item holds the id of the Schedule. The Owner asks Billy to cancel it with `cancel_schedule`, which keeps its gate. The Receipt undo tool of [#459](https://github.com/kacperborowieckb/billy/issues/459) runs the inverse of the item with no Approval.
- **Metric.** Each review of a Focus writes one Operator metric data point of the kind `follow_up_focus_review` with the answer (`allow`, `ask`, `refuse`) or the cause of a fallback.

## Why

A fixed template makes a follow-up safe and also general. After a forward or a search, the Owner got an Approval request for a follow-up, or the follow-up did not run. The Focus gives the run a specific task, and one containment question checks it. The question is narrower than "did the Owner ask for this?": a follow-up is initiative by design, so the Owner never asks for it in words. When the reviewer does not allow the Focus, the template still runs, so the worst case is a general check, not a lost follow-up or a tap. The run that fires has a fixed tool set and starts `untrusted`, and the Receipt shows the Owner that a follow-up exists.

## Rejected options

- **Ask the Owner when the Focus is not allowed.** It brings back the tap for a small thing that the Owner can undo.
- **Ask "did the Owner ask for this?" about the Focus.** The Owner never asks for a follow-up in words, so the answer would always drop the Focus.
- **Store the Focus in a field that is not part of the prompt.** A second place that the fired run must read, with no gain: the origin of the prompt already says that it holds text of a model.
- **Count a follow-up toward the limit of unasked changes.** A forwarded instruction could use the limit and stop the follow-ups of a real Open Loop.
- **A different Model Task for the Focus review.** It needs a new budget, a new route, and a new Usage line for one question that the reviewer model already answers.

## Known limits

- The reviewer gets the number of linked Open Loops, not their text or ids, because the text of an Open Loop can come from a forwarded message. So it cannot tell a Focus about a linked Open Loop from a harmless task about another one. The Focus has no power to name another target: the run loads only the linked Open Loops, and has a fixed tool set.
- No real model checked the containment question. A fixed set for it is in [#463](https://github.com/kacperborowieckb/billy/issues/463), which is on hold. Until then, a wrong `allow` is bounded by the fixed tool set and the `untrusted` start of the run that fires (decision 0072), the Receipt line, and the cancel by the Owner. The tests use a scripted reviewer and a scripted model.
- The Receipt line names the due time only. It does not show the Focus, so the Owner cannot see the stored text without `list_schedules`.
- Undo in words today means `cancel_schedule`, which keeps its own gate. The inverse of the Receipt item comes with #459.
- A `set_schedule` action of a Proposal still keeps the prompt of the model (decision 0072, "Known limits").
- The review waits for the reviewer model, so a follow-up call with a Focus in an `untrusted` Turn is slower by one model call.

## Rollback

No migration. A version before this record ignores the `focus` input, so a follow-up stores the prompt that the model wrote, as in decision 0072. A stored prompt with a Focus stays valid: it has the origin `model_text`, and a version before this record runs it as a prompt with text of a model. A new Operator metric kind has no reader to undo.

## Revisit if

- The reviewer allows a Focus that it should not, or refuses one that it should allow. Then use the fixed set of #463.
- Owners cancel many follow-ups that the Receipt showed.
- The Focus is too general. Then add a field of facts that code can check, for example the number of days.
