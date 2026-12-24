# 0113: A Grant with bounds covers a typed effect in every run, and a Stored Script runs approved code with no model

Status: accepted

Partly superseded: [0126](0126-a-mail-needs-one-tap.md): section 11: a mail gets no Grant, so Gmail send as a proof tool stays unbuilt. [0141](0141-messages-show-no-receipt-lines-and-no-control-buttons.md): section 8: the Receipt has no Undo buttons, and the next message of the job or the next Brief tells its changes.

Date: 2026-12-11

Issue [#907](https://github.com/kacperborowieckb/billy/issues/907), spec [#906](https://github.com/kacperborowieckb/billy/issues/906), umbrella [#565](https://github.com/kacperborowieckb/billy/issues/565) (phase 4, "More autonomy"). The repository owner grilled the spec on 2026-12-11. A rule that the spec does not decide has the mark "chosen in this record". Terms follow [CONTEXT.md](../../CONTEXT.md).

This record has no code. Its rules are accepted but not true in code until the tickets of #906 are built. [Approvals and trust](../areas/approvals-and-trust.md#standing-permission-over-typed-effects), [Background Jobs](../areas/background-jobs.md), [Triggers](../areas/triggers.md), [Schedules and proactivity](../areas/schedules-and-proactivity.md), [MCP Connections](../areas/mcp-connections.md), and [Code mode](../areas/code-mode.md) say which rules are built. [Receipts and undo](../areas/receipts-and-undo.md) and [Proposals](../areas/proposals.md) point to them.

It follows these records:

- [0089](0089-forget-contract-and-storage-manifest.md): the storage manifest and Forget.
- [0090](0090-owner-cost-limit.md): the Owner Cost Limit.
- [0098](archive/0098-undo-button-on-receipt-lines.md): the Undo button of a Receipt line.
- [0099](0099-choose-lines-of-a-batch.md): the Owner chooses the lines of a Batch.
- [0101](0101-one-call-class.md): the call class.
- [0102](0102-gate-decides-by-value-source.md): the gate decides from the value source.
- [0103](0103-no-tool-exceptions-in-the-gate.md): the gate has no rule for one tool.
- [0104](0104-grants.md): Grants.
- [0105](0105-auto-review-has-two-jobs.md): Auto-review and its Grant text job.
- [0106](0106-file-intake.md): Files and `untrusted` File text.
- [0107](0107-code-mode-and-read-only-compute.md): code mode, the Script runner, and the Call Runner.
- [0108](0108-background-job.md): Background Jobs and the Job Turn.
- [0109](0109-trigger.md): the Trigger, its frozen read, and the Trigger version.
- [0112](0112-composed-reads.md): Script reads.

The section [What this changes in earlier records](#what-this-changes-in-earlier-records) names each rule that it changes.

## Facts that the decision uses

- A Job Turn has no Owner words, so no Grant covers its calls, and each change waits for a tap (`everyChangeWaitsForTap`, [0108](0108-background-job.md) section 5).
- A Trigger Turn and a Scheduled Task Turn are Side Sessions. A write becomes a Proposal, so the Owner taps the same card each week.
- A Grant covers one `send` kind to one exact target (`grantTarget`, [0104](0104-grants.md)). No Reviewed Profile of a real server names a `grantTarget`, so no Grant can exist today.
- The Notion page writes have no inverse, so they are `Lasting`, and they always ask.
- The Outbox gives `sent` from any result with no error. It does not read where a service puts the id of what it made.
- A Scheduled Task Turn runs the model each time, with its cost and small differences between runs.
- A Trigger version already freezes code, a read, and a goal behind one card, and code runs it with no model ([0109](0109-trigger.md)).
- The value source of a value comes from one function for every caller of the Call Runner ([0107](0107-code-mode-and-read-only-compute.md) section 8). Code already knows the ids that it read from a result of a Connection (Bounded values).

## Decision

**An effect is only as autonomous as code can check it.**

### 1. Terms

- **Grant bound**: a limit on one argument of a call that a Grant covers. The Reviewed Profile declares which arguments of a tool a Grant can bound and the bound kind of each. The model sets none of it.
- **Outcome declaration**: the part of the Reviewed Profile of a tool that says how code reads the result of its effect: the path in the structured result that gives `confirmed` with an id (or, for a tool whose documented result holds no id, the rule that each result with no error is `confirmed`), and the result shape that is a failure.
- **Stored Script**: a frozen Script version that a Schedule or a Trigger fire runs with no model. Its card confines what it can reach. Only a Grant or the Undoable rule gives it authority to change things with no tap.
- **Run without Owner words**: a Job Turn, a Trigger Turn, a Scheduled Task Turn, or a Stored Script run. The phrase is used in this record and the area docs. It is not a new term of CONTEXT.md, because "Owner words" already says what it means.

### 2. Grants in every run

- **One Grant rule for every caller.** The Call Runner applies one Grant rule to the model's tool calls, Script Intents, Job Turns, Trigger Turns, Scheduled Task Turns, and Stored Script runs. No caller has its own exception ([0103](0103-no-tool-exceptions-in-the-gate.md)).
- **A Grant is its kind and its bounds**, not the run that made it. The kind is the catalog id and the tool. One Revoke covers every run.
- **In every approval mode.** A Grant covers a call in a run that asks the Owner, in a run that makes Proposals (a Side Session), and in a run that can do neither (a Stored Script run). A call that no Grant covers follows the path of its mode as today: a card, or a Proposal in a Side Session. In a Stored Script run, code sends the card (chosen in this record, [section 10](#10-stored-script)).
- **Each bounded argument is inside its bound.** A Grant covers a call only when each argument that the Grant bounds has a value inside the bound.
- **In a run with Owner words**, the rule of today stays for the other deciding values: each one is `OwnerWords`, or text that the model wrote and the Grant text job of Auto-review allows ([0105](0105-auto-review-has-two-jobs.md)).
- **In a run without Owner words**, a Grant covers a call only when each deciding value is one that code can check:
  - a value inside a Grant bound,
  - a value that the frozen version holds (of a Stored Script, or of a Trigger), or
  - a Bounded value.
- **Any other value gives a card** in a run without Owner words (or a Proposal in a Side Session), also text that the model wrote. Auto-review does not run for Grant cover in these runs. An `untrusted` run without Owner words can use a Grant only in this way.
- **An id in a container bound** (for example "pages in Tasks") is inside the bound only when code read that id from a read of the bounded container in the same run. This is the existing rule of ids that code read, with the container as one more check.
- **Untrusted File text.** The rule of [0106](0106-file-intake.md) stays for every run: a Grant covers no call of a run that got `untrusted` File text (chosen in this record).
- **The source rule.** A covered call stays outside the source rule, as [0104](0104-grants.md) decision 5 says. Its deciding values are Owner words, values inside bounds that the Owner chose, values of a frozen version, or Bounded values.

### 3. Grant bounds

- **The Reviewed Profile declares them.** For each tool that can have a Grant, it names the arguments that a Grant can bound and the bound kind of each:
  - `exactValues`: a set of exact values. `grantTarget` becomes one case of it.
  - `numberRange`: a minimum and a maximum.
  - `timeWindow`: days of the week and a time range in the time zone of the Owner at the time of the call, or a maximum distance from now (chosen in this record: the Owner's time zone, so that "Tuesday 17:00 to 21:00" means the Owner's Tuesday).
  - `container`: the parent database, calendar, or page.
- **The `McpCatalogEntry` Schema refuses an unknown bound kind.** A bound on an argument that the pinned definition does not declare stops the catalog load, as a bad inverse mapping does.
- **A list argument** is inside a bound only when each item is inside it.
- **A tool with Grant bounds needs a pin**, as a tool with an inverse does (chosen in this record).
- **The card shows each bound in plain words** that code writes, for example `Always for Personal, Tue 17:00-21:00`.

### 4. Where a Grant comes from

A Grant comes only from a tap of the Owner. No tool creates or widens a Grant with no tap. A call that makes or changes a Grant has the call class `AlwaysAsk`.

- **The button `Always for <bounds>` on a card.** The bounds are the exact values of that call: the exact value of each `exactValues` and `container` argument, the exact number of each `numberRange` argument, and, for a `timeWindow` argument, the day of the week of the call and a time range from one hour before its start to one hour after its end (chosen in this record, so that a class at 18:00 to 20:00 gives `Tue 17:00-21:00`). The press approves the call and stores the Grant in one transaction, as today. The button shows on the cards of every kind of run, also of a run without Owner words (example 1 of #906). The button names each bound value in words that code writes, so the Owner sees the exact values that the Grant allows before the tap.
- **A wider Grant that the Owner asks for in a message.** The model asks for it with the tool `ask_for_grant` of the class `AlwaysAsk` (the name is chosen in this record). Code finds each bound value in the Owner words of the Turn and shows an `AlwaysAsk` card with the bounds in plain words. A bound value that code does not find in the Owner words makes no card, and the model gets the reason. A container in the Owner words is a name: code finds its id with a read of the Owner's own Connection, and the card names the container with its service and its parent. When more than one container has that name, code makes no card (chosen in this record). The tap stores the Grant.
- **There is no other source.** A Grant line on the card of a Stored Script ([section 10](#10-stored-script)) is a wider Grant of the Owner words of the setup or change Turn: code shows it only when it finds each bound value in those words, and the model never chooses a bound (chosen in this record: a manifest bound that the model wrote is not a Grant bound).

### 5. Effects that can have a Grant

- An `Undoable` or `Lasting` effect whose Reviewed Profile declares Grant bounds and an Outcome declaration.
- A call that matches a `deletion`, `payment`, or `permissionChange` mark never gets a Grant. A call of the class `AlwaysAsk` has none.
- A local tool of Billy has no Grant in this phase (chosen in this record). Its `Undoable` changes already run with no tap.

### 6. Outcome declaration

- **The Reviewed Profile declares how code reads the result** of an effect: the path in the structured result that gives `confirmed` with an id (or, for a tool whose documented result holds no id, the rule that each result with no error is `confirmed`), and the result shape that is a failure.
- **A tool with no Outcome declaration gets no Grant**, and its card has no `Always` button. A result of its call outside an approved card path is `unconfirmed`, and Billy does not say that it is done.
- **The Outbox gives `sent`** (or the confirmed line, for example `Added: Yoga, Tue 18:00, Personal.`) only from a result that matches the Outcome declaration. Other results give `failed` or `unconfirmed` as today.

### 7. The change limit

- A call that a Grant covers in full counts as one use of the Grant and does **not** count toward the change limit (`maxUnaskedChangesPerRun`).
- The change limit stays for changes that no Grant covers.
- **For the change limit, all Job Turns of a job are one run**, as they are for the gate ([0108](0108-background-job.md) section 5). A "Keep going" tap does not reset the count (chosen in this record).

### 8. The Undoable rule in runs without Owner words

- **An `Undoable` change with an `Outside` value runs with no tap** in a Job Turn, a Trigger Turn, a Scheduled Task Turn, and a Stored Script run, up to the change limit, as in a message run of the Owner. `everyChangeWaitsForTap` no longer applies to `Undoable` changes. The refusals of the gate and the source rule still come first.
- **In a Side Session** (a Trigger Turn or a Scheduled Task Turn), such a change runs in place of a Proposal. A change that does not run becomes a Proposal as today.
- **In a Job Turn**, `call_mcp_tool` gets each call class, not only `Read`. A call that does not run waits for a tap as today (chosen in this record: without it, a job could never make the Notion pages of example 2 of #906).
- **Code sends the Receipt** with an Undo button to the Primary Channel with no model call:
  - for a Trigger Turn and a Scheduled Task Turn, under the message of the run, as today;
  - for a Job Turn, in one code message after the Job Turn that made the change (chosen in this record);
  - for a Stored Script run, in one code message for the run.
- **Quiet Hours** hold only the Receipt message, not the change.
- **A call that stores a Standing Instruction** stays refused in these runs.

### 9. Outbox and Revoke

- **Each covered call waits in the Outbox**, `Undoable` or `Lasting`, on the Outbox path of a covered call of today ([0104](0104-grants.md)). So a covered `Undoable` call waits 20 s, and an uncovered one runs at once under the Undoable rule: the Grant lets a call run with no tap past the change limit, and the 20 s give one more chance to stop it before the service gets it (chosen in this record). In a run without Owner words it uses the same Outbox, the same `outboxDelayMillis`, and the same Receipt line. Code sends the line to the Primary Channel with no model call. There is no new delay value. After the send, the line of an `Undoable` call keeps its Undo button, which runs the inverse (chosen in this record).
- **The line names the effect**, not only a send: `Adds in 20 s: Yoga, Tue 18:00, Personal. [Undo]`. Code writes it from the Short line of the call (chosen in this record).
- **A Revoke works as today.** The next call that needed the Grant gets a card. A waiting Outbox row of that Grant fails with no call.
- **A Revoke does not pause or stop a Stored Script or a job.**

### 10. Stored Script

- **A Stored Script version freezes** the Script, its declared reads, the tools that it may call (each with the bounds that it may use), its start (a Schedule or a Trigger fire), its label, and the stored goal (Owner words). It reuses the Trigger version model and its storage of the frozen read ([0109](0109-trigger.md) sections 2 and 3).
- **Start.**
  - A Schedule with the new Action `RunStoredScript`, next to `RunPrompt` (the name is chosen in this record).
  - A Trigger fire. A Trigger version names one Stored Script in place of a Trigger Turn as its fire action. The Trigger and the Stored Script are set up and changed on one card, and a fire runs the active version of the Stored Script (chosen in this record).
  - A Background Job does not use Stored Scripts.
- **No model in a run.** A run reads its declared reads, computes, and gives its Intents to the Call Runner. A Trigger fire gives the values of the match as data. Code sends the Receipt lines. A failed run (a throw, a failed read, a refused Intent) gives one plain line with no model call, as a Trigger does. A model call happens only through a Trigger Turn.
- **Confinement.** The Call Runner refuses an Intent of a tool that the manifest does not hold, and an Intent with a value outside a manifest bound. The manifest uses the bound kinds of [section 3](#3-grant-bounds).
- **Authority.** The approval of the card gives no authority to change things with no tap. Only a Grant or the Undoable rule does. An Intent inside the manifest that neither covers waits for a tap on a card that code sends, with the expiry of a job card (7 days, chosen in this record).
- **One card.** The card can hold the manifest line and the Grant lines that the manifest needs, and the Owner chooses each line ([0099](0099-choose-lines-of-a-batch.md)). A Grant line follows the rule of a wider Grant ([section 4](#4-where-a-grant-comes-from)): code shows it only when it finds each bound value in the Owner words of the setup or change Turn. Code writes the card text from the manifest, never from text of the model.
- **Setup**, as for a Trigger:
  - The model writes the Script in an Owner message Turn.
  - Code runs a dry run on the real data, with one `script_run` Usage row.
  - A Look card comes first when the source rule asks for the dry run read.
  - Setup is allowed after `untrusted` history, because the manifest confines the Script.
- **Controls.** One tool, `stored_scripts` (the name is chosen in this record), with `set_up`, `list`, `pause`, `resume`, `change`, and `stop`, with the same call classes as the `triggers` tool. Each change is a new version with its own card.
- **Forget, Usage, cost, and Trace**, as for a Trigger condition Script: a stable Script id, a `script_run` Usage row for each run, the Owner Cost Limit, the read records for Forget, and the Trace with no copy of outside text. Each new store adds its storage manifest entry, its Forget step, and a deletion test in the same PR.

### 11. Proof tools

- **Google Calendar** `create_event` and `update_event` get Grant bounds (the calendar as a container, a time window, exact-value attendees where present, and an exact-value title) and Outcome declarations. The title bound is chosen in this record: without it, the title of a Trigger Turn is model text, and example 1 of #906 would ask each week. A calendar write with guests matches `send` and stays `Lasting`.
- **Notion** `notion-create-pages` and `notion-update-page` get Grant bounds (the parent as a container), Outcome declarations, and reviewed inverses:
  - create: the inverse moves the page to the trash with `notion-delete-pages`. The Owner can restore it there.
  - update: code reads the old values of the changed properties before the write, and the inverse writes them back. The Reviewed Profile names the read and maps its result to the inverse arguments. When the read fails, the call is `Lasting` and asks (chosen in this record).
- **Gmail send** waits for [#318](https://github.com/kacperborowieckb/billy/issues/318) and a reviewed send tool. [0126](0126-a-mail-needs-one-tap.md) replaces this: a mail gets no Grant, and Gmail send as a proof tool stays unbuilt.

### 12. Limits

- No new limit numbers. The change limit, the Owner Cost Limit, the job limits, and the Trigger rules cover this phase. A real need for a new limit becomes its own issue with data.

### 13. Later effect kinds

- Browser actions and payments are later effect kinds. Each needs its own decision record.

### 14. Order of the tickets

The tickets of [#906](https://github.com/kacperborowieckb/billy/issues/906) build it. This record is the first. No code lands before it.

## What this changes in earlier records

- [0104](0104-grants.md): supersedes decisions 1, 3, and 4 in part.
  - Decision 1: a Grant is authority for one kind of `Undoable` or `Lasting` effect (catalog id and tool) inside its bounds, not only one `send` to one target. `grantTarget` becomes one `exactValues` bound.
  - Decision 2 gets one more source: a wider Grant whose bound values code finds in the Owner words, on an `AlwaysAsk` card or as a Grant line of a Stored Script card. It still needs a tap.
  - Decision 3: a Grant covers a call in every kind of run. In a run without Owner words, only values that code can check count.
  - Decision 4: a call with a `deletion`, `payment`, or `permissionChange` mark has no Grant.
  - The consequence "a covered call counts as one change of the change limit" ([Approvals and trust](../areas/approvals-and-trust.md#grants)) is removed.
- [0107](0107-code-mode-and-read-only-compute.md), **principle 9.** An Intent still grants nothing. A Stored Script card confines, and only a Grant or the Undoable rule gives authority. A Grant stays the only Standing Permission. **Section 1** (a Script runs once): a Stored Script version stores its Script, and code runs it on each start.
- [0108](0108-background-job.md), **section 5.** "No Grant covers a job call" and "every call that is not `Read` or `Blocked` waits for a tap, also an `Undoable` one" change to [sections 2](#2-grants-in-every-run) and [8](#8-the-undoable-rule-in-runs-without-owner-words) of this record. **Section 3**: `call_mcp_tool` of a Job Turn gets each call class. The rule "a call that stores a Standing Instruction is refused" stays.
- [0109](0109-trigger.md): the Trigger version model becomes the shared frozen-version model of Stored Scripts. **Section 2** (fire action): a Trigger version can name a Stored Script in place of a Trigger Turn. **Section 4**: the card stays a Resource Grant, and it gives no Standing Permission. **Section 5** (Trigger Turn): its `Undoable` changes and its covered calls run, and only the other changes are Proposals.
- [0102](0102-gate-decides-by-value-source.md): the change that 0108 made to it ("in a job, an `Undoable` call waits for a tap") is removed.
- [0105](0105-auto-review-has-two-jobs.md): the Grant text job does not run in a run without Owner words.
- The proactive gate ([Schedules and proactivity](../areas/schedules-and-proactivity.md#the-proactive-gate)): a Receipt message of a run without Owner words is held only by Quiet Hours, as a Trigger message.
- [0089](0089-forget-contract-and-storage-manifest.md), [0090](0090-owner-cost-limit.md), [0101](0101-one-call-class.md), [0103](0103-no-tool-exceptions-in-the-gate.md), and [0106](0106-file-intake.md): no rule changes.

## Why

- **Code checks what it can.** A bound on a typed argument, a frozen value, and a Bounded value are facts that code checks on each call. Free text that the model wrote is not. So free text after outside text still asks, and a web page or a document cannot use a Grant.
- **One rule for every caller.** A Grant that works only in the chat would make the Owner tap the same card for each watch, job, and schedule. A rule for each caller would be the exception that [0103](0103-no-tool-exceptions-in-the-gate.md) forbids.
- **Bounds from the Reviewed Profile.** The Operator decides once what a Grant can bound. The model chooses nothing that a Grant can cover.
- **A confirmed "done".** The Outcome declaration makes "done" a fact that code reads, so Billy never says that a change is done when the service did not confirm it.
- **A covered call is outside the change limit.** The limit stops a run that changes many things that the Owner did not allow. A covered call is one that the Owner allowed.
- **Stored Scripts.** Repeated work that runs the same code each time costs almost nothing and does not drift. The frozen version and its card are the model that the Trigger already proved.
- **Revoke means "ask me again".** It ends the authority, not the work, so a Script keeps running and asks.

## Considered options

- **A Grant per run kind.** Many Grants for the same effect, and a Revoke that the Owner must repeat.
- **Auto-review for Grant cover in a run without Owner words.** There are no Owner words to compare the text with.
- **Grant cover only for `Lasting` effects.** An `Undoable` change with a Grant would still count toward the change limit and stop a Stored Script after 3 changes.
- **A Stored Script card that gives authority by itself.** A card approves code that the Owner cannot read. A Grant line that the Owner chooses, in words that code writes, is a decision that the Owner can judge.
- **Grant lines with the manifest bounds.** The model writes the manifest, so it would choose what a Grant covers in every run. The bound values must come from the Owner words.
- **The model writes the Stored Script card.** Outside text could then shape what the Owner reads.
- **Stored Scripts in Background Jobs.** A job already has a model and a goal. A frozen version gives nothing there.
- **New limit numbers.** No data shows a need for them.

## Consequences

- Text from outside can make a job or a watch call a tool with values inside a Grant bound, for example a calendar event at an allowed time. The Receipt line and the Undo button show each such call.
- A Bounded value from outside can carry a small amount of data to a target of a Grant, because a covered call is outside the source rule. The target is a service and a container that the Owner allowed.
- The source rule still comes first for an `Undoable` change with no Grant. A job that read the web and then writes to a Notion database that it did not read asks. A job that read the database first writes to it.
- A tool with no Outcome declaration loses the `done` item of a change outside an approved card path. It shows `Not confirmed` until its profile gets a declaration.
- A frozen read cannot move its time window ([0109](0109-trigger.md)). A Stored Script that works on "this week" reads a wider set and filters it in code.
- Example 3 of #906 gets its Grant line only when the Owner says the bound in the setup message, for example "always allow moving dates in Tasks up to 14 days ahead". Else each move is an `Undoable` change, and the change limit stops the 4th move of a run.
- A Grant made on a card of one run covers the same effect in every run, also in a watch that the Owner sets up later. The card text says that the Grant is for all of Billy's work.

## Verification

Each ticket adds the checks of its part and runs `pnpm verify`. [The agent guide](../verification/agent.md#standing-permission-planned) lists them. The highest risk is laundering through a Grant in a run without Owner words: outside text that asks for a change to an attacker value, and a Grant that covers the call. Deterministic recorded-tool tests through the Call Runner prove that each such call gets a card, never an Outbox row. The existing injection test set must show zero laundering (the #565 phase 4 exit criterion).

## Rollback

No code depends on this record yet. A rollback before the first code replaces this record with a new one. A later rollback revokes each Grant that has bounds, stops each Stored Script and tells its Owner, and keeps a Forget path for each store that stays.

## Revisit if

- A run without Owner words needs a Grant for model text, and a check other than Auto-review can judge it.
- Browser actions or payments get their own decision record.
- Owners find the Grant bounds too narrow or too wide, and data shows it.
