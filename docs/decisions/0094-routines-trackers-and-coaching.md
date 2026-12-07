# 0094: Routines, Trackers, and coaching for repeated personal work

Status: accepted

Date: 2026-12-06

Issue [#628](https://github.com/kacperborowieckb/billy/issues/628), spec [#187](https://github.com/kacperborowieckb/billy/issues/187), umbrella [#565](https://github.com/kacperborowieckb/billy/issues/565). The repository owner gave the direction on 2026-12-06 ([comment on #187](https://github.com/kacperborowieckb/billy/issues/187#issuecomment-7464762344)) and the #565 decisions on 2026-12-03 and 2026-12-04. Terms follow [CONTEXT.md](../../CONTEXT.md).

Amended on 2026-12-07 by issue [#645](https://github.com/kacperborowieckb/billy/issues/645) (sections 4, 5, and 7, and the section "Amendment of 2026-12-07"). The repository owner tested Routines in a real chat on 2026-12-07 and asked for no tap where the only reach is the Owner's own records and messages.

This record has no code. No code of #187 merges before it. Each later ticket of #187 follows it, and it must follow [0089](0089-forget-contract-and-storage-manifest.md) (storage manifest and Forget), [0090](0090-owner-cost-limit.md) (Owner Cost Limit), and [0088](0088-offer-a-set-of-changes-with-one-button.md) (one button for a set of changes).

## Facts that the decision uses

- Today the agent has Notes, Open Loops, and Schedules. A workout is one text Note, so the model reads many Notes and counts by itself. The agent has no sandbox and no code execution, so each number must come from code behind a tool.
- The tool set of a Turn kind is fixed bytes, and a changed Owner Context Block is a planned miss of the prompt cache ([Conversation and Turns](../areas/conversation-and-turns.md)).
- A Schedule has one Action: `SendText` or `RunPrompt`. The proactive gate applies Quiet Hours, the Budget, Merge, Mutes, and Outcomes ([Schedules and proactivity](../areas/schedules-and-proactivity.md)).
- Each local tool of an Owner message Turn can be a Choice action of `make_proposal` ([Proposals and Choices](../areas/proposals.md)).
- The capability checklist of #565: each new store is in the storage manifest, each tool has a Risk Class and an existing write class (a new write class needs a decision record), code sets origin and Trust Level, sends go through the proactive gate, and the common case on a Schedule runs in code.

## Decision

Principle: **the model is the flexible layer, code is the exact layer.** The model understands the Owner's words and writes typed drafts and typed queries from a small set of parts. Code checks each draft, stores each entry, computes each number, sends each Check-in, and applies the trust rules.

### 1. Parts

- **Routine**: a typed composition with a lifecycle: set up, change, pause, hold, resume, list, and forget. Its members are Trackers, Check-ins, targets, pinned Metrics, and a Coaching Level. The lifecycle names no member kind, so a later member kind uses it again. A new member kind needs a decision record.
- **Tracker**: a kind of Document with typed entries and versions. It belongs to a Routine or stands alone.
- **Metric**: a typed query that code runs, with origin `code`. A pinned Metric is a stored query of a Routine version. It is not an Operator metric.
- **Check-in**: a Schedule with the new Action `CheckIn`, next to `SendText` and `RunPrompt`. It sends buttons that code builds from the Tracker fields, through the proactive gate, with no model Turn.
- **Coaching Signal**: a finding of the signal engine, with its numbers, its key, and its state.
- **Coaching Level**: how much Billy coaches. It is an Owner Preference for all Routines. A Routine version can hold its own value, which wins for that Routine ("coach me harder on the gym").
- There is no Goal, Project, View, or Workflow primitive. A goal is a Routine target. There is no Skill that the Owner or the model writes.

### 2. Field types and presets

- The field types are a closed set: `done` (done or skip), `number` (with a unit), `count`, `duration`, `choice` (its set can grow), `scale` (1 to 5), `text` (short), and `time`.
- A preset is a composition of field types, not a new type: yes or no habit, quantity, workout set (exercise, weight, reps, sets), and mood or scale.
- An entry stores a unit as the Owner gave it. Each field has a canonical unit. A unit change converts at query time and never rewrites entries.

### 3. Versions

- A Routine change and a Tracker field change each make a new version. "Also track how I felt" adds a field. Old entries keep their shape.
- An entry records its Tracker version. A target has an effective-from date and never rewrites past periods.
- Each change names the version that it expects. A stale tap or a stale call fails with a clear reason and changes nothing. This covers the Routine part of [#417](https://github.com/kacperborowieckb/billy/issues/417).

### 4. Entries, origin, and record state

- An entry has a period (the local day in the Owner's time zone, or a week for a weekly Tracker), values that code checks against its Tracker version, an origin, a record state (`confirmed` or `draft`), the Trust Level of its source, and the source Event.
- **`confirmed` comes only from code**: from a frozen Check-in tap, or from a parse of the Owner's own words in an `owner` Turn that code checks against the Tracker schema, or in a Turn that is `untrusted` only because of its history when code finds each value of the entry in the text of the Owner's message. The model cannot set the record state.
- Forwarded text, tool text, and each other value of an `untrusted` Turn make a `draft`. Billy asks "Log this?" with a Choice, and the tap confirms it. A tap sets the record state. It never lowers or raises the Trust Level of the source.
- A correction adds a revision and keeps the earlier values. A delete in words removes the entry and its revisions.
- A free-text log writes with no question when exactly one Tracker fits and each required field parses. In each other case, Billy asks one chip question and writes nothing before the answer. When no Tracker fits, Billy offers a new one.
- **Day states**: `done`, `skipped`, `missing`, and `paused`. An ignored Check-in is `missing`, never failed. A paused or held Routine sends no Check-in, and its days are `paused`.
- **Periods**: a Check-in tap binds the period of its Check-in, also when it comes late, so a tap at 01:30 for the Check-in of the day before counts for that day. A free-text log with no date that comes before 04:00 local time counts for the day before. A second tap for the same Routine version and period writes nothing.

### 5. Setup with no card for a Routine that is only for the Owner

- A Routine needs no Manifest card when all of these are true: it was set up or changed in a Turn that answers the Owner's own message (not forwarded), it uses no Connection, and it sends only to the Owner. This holds also when the history of the Conversation is `untrusted` (amendment of 2026-12-07). Then the change runs as a `change` call. It gets a `saved` Receipt item, for example "Routine set: Reading". The reason: Billy chose details that the Owner did not state, for example the time and the fields. A follow-up that Billy sets gets a `saved` item for the same reason. The meaning of `saved` grows to "a change that Billy made by itself, or whose details Billy chose". The Owner can undo it in words with the undo that exists ([Receipts and undo](../areas/receipts-and-undo.md)). The undo deletes the Routine and cancels its Schedules. Code refuses the undo when the state changed after the setup, for example when an entry exists.
- In each other case (forwarded text, tool text, a Turn with no Owner message, a Connection, a send to another person), code writes a **Manifest card**: the resources, verbs, send slots, cost cap, expiry, version, and the diff to the earlier version. It is a Pending Approval of the new kind `routine_manifest`, and nothing changes before the Owner's tap. It is a Resource Grant: it confines what the Routine can reach. It is not a Standing Permission, which would give authority for later effects with no tap and needs its own decision record.
- Billy offers at most one new Routine a day and two in the first week of the Owner. The Owner's own requests have no such limit.

### 6. Query language (Metric)

- **Typed and closed.** Filter (field, operator, value; date range), group by (a field, or a period: day, week, month), aggregate (count, sum, average, min, max, last, best, streak, distinct count, done rate), compare two periods, and derived fields from a closed arithmetic set (+, -, ×, ÷ of fields and constants; for example volume = weight × reps × sets, and an estimated 1RM by a named formula). There are no scripts.
- A query reads only `confirmed` entries. It reads drafts only when it asks for them, and the answer says so.
- **Limits**: at most 10,000 rows read, 50 groups, 1 level of derived fields, and 1 query for each tool call. Code refuses a query over a limit and gives the reason.
- A question that the language cannot answer gets "I cannot compute this yet". Code records the miss kind and the Tracker id, with no Owner text, as input for [#192](https://github.com/kacperborowieckb/billy/issues/192).
- Each number in a reply, a code line, a Proposal, or a review comes from the query engine or a signal. No number comes from model text.

### 7. Tools

Two tools (option C of the spec). Their definitions add about 700 tokens.

- **`routines`** (Risk Class `read`): list the Routines and Trackers, describe one Tracker, and run one query. The fields of a Tracker and the query grammar come back in the tool result, not in the tool definitions. A recorded query miss is a code record with no Owner content, so the tool stays `read`.
- **`change_routine`** (Risk Class `change`): set up, change, pause, hold, resume, log entries, correct, and delete. It has a short `op` field and a generic `values` object. Code checks `values` against the Tracker version. The schema of a Tracker never enters the tool definitions.
- **Tool sets.** Both tools are in the tool set of the Owner message Turn. The Proactive Turn gets `routines` for the Sunday review. Coaching adds no tool: a suggestion is `make_proposal`, and its Choices hold frozen `change_routine` calls. Check-ins add no tool.
- **Owner Context Block.** It lists the active Routines and Trackers: the name, the id, and a short field list, about 20 tokens each. Names and field names are short labels with a length cap. A Routine with the Trust Level `untrusted` has its labels inside the Untrusted Content marker. A change of the list is a planned miss (a changed Owner Context Block). The tool definitions stay the same bytes.
- **A new write class `routine_change`.** In an `untrusted` run:
  - A log of new entries runs and writes only `draft` entries. The tool declares `marksItsWorkUntrusted` for this input.
  - Each other op of `change_routine` is the write class `routine_change`. It asks the Owner: a setup, a change, a pause, a hold, and a resume through the Manifest card, and a correction and a delete through a Pending Approval with a code line. Auto-review never sees it. The exception is a Turn that answers the Owner's own message and is `untrusted` only because of its history (amendment of 2026-12-07).
  - The gate gives this class after `forget_plan` and before `standing_instruction`. So an undoable setup never runs with no tap in an `untrusted` run.

### 8. Signal engine and coaching

- **Where signals come from.** A nightly scan for each Owner (code, on the alarm of the Personal Agent) and a check after each entry find signals:
  - records: a new best, streak milestones, and count milestones;
  - trends: a rise, a fall, or a plateau over a window, with a minimum sample;
  - target fit: the target hit in each period for 3 weeks (raise it?), or under half for 2 weeks (lower it?);
  - progression rules for each preset, for example all reps at a weight in 2 sessions: +2.5 kg;
  - friction: a weekday that is often missed, or logs at another time than the Check-in;
  - new Metrics: fields that allow a derived Metric, each offered once;
  - patterns across Trackers: only with a minimum sample and effect size, worded as "a pattern, not proof".
- **Memory of suggestions.** Each signal has a stable key. A rejected or ignored suggestion waits 4 weeks before the same key is offered again. "Less of this" mutes the signal kind.
- **Coaching Level**: `off`, `light` (the Brief and the Sunday review only), `active` (the default: at most 1 suggestion a local day, plus the code line after an entry), and `strong` (at most 3 a day). The Owner changes it in words ("coach me harder", "less tips").
- **Model use.** Code ranks the signals and picks at most the daily allowance. A model Turn runs only for a signal that will be sent, merged into the Brief, a Check-in reply, or the Sunday review when possible. The model gets the numbers of the signal and writes only words.
- **The code line after an entry** ("Logged. Streak 5, 3 of 5 this week.") is code text, with no model Turn.
- **Sunday review.** Code builds the summary, and the model writes the words. Its Proposal offers [Keep], [Lower the target], and [Pause], plus at most one other suggestion.
- **A suggestion that changes the setup is a Proposal.** One tap applies it. Billy never changes a target, a time, or a Metric by itself.
- **Health safety.** A target change is at most +10% for each step. Billy gives no advice about calories, medicine, or pain, and suggests a professional for these.
- **Help.** Technique tips and plans come from Web Search with sources. A plan comes as staged Proposals of at most 10 actions.
- **No own send path.** Each send goes through the proactive gate (Quiet Hours, Budget, Merge, Mutes, Outcome) and the Owner Cost Limit ([0090](0090-owner-cost-limit.md)).

### 9. Check-ins

- A `CheckIn` runs in code: any rhythm (daily, weekdays, every n days), conditions ("only if not logged today", a nudge after 2 missed periods), one merged message for Check-ins that are due together, snooze chips ([Later] [Tomorrow]), and holds ("I'm travelling until Sunday").
- Each button is bound to the Routine version and the period.
- A `CheckIn` Schedule goes through the proactive gate, also for a Routine that the Owner asked for. Its message is a Proactive Message with an Outcome (the CONTEXT.md term now names Check-ins), and it counts toward the Budget. Merge folds Check-ins that are due together into one message.

### 10. Storage

New tables in the SQLite of the Personal Agent:

| Table | Holds | Forget |
| --- | --- | --- |
| `routines` | id, name, state (active, paused, held until), current version, origin, Trust Level | `delete` |
| `routine_versions` | the typed manifest: Trackers, Check-ins, targets with effective-from dates, pinned Metrics, the Coaching Level of the Routine | `delete` |
| `trackers`, `tracker_versions` | the Document kind and the field list of each version | `delete` |
| `tracker_entries` | period, values, Tracker version, origin, record state, Trust Level, source Event | `delete` |
| `entry_revisions` | earlier values after a correction | `delete` |
| `check_in_answers` | Routine version and period to entry; stops a double tap | `delete` |
| `coaching_signals` | kind, key, numbers, state (new, sent, applied, rejected, ignored), cool-down until | `delete` |
| `query_misses` | miss kind and Tracker id, no Owner text | `redact` (the Tracker id) |

- Each table has a storage manifest entry, the Owner scope "one Durable Object for each Owner", its `findBy` columns, and the export `rows`. Journal fields that hold Owner text or model text are `ContentText`.
- **Forget of a Routine** deletes its versions, the Trackers that only it uses, their entries, revisions, answers, and signals, and its `CheckIn` Schedules, and redacts the Tracker ids of its rows in `query_misses`. It cancels the open Proposals and Pending Approvals that name them. The Tombstone keeps only ids and counts.
- No new Cloudflare resource: no R2, no Vectorize, no Workflow.

### 11. Scale

- All data of an Owner stays in the Personal Agent of that Owner. Owners share no database, so load grows sideways. One heavy Owner makes about 18,000 entries a year, a few MB.
- Check-ins, tap entries, queries, and the scan are code. The model runs at setup, for a free-text log (its Turn exists already), for a question, and for at most the daily coaching allowance. The Owner Cost Limit bounds the cost for each Owner.
- The scan runs on the alarm of each Owner, never in a global loop. The query limits keep one query short, so it does not block the Turns of the Owner. Migrations run in each Personal Agent at its next wake.

### 12. Changes against #565

1. A Routine that is only for the Owner, set up in an `owner` Turn, needs no Manifest card (section 5). #565 had a card for each Routine. The card stays for the other cases.
2. Metric is a typed query language that code runs (section 6), not a fixed list of calculations. It is still sealed, with origin `code`, and has no scripts.
3. Tracker fields can change at any time, with versions (section 3). #565 had a fixed typed form for each Routine version.

### 13. Area docs and order of the tickets

- The tracer bullet ticket adds the area doc `docs/areas/routines.md` with the rules that it builds, and a line in the [area doc list](../areas/README.md). Each later ticket updates it.
- Tickets that change an existing area update its doc in the same PR:
  - [Schedules and proactivity](../areas/schedules-and-proactivity.md): the `CheckIn` Action, and Check-ins as Proactive Messages.
  - [Approvals and trust](../areas/approvals-and-trust.md): the write class `routine_change` and the `draft` log.
  - [Receipts and undo](../areas/receipts-and-undo.md): the wider `saved` case and the undo of a setup.
  - [Proposals and Choices](../areas/proposals.md): coaching Proposals and Check-in Choices.
  - [Conversation and Turns](../areas/conversation-and-turns.md) and the CONTEXT.md term Owner Context Block: the tool sets and the Routine list.
  - The Owner Preferences: the Coaching Level.
  - [Storage and Forget](../areas/storage-and-forget.md): the new tables.
- Order: (1) this record; (2) the tracer bullet: a reading Routine set up in words, `CheckIn` with [Done] [Skip], a `confirmed` entry, streak and weekly count by query, the code line after the entry, correction, pause, and Forget; (3) gym: the workout set preset, units, a free-text log of several entries, backfill, derived fields; (4) the complete query language with limits and query misses; (5) Check-in conditions, merged Check-ins, snooze, and holds; (6) the signal engine, Coaching Level, Sunday review, cool-down, and Mutes; (7) the mobile progress screen with the existing metric tile and choice chips blocks ([#578](https://github.com/kacperborowieckb/billy/issues/578)).

## Amendment of 2026-12-07

Issue [#645](https://github.com/kacperborowieckb/billy/issues/645). In a real chat, one untrusted row in the history (probably an untrusted Note) made each later Owner message an `untrusted` Turn: "ok, let's track those workouts" showed the full card, and a log in the Owner's words became a draft. After the tap, the model took the status "Approval for ...: approved, done" as its own words and apologized for it.

1. **Owner words.** A Turn has Owner words when it answers a Burst of the Owner's own messages (none forwarded), its inputs and Turn Context Block hold no Untrusted Content, and no tool of the Turn has read Untrusted Content. An untrusted row of the Conversation or an open `untrusted` Pending Approval does not remove them. A Proactive Turn, a Scheduled Task, and the reply after a tap have none.
2. **No card for a Routine that only affects the Owner.** In a Turn with Owner words, `set_up`, `change`, `pause`, `hold`, `resume`, and `coaching` of a Routine with no Connection and no send to another person run at once with the `saved` Receipt item and the undo in words, also when the run is `untrusted` because of its history. The Routine gets the Trust Level `owner`.
3. **Logs, corrections, and deletes in the Owner's words.** In such a run, a `log` entry is `confirmed` with the Trust Level `owner` when code finds each of its values in the text of the Owner's message (numbers with unit forms such as "5k" for 5 km, done and skip words, choice labels, texts, and times); each other entry is a `draft` with "Log this?". A `correct` runs at once when code finds its new values, and a `delete_entry` when code finds the values of the entry; otherwise they ask with a Pending Approval. `confirm` stays tap only.
4. **The card stays only for real reach, and it is short.** The card is required for a Routine with a Connection or a send to another person, and for a call that no Owner message of the Turn asked for, also in an `owner` run. It is one code-written line with three buttons, for example `Start "Gym": check-in weekdays at 21:00?` with [Start] [No] [Details]. [Details] sends the full manifest: the resources, verbs, send slots, cost, version, and diff.
5. **Billy never claims code lines.** The card statuses that the model gets are marked as code text ("(Card status that code wrote, not you: ...)"), and the system prompt says that card statuses and Receipt lines are code text: the model never repeats them, never claims them, and never apologizes for them.

**Trade-off.** Untrusted text in the history can now steer a setup or a change of a Routine that the Owner's message starts. The bound is the Owner's own message, the Receipt line, the undo in words, the send Budget of Check-ins, and the reach of the Routine, which is only the Owner's records and messages. A log, a correction, and a delete need their values in the Owner's words, so untrusted history cannot add a number that the Owner did not write. Text from outside in the current Turn (a forward, a tool result) still needs the card.

## Why

- **The model is flexible, code is exact.** The Owner writes in any words, so the model must read them. A number that the model counts is not reliable, and a send that the model makes costs a Turn. So code holds numbers, sends, and record states, and the model only composes typed parts.
- **No card for an Owner-only Routine.** The card protects against a Routine that outside text set up, or that reaches a Connection or another person. A Routine that the Owner asked for in their own words, that only asks the Owner, has neither risk. A card there is a tap with no value, and the Receipt and the undo keep the Owner in control. Untrusted history does not change this: an old Note cannot reach more than the Owner's own records, and the Owner sees the Receipt line of each setup (amendment of 2026-12-07).
- **A query language, not a fixed list.** The Owner asks questions that no short list covers ("do I read less on gym days?"). A closed typed language keeps the exact-number guarantee and the cost bounds, and needs no script.
- **Versions, not a fixed form.** Tracking grows with use. A version for each change keeps old entries correct and makes stale taps fail clearly.
- **Two tools with generic values.** One tool for each Tracker would change the tool definitions and break the prompt cache. The Tracker schemas live in tool results and in the Owner Context Block, which changes rarely.
- **A new write class.** A setup is undoable, and an undoable local change runs with no tap in an `untrusted` run. Outside text must not set up a Routine or change a record with no tap, so these ops need a class that always asks.
- **Signals in code, words by the model.** A model Turn for each scan would cost too much and invent numbers. Code finds signals cheaply and runs the model only for a signal that is sent.

## Rejected options

- **One tool for each Tracker, or the Tracker schemas in the tool definitions.** The tool definitions change with each Tracker, so each change is a cache miss of the whole prefix, and the size grows with the number of Trackers.
- **One tool for read and change.** A `read` call must never change Owner data, and the gate decides by the Risk Class of the tool input.
- **A fixed list of Metrics (#565).** It cannot answer most questions of the Owner, and each new Metric needs code.
- **Model-written scripts for queries.** The agent has no sandbox, and a script has origin `model_code`. [#192](https://github.com/kacperborowieckb/billy/issues/192) decides this later, from the recorded query misses.
- **A card for each Routine (#565).** It adds a tap with no value to the most common case, and the Owner gave the decision on 2026-12-06.
- **A card for each setup after untrusted history (until 2026-12-07).** One untrusted row made each later Owner message ask for a tap and made each log a draft, so Routines did not work in that chat.
- **A full manifest in the card message.** A long card hides the one question that the Owner must answer. [Details] gives the full manifest on request.
- **Auto-review for a setup in an `untrusted` run.** A setup makes a Resource Grant. The Owner must see the manifest, and a reviewer cannot answer for the Owner.
- **A Goal, Project, or Workflow primitive.** Each one adds a lifecycle that a Routine target, Open Loops, and Schedules already cover.

## Known limits

- Real-model Evals are deferred ([#463](https://github.com/kacperborowieckb/billy/issues/463)). The model quality of routing, parsing, and coaching words, and the effect of 2 new tools on other tool choices ([#449](https://github.com/kacperborowieckb/billy/issues/449)), are not proven before the repository owner restarts Evals. Deterministic tests prove only the code side.
- The Directory D1 read on each Event and the rate limits of model providers at busy hours are outside this record.
- There are no statistics across Owners.
- Still open from #565, not part of this record: when a Standing Permission may answer calls in an `untrusted` run, and whether a project is a Routine kind or a sibling object.

## Verification

Each ticket of #187 adds the checks of its part and runs `pnpm verify`:

- **Trust laundering** (highest risk): deterministic tests with recorded tools for a forwarded message, a tool result, and an `untrusted` Turn, on each path (log, setup, change, suggestion). A test that the model cannot set the record state, and a test that a tap does not change the Trust Level of the source.
- **Measurement semantics**: durable behavior tests with fixed inputs for time zones (also a DST change), the 04:00 rule, late and double taps, units, target effective-from dates, day states, and Tracker versions.
- **Query engine**: unit tests for each operator, aggregate, group, derived field, limit, and refusal, and property tests for streaks and period groups.
- **Signal engine**: unit tests for each signal kind with fixed series: threshold, minimum sample, cool-down, Mutes, daily allowance, and the health caps.
- **Check-in runner**: tests that a `CheckIn` makes no model call, goes through the proactive gate, and applies its conditions.
- **Forget**: the storage manifest test, and a Forget test that makes a Routine with entries, revisions, answers, signals, and Proposals, then reads each table and Schedule after the Forget.
- **Cache and tools**: the test that the tool definitions are the same bytes between Turns, and a check that the Owner message tool definitions grow by at most 1,000 tokens.
- **Real Instance**: control CLI proof of the tracer bullet: setup, Check-in tap, query, correction, pause, and Forget.

## Revisit if

- The query misses show a question kind that the language cannot answer and that Owners ask often.
- The Owner message tool definitions grow by more than 1,000 tokens.
- A Routine member kind other than Tracker, Check-in, target, pinned Metric, or Coaching Level is needed.

## Rollback

No code depends on this record yet. A rollback before the tracer bullet ticket replaces this record with a new one. After the first table exists, a rollback needs a migration and a Forget path for each table of section 10.
