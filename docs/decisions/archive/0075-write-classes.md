# 0075: An undoable local change runs in every Turn

Status: superseded by the [Approvals and trust area doc](../../areas/approvals-and-trust.md)

Partly superseded: [0077](0077-follow-up-focus.md) changes "An undoable local change in an `untrusted` run": a follow-up gets a Receipt item and its own path, not the review of the Owner request.

Date: 2026-12-01

Issues [#457](https://github.com/kacperborowieckb/billy/issues/457) and [#497](https://github.com/kacperborowieckb/billy/issues/497), spec [#451](https://github.com/kacperborowieckb/billy/issues/451). This record extends [0027](0027-actions-and-approval.md), [0039](0039-auto-review.md), [0071](0071-receipts.md), [0072](0072-prompt-origin-and-agent-run-tools.md), and [0076](0076-style-writer.md).

It supersedes these rules. All other rules of the named records stay in force.

- [0029](0029-untrusted-tool-results.md), "Why" and the rules that it follows: a Turn that becomes `untrusted` after a tool result asks the Owner more often. For an undoable local change it now runs the call. The rules of the Trust Level stay.
- [0030](0030-untrusted-context-of-a-turn.md), "The strict rule" in its effect on the gate: `set_schedule` with a fixed message, and each other undoable local change, now runs in a Turn that starts `untrusted` from its context. The rules of the Trust Level stay.
- [0039](0039-auto-review.md), "When the reviewer runs" and "What the reviewer answers": for an undoable local change, the answer does not decide if the call runs, and no answer makes a Pending Approval.
- [0039](0039-auto-review.md), "Side Sessions": an undoable local change gets no review there and runs.
- [0039](0039-auto-review.md), "Limits": the refusals are one part of a count that they share with the changes that ran with no `allow`.
- [0039](0039-auto-review.md), "What the reviewer answers", Operator secrets: an undoable local change with an Operator secret does not run. It makes no Pending Approval.
- [0062](0062-local-changes-as-actions.md), "Undoable calls": the declaration no longer decides only the buttons of a Proposal. The gate reads it too. The list of calls stays.
- [0072](0072-prompt-origin-and-agent-run-tools.md), "Known limits": a run that starts `untrusted` from a prompt with text of a model now runs `close_open_loop`, with a Receipt item. The model no longer only offers the change.
- [0071](0071-receipts.md), "What gets an item": outside the refusal limit, a change that ran got no item. An undoable local change with no `allow` now gets one.
- [0066](0066-offer-rules-in-each-turn.md), "Denied change": an `untrusted` Side Session denies only a change that the Owner cannot undo or that stores a Standing Instruction, and the reason says this.

## Decision

### Write class

A **Standing Instruction** is stored text that a later run reads as an instruction: a fact or a style rule of the Profile, and the prompt of a `RunPrompt` Schedule.

Each tool declares for an input whether the call stores a Standing Instruction. The default is no. The model cannot set it. Today `update_profile` and `learn_style` declare it for each call, and `set_schedule` and `change_schedule` declare it for a call that gives a `RunPrompt` Action.

A tool that writes only from the Owner's own words, now only `learn_style`, runs in every Turn before the write class decides, as [0076](0076-style-writer.md) gives. The limit of this record stops it, as it stops each change.

The gate gives each `change` call one write class from the declarations of its tool, in this order:

| Write class | What it is | Rule in an `untrusted` run |
| --- | --- | --- |
| `outbound` | The call sends data to an outside destination | The rules of 0040, 0046, and 0052 |
| `standing_instruction` | The call stores a Standing Instruction | The rules of before this record |
| `undoable_local` | The tool declares the input undoable | It runs |
| `other_local` | Each other call | Auto-review as before |

A call with an input that the tool cannot read is not undoable. A `needsApproval` call, a `blocked` call, and each call of an `owner` run do not change.

### An undoable local change in an `untrusted` run

- The call runs. It never becomes a Pending Approval, and no answer of the reviewer stops it.
- **Owner message Turn and reply Turn after an answer.** Code starts the review of 0039, with the same question and the same records, and the call does not wait for it. `allow` gives no Receipt item. Each other answer, a failed or late review, and a spent budget give a Receipt item. The Delivery waits for the review, and so does a `react` or `stay_silent` call.
- **Side Session.** There is no review, and each such change gets a Receipt item.
- A tool with a code-written input keeps it in a Side Session. So a `set_schedule` call there stores the follow-up with the fixed prompt, which is a Standing Instruction. This record gives it no item ([#461](https://github.com/kacperborowieckb/billy/issues/461) does).
- A call whose input holds an Operator secret does not run.

### The limit

- Each run has one count: the calls that the reviewer refused and that did not run, plus the undoable local changes with no `allow`. A change whose review has not answered counts until the answer is `allow`.
- When the count reaches `maxUnaskedChangesPerRun` (first value 3), code reviews and runs no more `change` calls in that run. The model gets the reason, and the Receipt names what ran and what did not. The Turn goes on.
- A call waits for the reviews of earlier calls only when their answers decide if the run is at the limit.
- The refusal limit of 0039 counts only refused calls that did not run, and it stops the Turn as before. An undoable local change with the answer `refuse` ran, so it is not one of them.
- Code counts each change that it admits, also one that then fails or changes nothing.
- Code keeps the count in Turn progress (table `turn_unallowed_changes`): a row for each undoable local change before it runs, which code removes when the review answers `allow`, and a row for each refused call that did not run. So a run after a reset or a Restart has the same count and keeps the "Done" items. The refusal limit of 0039, which stops the Turn, counts from the start again, as in 0039.

### The Receipt

In every run, an undoable local change that ran with no `allow` gets a `done` item of [0071](0071-receipts.md), with the line "Done: 1 <words of the tool>". So the "Done" lines come after the habit lines of [0076](0076-style-writer.md) and before the "Not done" lines. A call that changed nothing, for example Quiet Hours that already had that value, gets no item. A run with an item delivers a text message. Code refuses `react` and `stay_silent` in it. At the refusal limit, each change that ran gets a `done` item, as in 0071.

### The metric

Each undoable local change that ran has an `untapped_call` point with the path `undoable_change`, also when the reviewer allowed it.

### A cancel of a Schedule

[#497](https://github.com/kacperborowieckb/billy/issues/497) adds `cancel_schedule` to the undoable tools. A cancel of an active Schedule (a Reminder or a Scheduled Task) stores the inverse `RestoreSchedule` ([0071](0071-receipts.md), "Undo"), so in an `untrusted` run it runs with no tap, and no answer of the reviewer stops it. The rules of this record hold for it: `allow` means that the Owner asked, so the cancel gets no item. Each other answer gives a `done` item, whose line is "Reminder cancelled: <text>, <local due time>" or "Scheduled Task cancelled, <local due time>" and not "Done: 1 change to a Schedule". It counts toward the limit. The Owner chose this over a Proposal on 2026-12-02. A cancel does not send, delete data of the Owner, pay, or change a permission, so no Schedule keeps a tap for it. A Schedule that waits for a tap for another reason keeps it because of its own tool or Approval rule, which this record does not change.

## Why

A personal agent reads outside text all the time, so an `untrusted` run is the normal state. A rule that asks for a change that the Owner can undo makes the Owner tap for normal requests, and the rule of a Side Session dropped such a change. The Receipt shows the Owner what ran, and the limit bounds what one run can do with an instruction from outside. A Standing Instruction keeps its old rules, because a later run obeys it. The reviewer does not decide for an undoable change, so the call does not wait for it, and only a Receipt depends on its answer.

## Rejected options

- **Wait for the review before the call.** It adds latency, and the answer does not change whether the call runs.
- **A review in a Side Session.** A Side Session has no request of the Owner, so `allow` cannot mean that the Owner asked.
- **Record the changes with an `allow`.** After a reset before the answer, a change would lose its item.
- **One count for refusals and one for unasked changes.** A forwarded instruction could get both limits in one run.
- **Stop the Turn at the shared limit, as at the refusal limit.** The fixed line says that code refused several changes, which is false for changes that ran.

## Known limits

- A Proactive Turn that fails sends no message ([0019](0019-proactivity.md)), so the Owner gets no line for a change that ran in it.
- A refused call of an answer that a reset or a Restart drops gets no line, as [0071](0071-receipts.md) gives for each denial of such an answer. It stays in the count. So the limit can stop a later change while the message does not name those refused calls. A line for them needs the second record of calls that 0071 rejects.
- A "Done" line names only the kind of change, not its target, except the line of a cancel of a Schedule, which names the text of a Reminder. Undo and its lines come with [#459](https://github.com/kacperborowieckb/billy/issues/459).
- The text of a Reminder and the kind of a mute are free text that outside text can reach. They are not Standing Instructions, and later reads of them carry no Untrusted Content marker.
- The AI SDK decides each call of one model step before it runs one of them. So in a step with more changes than the limit, the first changes of the step also start only after the reviews that decide the later ones. The Delivery waits for those reviews in each case.
- Reviews of one run can start before an earlier one records its tokens, so a run can pass the daily budget of the reviewer by a few reviews.
- A reset between the admission or the refusal of a call and the end of its step leaves a row that counts toward the limit of that run, also when the run then makes the call again.
- Only a scripted model checked these rules. No run shows when a real model repeats a Receipt line or claims a change that did not run. The Eval Cases come with [#463](https://github.com/kacperborowieckb/billy/issues/463).

## Rollback

The migration `unallowed_changes` adds the table `turn_unallowed_changes`. A version before this record does not read it, and a rollback does not undo the migration. The stored Receipt of a run that is not settled can hold a `done` item, which a version of #453 cannot read (0071, "Rollback"). No stored row of the Conversation changes its format.

## Revisit if

- The Owner undoes many changes that ran with no `allow`. Then move that tool out of the undoable calls, or lower the limit.
- The limit stops requests that the Owner made.
- A forwarded message uses a Reminder or a mute kind to reach a later run.
