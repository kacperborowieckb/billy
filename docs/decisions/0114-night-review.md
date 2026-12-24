# 0114: A Night Review cleans memory in silence, and code applies its changes outside the Call Runner

Status: accepted

Partly superseded: [0140](0140-an-undo-in-the-owners-own-words-needs-no-tap.md): the list of memory changes is now `list_changes`, one list of the changes of the chat, of jobs, and of the night. [0141](0141-messages-show-no-receipt-lines-and-no-control-buttons.md): the Brief has no line about the closes of the night.

Date: 2026-12-13

Issue [#953](https://github.com/kacperborowieckb/billy/issues/953), spec [#952](https://github.com/kacperborowieckb/billy/issues/952), which covers [#948](https://github.com/kacperborowieckb/billy/issues/948) (memory cleanup) and [#949](https://github.com/kacperborowieckb/billy/issues/949) (learning from Outcomes), umbrella [#565](https://github.com/kacperborowieckb/billy/issues/565). The repository owner discussed the design on 2026-12-13. Terms follow [CONTEXT.md](../../CONTEXT.md).

Two marks show the rules that the owner did not decide:

- **(chosen in #952)**: the spec chose the rule from the code or an earlier record.
- **(chosen in this record)**: the spec does not say it, and this record closes the gap.

[Schedules and proactivity](../areas/schedules-and-proactivity.md#night-review) says which parts are built. [0118](0118-goal-plans-and-one-self-started-budget.md) adds the step `goals` and changes the rule about the cost Budgets. [0123](0123-lessons-from-self-started-help.md) adds the step `goal_help`: each piece of help that a Goal Job made gets a label of its own.

It follows these records:

- [0084](0084-model-call-cost-and-cost-budgets.md) and [0090](0090-owner-cost-limit.md): Usage, the Budgets, and the Owner Cost Limit.
- [0089](0089-forget-contract-and-storage-manifest.md): the storage manifest and Forget.
- [0094](0094-routines-trackers-and-coaching.md): the coaching scan. Its sample values are in [Routines](../areas/routines.md#signals).
- [0098](archive/0098-undo-button-on-receipt-lines.md): the Undo button of a Receipt line.
- [0101](0101-one-call-class.md), [0102](0102-gate-decides-by-value-source.md), [0103](0103-no-tool-exceptions-in-the-gate.md), and [0113](0113-standing-permission-over-typed-effects.md): the call class, the value source, the gate, and runs without Owner words.
- [0076](archive/0076-style-writer.md): the style writer, whose rules are in [Identity and voice](../areas/identity-and-voice.md#the-style-writer).

## Facts that the decision uses

- Memory only grows. No tool merges or removes a Note. Only the undo of a capture and a Forget remove one.
- `capture_note` and `close_open_loop` are `Undoable` calls. Each has an inverse with a state check.
- A Profile fact is a Standing Instruction. Code refuses one whose text the Owner words of the Turn do not hold, and a run from a Schedule has no Owner words.
- A Proactive Message has one Outcome. The next Owner message within the window counts as its answer, also when it is about something else.
- The style writer already applies the answer of a separate model call with code, and no gate decision reads each change.

## Decision

**Each night, when something changed, one silent run repairs memory with changes that code can check and undo, and judges if the Proactive Messages were useful.**

### 1. Terms

- **Night Review**: the silent run that cleans memory and learns from Outcomes.
- **Replaced Note**: a Note that another Note stands for. It is kept but not recalled.
- **Outcome Label**: `useful`, `not_useful`, or `unclear`: the judged value of one Proactive Message.
- **Follow-up Habit**: a learned preference for how Billy sets its own follow-ups.

### 2. The run

- **One module with a small interface**: "run the review of this night". It hides the reads, the model calls of the two steps, the checks, and the writes. The Turn loop only routes the fired Schedule to it, as for the coaching scan.
- **The Schedule.** A new Schedule Action starts the run, daily at 03:00 in the Owner's time zone, with `setBy: owner`. The Schedule tools refuse to change or cancel it, as for `Coach`. Code creates it once when the time zone is known, also for an Owner whose time zone was known before this feature (chosen in #952). The Action has the name `NightReview` (chosen in this record).
- **Nothing new, no model call.** Code keeps a cursor for the reviewed Owner messages and one for the reviewed Notes. With no new input for a step, code skips that step.
- **First run.** The message cursor starts at the deploy, so Billy does not save facts from old chat. The Note cursor starts at the oldest Note, and each run takes a bounded batch, so the backlog is cleaned over some nights (chosen in #952).
- **No message.** The run sends nothing and needs no Quiet Hours check.
- **An Owner message goes first.** It stops the run as it stops a Compaction. Nothing of the stopped step is written.
- **Cost.** The run checks the Owner Cost Limit before each call. At a reached window, it makes no call and moves no cursor. Each call writes Usage under its own Model Task: `memory_review` or `outcome_review`. Both tasks use the `secondary` route. The cost Budgets of 0084 count neither task (chosen in this record: they count only `scheduled_task` and `proactive`). [0118](0118-goal-plans-and-one-self-started-budget.md) changes this: one daily Budget now counts all work that Billy starts, with both tasks, and stops a step before its call.
- **Failure.** A failed call, an answer that does not decode, or a refused answer writes nothing, sends no notice, and moves no cursor. The same input fails at most 3 nights. Then the cursor passes it, so one bad input cannot block the run forever (chosen in #952). A stop by an Owner message and a reached cost window are not failures and do not count toward the 3 nights (chosen in this record: else a busy or expensive week skips input that no model read).
- **One transaction for each step.** All writes of one step, their inverses, their Journal Entries, and the cursor are one transaction. A failure of one step does not undo the other step ([#960](https://github.com/kacperborowieckb/billy/issues/960)).

### 3. Step 1: memory (`memory_review`)

- It follows the pattern of the style writer: one model step, fixed instructions, no tools, and one answer that code decodes and checks. The model cannot write outside the closed list of changes.
- **Input.** Only content with the Trust Level `owner`:
  - the new own-words messages of the Owner, with no forward;
  - the reply of Billy before such a message, only when its row is `owner`, so that "yes, done" has its context;
  - the new or changed Notes, with similar Notes that code finds by search;
  - the open Open Loops;
  - the Profile facts.
- An `untrusted` Note never enters this call, and the call never changes one.
- **Output.** At most `maxUnaskedChangesPerRun` changes of each kind:
  - `replace`: an old Note and the Note that stands for it. Allowed when the second Note already holds everything that is still true in the first one. The model writes no merged text. A partial overlap is no change (chosen in #952).
  - `close`: an Open Loop, the reason `done` or `dropped`, and the Owner message that says so. No activity for a long time is never a reason. The message must be newer than the last change of the Note, and the run does not close an Open Loop again after an undo of its close (chosen in [#958](https://github.com/kacperborowieckb/billy/issues/958)).
  - `save`: a short fact and the Owner message that holds it.
  - `ask`: one Profile fact that an Owner message contradicts.
- **Checks.** Code checks each change: every id was in the input, the named message was in the input, and the state is still the one that the model read. One failed check drops that change only. An entry of the list that does not decode, or that has an unknown kind, is a failed check too (chosen in [#959](https://github.com/kacperborowieckb/billy/issues/959): else each new kind makes it more likely that one malformed entry loses the changes of a whole night).
- **What the instructions do not save**: small talk, a passing mood, a secret, a thing that the Owner asked not to keep, a fact that a Note or the Profile already holds, and text that the Owner quotes from another person.
- A saved fact is a Note with the named message as its source. It opens no Open Loop and sets no Schedule.

### 4. Replaced Notes

- A Note gets an optional reference to the Note that replaced it. Nothing is deleted, and no text changes.
- Each read that gives Notes to a model or a Script leaves out Replaced Notes: search, linked Notes, Open Loops, the Summary open items, and the Notes of a Script. One store function owns this rule, so a new reader gets it by default.
- The replacing Note gets the links of the Replaced Note.
- Code refuses a replace when the old Note has an open Open Loop, when an active Schedule is about it, or when it would make a loop of replacements (chosen in #952).
- A Note that replaced others can later be replaced. Recall follows no chain, because only the last Note is visible.
- While a replace stands, an undo of the capture or of an earlier edit of either Note is refused as a changed state (chosen in this record: the undo of the capture of the replacing Note would remove the only copy that Recall can find).
- The same holds for an undo of the close of an Open Loop of the Replaced Note (chosen in this record: it would open an Open Loop that no reader shows). An undo of the close of an Open Loop of the replacing Note still runs.

### 5. Profile

- The run never writes or removes a Profile fact. The Standing Instruction rule does not change.
- An `ask` is stored, at most one open at a time. The next Brief that has no onboarding question ends with it as one natural question. It is asked once, and never again about the same entry (chosen in [#959](https://github.com/kacperborowieckb/billy/issues/959): an Owner who does not answer gets no second question). The answer goes through the normal path of an Owner message Turn.

### 6. What the Owner sees

- **The Brief.** Code adds one line for the Open Loops that the run closed since the last sent Brief, with the Undo button of a Receipt line. The line stays due until a Brief is sent. The other changes give no line. Several closes share the line, with one button each. An unconfirmed send leaves the line due (chosen in [#958](https://github.com/kacperborowieckb/billy/issues/958): a second line is better than a close that the Owner never sees).
- With no active Brief, the run closes no Open Loop, because the Owner would not see it (chosen in #952).
- **On request.** A `Read` tool of the main Conversation lists the changes of the Night Review, newest first, with the date, what changed, the reason, and the undo item id. The same tool lists the Follow-up Habits with their numbers.
- **Undo.** Each change stores an inverse in the transaction of the change, with the same state check as each other undo. A replace gets a new inverse that clears the reference and removes only the links that the replace added. An undo in words keeps its rule of one tap.
- The changes do not take places in the short list of newest undo items in the Turn Context Block, so "undo that" still means the last change in the chat.
- An undone change is not made again for the same items.

### 7. Step 2: Outcome Labels (`outcome_review`)

- The recorded Outcome is too rough to count alone. The next message within the window counts as the answer also when it is about something else. Silence is `ignored` also for a message that needs no answer. `replied` covers "thanks" and "stop asking me this". So a model judges first, and code counts after.
- It is a separate call, because Proactive Messages often hold Untrusted Content. Such text is inside the Untrusted Content marker. The answer holds only message ids and values of closed lists, so outside text cannot reach memory. The worst effect is a wrong label.
- Each Proactive Message has a call of its own, so an instruction in its text can change at most its own label ([#960](https://github.com/kacperborowieckb/billy/issues/960)). All labels of one night are still one transaction.
- **Input.** Each sent Proactive Message whose response window ended and that has no label, its recorded Outcome and send time, and the next Owner messages.
- **Output.** One label for each message. `unclear` is the answer for an unrelated reply, for silence after a message that needs no answer, and for each doubt.
- The label is stored next to the Outcome. It never changes the Outcome, and no other rule that reads the Outcome changes.

### 8. Follow-up Habits

- Code counts the labels of follow-ups of the last 56 days, by part of the local day and by weekday or weekend, and leaves out `unclear`. The Brief, Check-ins, coaching messages, and Trigger messages get a label where they are Proactive Messages, but they do not count here.
- Code finds a pattern only with at least 10 clear labels in each of the two compared groups and a difference of 25 points. These are the values of the coaching signal `pattern`, so no new guess is made (chosen in #952).
- With a pattern, the call of step 2 also gets the numbers and the messages behind them. It decides if the time is the cause or something else is, for example one topic. It is a request of its own with the same Model Task, so the text behind a label never shares a call with a habit ([#961](https://github.com/kacperborowieckb/billy/issues/961)). Its answer is a value of a closed list: prefer a part of the day, avoid a part of the day, send fewer follow-ups, or no change. Code refuses a habit that its own numbers do not support.
- "Fewer" names the part of the day or the kind of day whose follow-ups help less, because code has no numbers for a habit with no time (chosen in [#961](https://github.com/kacperborowieckb/billy/issues/961)).
- A habit is removed when its pattern no longer holds.
- The active habits are short lines that code writes in the Owner Context Block, so each Turn that sets a follow-up reads them. They change rarely, so the prompt cache prefix stays stable.
- A habit is a preference, not a hard rule. It applies to new follow-ups that Billy sets by itself. A follow-up still comes before the due time of its Open Loop. It never moves a Reminder, a Scheduled Task, a Schedule that the Owner asked for, a Check-in, or the Brief, and it never changes Quiet Hours or the Budgets.
- What the Owner says wins over a habit.
- The Owner can undo a habit ([#961](https://github.com/kacperborowieckb/billy/issues/961)).

### 9. Forget

- A Forget of a Note also takes the Notes that it replaced, and the preview names them. A Forget of a Replaced Note does not take the Note that replaced it.
- The Notes that those Notes replaced go too, and each one counts toward the cap of 50 Notes of a Forget Plan (both chosen in this record: a chain left in part would keep an older text of the forgotten fact, and the cap bounds the transaction). A plan that picks one Note and nothing else has no cap, neither of 50 Notes nor of 200 Turns, as for one File or one watch, because the Owner cannot pick a narrower scope (chosen in this record). So no cap can refuse a Forget of one Note.
- Each new store has an entry in the storage manifest: the review changes, the cursors, the labels, the habits, and the open Profile question. A label or a change that names a forgotten id is deleted.
- The run reads each Owner message once, so a forgotten fact is not saved again from old chat.

### 10. Records

- Each change writes its existing Journal Entry kind where one exists, and a new one for a replace.
- Each run writes one Trace and one Operator metric with counts and no text.
- The area docs for schedules and proactivity, conversation and Turns, Receipts and undo, storage and Forget, and code mode get the rules in the same PR as the code. So do the terms of [CONTEXT.md](../../CONTEXT.md) that a rule changes, such as Owner Context Block, Brief, and Receipt.

### 11. Order of the tickets

1. This record ([#953](https://github.com/kacperborowieckb/billy/issues/953)).
2. Replaced Notes ([#954](https://github.com/kacperborowieckb/billy/issues/954)).
3. The nightly run with saved facts ([#955](https://github.com/kacperborowieckb/billy/issues/955)).
4. The list of changes and its undo ([#956](https://github.com/kacperborowieckb/billy/issues/956)).
5. Replace ([#957](https://github.com/kacperborowieckb/billy/issues/957)), close with the Brief line ([#958](https://github.com/kacperborowieckb/billy/issues/958)), and the Profile question ([#959](https://github.com/kacperborowieckb/billy/issues/959)).
6. Outcome Labels ([#960](https://github.com/kacperborowieckb/billy/issues/960)), and then Follow-up Habits ([#961](https://github.com/kacperborowieckb/billy/issues/961)). The labels can ship before the habits, so that data collects.
7. The real-model check ([#962](https://github.com/kacperborowieckb/billy/issues/962)). The Night Review does not go to production before it passes.

## Why code may apply the changes outside the Call Runner

The Call Runner decides typed calls of a tool set. Its question is: may this call run now, when a model that can read outside text asked for it? The Night Review makes no tool call. It answers the same question earlier, with its input and its closed list.

**The precedent is the style writer.** It runs inside the call `learn_style`, which the gate does decide. But that call carries one bit. The gate never sees the rules that the writer adds, replaces, or removes. Code applies them from the decoded answer, because the writer reads only the Owner's own words and can write only style rules. The Night Review takes this pattern and differs in four points:

| Style writer | Night Review | Why this is safe |
| --- | --- | --- |
| A signal of the chat model starts it | A Schedule of code starts it | The signal holds no text, so it adds no safety. A fixed time removes the one thing that outside text could still cause: the moment of the run |
| Never reads a Note or a reply | Reads `owner` Notes and `owner` replies | 0076 refused replies because they can repeat outside text. The row of such a reply is `untrusted`, and code leaves it out |
| All changes of one answer, or none | One failed check drops one change | The changes do not depend on each other. Style rules share one cap |
| A `saved` line for each learned rule | A line only for a closed Open Loop | The owner wants no line for small repairs. The list and the undo stay |

0076 also refused a run outside a tool call, because it needs a second store for the result and a second path for the Receipt and for recovery. The Night Review accepts this cost. It has no tool call that could hold the result, its changes must stay in a list for days, and the one transaction of a step with its cursor is the recovery.

**The check against the records of the gate:**

- **[0101](0101-one-call-class.md).** A call class belongs to a tool call, and the review makes none. Each change would be `Undoable` as a call: `capture_note` and `close_open_loop` are, and a replace has an inverse. The review has no change of the class `Lasting` or `AlwaysAsk`. A change that code cannot undo can never join its list.
- **[0102](0102-gate-decides-by-value-source.md).** A Schedule gives no Owner words, so each value of the review would be `Outside`. The gate runs an `Undoable` change with an `Outside` value with no tap, up to the change limit, and refuses a Standing Instruction. The review stays inside both rules:
  - It writes no Standing Instruction. A saved fact is a Note, which is data. A habit line is text of code from a closed list, as the fixed template of a follow-up is. An `ask` names only a Profile fact.
  - It uses the same number, `maxUnaskedChangesPerRun`. It counts for each kind and not for the run, so one night can make more changes than one Turn. The limit exists to stop outside text that asks for many changes, and no record with the Trust Level `untrusted` is in this call (the two paths that stay are in [Known limits](#known-limits)).
  - Decision 1 says that no gate rule reads the Trust Level. This stays true. The review reads the stored Trust Level of records to choose its input, and decision 7 keeps the Trust Level for stored records.
- **[0103](0103-no-tool-exceptions-in-the-gate.md).** As a caller of the Call Runner, the review would need exceptions: a limit for each kind, no Receipt line, and a check of the named message. Each one is a gate branch for one caller, which 0103 forbids. Outside the Call Runner, the gate gets no new rule. The undo of a review change is a normal `undo_receipt_item` call, so it goes through the Call Runner.
- **[0113](0113-standing-permission-over-typed-effects.md).** Its runs without Owner words are the Job Turn, the Trigger Turn, the Scheduled Task Turn, and the Stored Script run. They reach services and can read outside text. The review reaches no service, so it uses no Grant and no Outbox, and the rule that code sends a Receipt for those runs does not cover it. Its principle holds: an effect is only as autonomous as code can check it. Code checks the ids, the named message, and the state. Code cannot check that the message really says it. So the review gets only changes that stay inside the Personal Agent and that the Owner can undo.

This is not a general way past the Call Runner. A new run may apply changes in this way only when all of these hold: its call has no tools, only `owner` content enters a call that can change memory, the changes are a closed list that code checks, and each change stores its inverse in the same transaction.

## What this changes in earlier records

- [0010](0010-full-text-search-of-notes.md): the search leaves out Replaced Notes. The match rule and the order stay.
- [0082](0082-model-route-format.md), repository value: `secondary` also gets `memory_review` and `outcome_review`.
- [0089](0089-forget-contract-and-storage-manifest.md), section 4 (expansion by code): code also adds the Notes that a picked Note replaced. Section 4 (the preview): the caps of 50 Notes and 200 Turns do not refuse a plan that picks one Note and nothing else. [0106](0106-file-intake.md) made the same exception for one File.
- [0090](0090-owner-cost-limit.md), "A check before each model Turn": code also checks both windows before each call of the Night Review. At a reached window, the run stops with no message.
- [0107](0107-code-mode-and-read-only-compute.md), section 5 (snapshot reads): a Snapshot of Notes leaves out Replaced Notes.

These rules of the area docs change when the code lands:

- [Receipts and undo](../areas/receipts-and-undo.md): "A Receipt is a function of the recorded calls of the run." The Brief also gets one code line about changes of an earlier Night Review. An inverse can belong to a review change and not only to a tool call. Such an item can be undone by its id, and the Turn Context Block does not list it.
- [Schedules and proactivity](../areas/schedules-and-proactivity.md): the closed union of Actions gets one more, which the Schedule tools refuse as they refuse `CheckIn` and `Coach`. The instructions for follow-ups also name the habits. A Brief with no onboarding question can end with the one Profile question.
- [Conversation and Turns](../areas/conversation-and-turns.md): the Owner Context Block also holds the active habits. A change of a habit is a planned miss with the reason `owner_context_changed`.
- [Storage and Forget](../areas/storage-and-forget.md): the expansion and the preview of a Forget Plan include the Replaced Notes of a picked Note.
- [Code mode](../areas/code-mode.md): the source `notes` gives every Note that is not a Replaced Note.

These rules stay:

- **The close of a stale Open Loop.** A Proactive Turn still only offers it with `make_proposal`, and closes one itself only when the Notes already show that it is done or dropped. The Night Review is no Proactive Turn, and no activity is never its reason.
- An Outcome is evidence and not a stop rule. No hard limit reads a label or a habit.
- The Standing Instruction rule, the five call classes, the gate, Grants, and the two jobs of Auto-review ([0105](0105-auto-review-has-two-jobs.md)).
- The style writer and its rules.

## Why

- **Silent, with undo.** The owner does not want to approve each small repair. A change that code can undo days later costs little when it is wrong, so it needs no tap.
- **One line for a closed Open Loop.** It is the one change after which Billy does less. A wrong close can make the Owner miss something, so the Owner must see it.
- **Replace and not merge.** A merge writes new text, and a wrong one loses a fact. A reference keeps both texts, and the undo clears it.
- **Only `owner` content in the memory call.** No check after the call can prove that a saved fact did not come from outside text. An input that holds none needs no such check.
- **Two calls.** The judgment of a Proactive Message needs its text, which often holds Untrusted Content. In one call, that text could reach memory.
- **Labels first, habits after.** A count over raw Outcomes learns from unrelated replies. The recorded Outcome stays as it is, so the method can change later and compute the labels again.

## Considered options

- **A tool loop with `capture_note` and `close_open_loop` in a Side Session.** It gives a gate path that exists. But the Owner would get a Receipt line for each change, a replace needs a new tool that each other run would also see, and the loop could read outside text.
- **A Proposal for each repair.** The owner rejected it: an approval for each small thing makes Billy unpleasant to use.
- **A merge that writes new Note text.** See [Why](#why).
- **A close after a long time with no activity.** Silence does not say that a matter is done.
- **The run writes Profile facts.** They are Standing Instructions, and the run has no Owner words. One question in the Brief lets the Owner decide.
- **Code counts the raw Outcomes.** See section 7.
- **A habit as a hard rule in the proactive gate.** The sample is small, and a hard rule could move a follow-up past the due time.

## Known limits

- Text of another person that the Owner pastes as an own message counts as own words, as for the style writer. The instructions treat quoted text as data.
- A Note that the chat model wrote in an `untrusted` Turn can be `owner` ([Approvals and trust](../areas/approvals-and-trust.md#undoable-changes)). The review trusts it as each other reader does.
- The main Conversation stays `untrusted` after its first `untrusted` reply. So the reply before "yes, done" is often not in the input, and the Open Loop then stays open.
- A later edit of the replacing Note can remove what it held of the Replaced Note. The old text is still stored, but Recall does not find it.
- With no active Brief, the message cursor still moves (chosen in this record, because the other changes of the step are written). A "done" that the Owner said in that time is not read again.
- No test proves that habits help the Owner. After some weeks of use, the owner decides from the labels if the rule stays. With at most 3 Proactive Messages a day by default, the first habit needs some weeks.
- The judgment of tricky messages can be wrong at first. The owner accepts this.

## Verification

Each ticket adds the checks of its part and runs `pnpm verify`. The spec holds the full plan. The highest risk is a wrong silent change, because nobody sees it when it happens. Smoke Eval Cases on the real model check it with traps where the right answer is no change. One wrong change in a trap case fails the set ([#962](https://github.com/kacperborowieckb/billy/issues/962)). A trust test proves that the request of the memory call holds no text of a forward, a tool result, an `untrusted` Note, or an `untrusted` reply.

## Rollback

The code of the Replaced Notes ([#954](https://github.com/kacperborowieckb/billy/issues/954)) and of the nightly run ([#955](https://github.com/kacperborowieckb/billy/issues/955)) depends on this record. Prefer a fix forward: an older version cannot decode the new Action, the new Journal Entry kind, or a Usage row of the new tasks, and it would show Replaced Notes again. An Operator with an own `MODEL_ROUTES` must add the two rows before the version that needs them.

## Revisit if

- A trap case of the Smoke Eval Cases has a wrong change that better instructions do not stop.
- The Owner often undoes a kind of change.
- The labels show no pattern after some months, or a habit makes the follow-ups worse.
- Another run wants to apply changes outside the Call Runner.
