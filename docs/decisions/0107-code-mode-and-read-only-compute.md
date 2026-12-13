# 0107: Code mode: the model writes a Script, code runs it with no network, and one Call Runner gates every call

Status: accepted

Partly superseded: [0108](0108-background-job.md): each step of a Background Job (a Helper) is one Job Turn, which can run Scripts. A step result is not limited to ids. [0109](0109-trigger.md): a condition Script of a Trigger is stored and run by a stable id, with its own Usage, Owner Cost Limit, and Trace rules. [0112](0112-composed-reads.md): principles 2, 5, and 10, sections 1, 4, and 8, and the rows of steps 2 and 5: each Script read gets the live gate decision of the same call of the model through the Call Runner, and a read that would ask the Owner gives the Script `needs_owner`. A run in an Owner message Turn or a Job Turn waits until the deadline of its Turn, not `scriptWallMillis`. [0113](0113-standing-permission-over-typed-effects.md): principle 9 and section 1: a Stored Script version stores its Script, and code runs it on each start with no model. Its card confines, and only a Grant or the Undoable rule gives it authority to change things with no tap. [0114](0114-night-review.md): section 5: a Snapshot of Notes leaves out Replaced Notes.

Date: 2026-12-09

Issue [#741](https://github.com/kacperborowieckb/billy/issues/741), spec [#192](https://github.com/kacperborowieckb/billy/issues/192), umbrella [#565](https://github.com/kacperborowieckb/billy/issues/565). The repository owner accepted the direction and the spec on 2026-12-09 after the grilling session. The facts come from the spike [#738](https://github.com/kacperborowieckb/billy/issues/738), the probe [#739](https://github.com/kacperborowieckb/billy/issues/739), and the foundation comment on #192 of 2026-12-09. Terms follow [CONTEXT.md](../../CONTEXT.md).

This record has no code. It describes the end state of code mode (steps 1 to 5) and decides slice 1 (step 1). Each later ticket of #192 follows it, and it must follow [0089](0089-forget-contract-and-storage-manifest.md) (storage manifest and Forget), [0090](0090-owner-cost-limit.md) (Owner Cost Limit), [0094](0094-routines-trackers-and-coaching.md) (query language and query misses), [0102](0102-gate-decides-by-value-source.md) (value source), [0103](0103-no-tool-exceptions-in-the-gate.md) (no tool rule in the gate), [0104](0104-grants.md) (Grants), and [0106](0106-file-intake.md) (Files).

It changes two records:

- [0003](0003-runtime-and-model-stack.md): a Dynamic Worker isolate that Worker Loader starts is not a container. The rule "Containers and the Sandbox SDK are out of scope" stays.
- [0094](0094-routines-trackers-and-coaching.md): the rejected option "Model-written scripts for queries" changes. A Script answers what the query language cannot answer. The query language stays the first choice and the `code` path.

## Facts that the decision uses

- The Owner asks questions about their own records that the query language of 0094 cannot answer ("average sleep on coffee days", "grocery spend per month from my receipts"). Billy says "I cannot compute this yet" and records a query miss. The model must not guess, because numbers about the Owner's records come from code (vision principle 5).
- Today the only way to make a change is a tool call of the model inside the AI SDK tool loop. The loop cannot add a call that the model did not make. The call after an Approval tap and the undo after an Undo tap of a Receipt line run on a second path (`executeApproved`).
- **Probe #739.** With a typed snapshot API in the prompt and one `run_script` tool, the `primary` route model (Haiku 5.5) answered 47 of 48 cases correctly (judged), for all 11 miss kinds, for File extracts, and in Polish. Every first Script ran, and every Script used only the API. The typical errors and their fixes:
  1. The refusal was correct in words but not in the result (1 of 12 Scripts returned `noData`). Fix: a typed refusal in the result type.
  2. A result with the wrong shape went through. Fix: decode the result in the runner.
  3. A Script paired the coffee of day D with the sleep entry of day D+1. Fix: a `dayMeaning` text for each Tracker.
  4. A Script counted "Dental floss" as a dentist note. Fix: a `search(text)` with word-boundary matching.
  5. In 72 of 96 cases, the first Script only listed the Trackers. Fix: the Tracker list in the Owner Context Block.
- **Spike #738.** A Script in a Dynamic Worker from a Durable Object works in Worker tests and in `pnpm control dev` (from the Personal Agent), and deployed (from a separate spike Worker with a SQLite Durable Object and the same runner, not the Personal Agent):
  - `fetch()` and `connect()` throw everywhere when the loader gets `globalOutbound: null`.
  - A warm run inside the Durable Object takes 9 to 28 ms. A cold run takes about 154 ms. A snapshot of 5,000 rows takes 13 to 23 ms warm.
  - Each `load()` starts a new isolate.
  - An Intent returned as data decodes with the real tool schema and gets the real gate decision. Nothing ran inside the Script.
  - **A CPU loop blocks the Durable Object** that called it for `cpuMs` plus about 2 s. The spike measured this in a separate SQLite Durable Object with the same runner, not in a deployed Personal Agent, so the record expects the same for the Personal Agent (`cpuMs: 10` stopped after about 2.2 s; `cpuMs: 5000` after about 7.7 s). A wall timeout (`Effect.timeoutOrElse`) does not stop a CPU loop. It stops only a Script that waits. The next request after a CPU kill runs normally.
  - `performance.now()` and `Date.now()` do not advance during CPU work in the isolate.
  - The runtime gives no error codes. The failure kind comes from the message text.
- **Platform facts.**
  - Each `load()` is one unique Dynamic Worker: 0.002 USD a run after the 1,000 runs a month that the account includes. Workers Paid only ([0008](0008-workers-paid-plan.md)). Model Scripts are mostly unique, so `get(hash of the code)` does not lower the cost for them.
  - `cpuMs` and `subRequests` are not enforced locally (Worker tests, `pnpm control dev`). A `while (true) {}` hangs the test process. Proof of the limits needs a deployed dev Worker.
  - `subRequests` counts binding RPC calls, so it bounds the read calls of a Script.
  - The docs do not state the release status (beta or GA) of Dynamic Workers. Nothing in the spike needed a beta flag or `allowExperimental`.
- **`@cloudflare/codemode` 0.5.7.** Its `DynamicWorkerExecutor` passes no `limits`, and its timeout is a `setTimeout` inside the sandbox, so it cannot stop a CPU loop (cloudflare/agents#3494 was closed as not planned on 2026-11-27; the PR that adds `limits` is not merged). Its tools are host callbacks that run during the Script. Its approval model pauses a run and resumes it by replay, with its own store and a 24 hour expiry. Its connector calls the MCP client directly and skips the MCP Hub. It had breaking changes in 0.2, 0.4, and 0.5, and its install broke the typecheck of Billy.

## Decision

**The model plans in code, code computes and composes, and the gate decides what happens.**

### 1. Terms

- **Compute**: the capability that makes numbers and other exact results from the Owner's records. It has two kinds: a **Metric** (a typed query of the query language, origin `code`) and a **Script** (code that the model writes and code runs, origin `model_code`).
- **Script**: a short JavaScript module that the model writes in an Owner message Turn, through the tool `run_script`. It runs once in a Dynamic Worker isolate with no network. It reads frozen snapshots of the sources that it declares, and it returns one typed outcome: values, a typed refusal, and Intents. It has no side effects, it never holds a credential, and it never pauses.
- **Script run**: one run of one Script. It has a Trust Level, a snapshot hash, and a record in the Trace.
- **Script runner**: the one Effect service that runs a Script on Worker Loader and gives back a decoded outcome or a typed Script failure.
- **Snapshot**: the frozen rows of one source that the Personal Agent reads before a Script run and gives to the Script through a read binding.
- **Intent**: a typed call that a Script returns as data: a tool of the tool set of the Turn kind, and its input. A Script cannot run an Intent. The Call Runner runs it.
- **Call Runner**: the one module that runs a typed call through the full gate path. Each source of calls is a caller of it: the model's tool calls, the call after an Approval tap, Script Intents, and later Helper steps and Triggers.

### 2. Principles

Each principle is a test or a review gate.

1. **Effects stay typed.** A Script has no side effects. It returns a typed result and typed Intents. Each Intent goes through the Call Runner. A Script never holds a credential.
2. **No network.** The isolate has `globalOutbound: null`. Only bounded-value reads bind directly. A free-text read of a Connection is egress, so it is an Intent (step 2).
3. **Taint follows data.** A Script that reads any `untrusted` row makes the run, its result, and its Intents untrusted, and sets `readOutsideText` for the Turn ([0102](0102-gate-decides-by-value-source.md)). A Script that reads an `untrusted` File extract also makes the run one that got `untrusted` File text, so the rules of [0106](0106-file-intake.md) section 4 apply to its Intents exactly as to model calls. Nothing lowers the Trust Level.
4. **Numbers carry their origin.** A Script number has origin `model_code`. A Metric has origin `code`. The difference is in the stored records and in the Trace. A normal reply does not show it.
5. **Frozen snapshots.** A Script reads frozen snapshots of the sources that it declares, never live tables.
6. **Every store is registered.** Each new store and binding is in the storage manifest with a Forget treatment and an export path.
7. **Cost is capped.** Each run writes Usage, checks the Owner Cost Limit first, and has bounds on CPU, wall time, read calls, and result bytes.
8. **Keep the model out of loops.** Proactive Turns and Scheduled Task Turns use `code` Metrics, not Scripts.
9. **Proposing is not authority.** An Intent never clears taint and never grants a Standing Permission. A Grant ([0104](0104-grants.md)) stays the only Standing Permission.
10. **Replayable Trace.** The Trace keeps the Script, the row ids, a hash of the snapshot, the result, and the Intents. It does not copy rows.

### 3. End state: one engine, five steps

Slice 1 builds the whole engine: the Script runner, the snapshot reads, Intents, and the Call Runner that every source of calls uses. Later steps add callers and read bindings, not a new design.

| Step | What the Owner gets | Code mode role | Cloudflare part |
| --- | --- | --- | --- |
| 1. Engine, slice 1 (this record) | Exact answers to new questions over Trackers, Notes, File extracts, and Journal Entries | A Script in an Owner message Turn. Values, a typed refusal, and Intents. One Call Runner for the tool loop, the Approval tap, and Intents. | Worker Loader, called from the Personal Agent |
| 2. Composed reads | "Which Notion pages have no summary?" in one step | Read bindings over Connections, through the MCP Hub. Bounded-value reads only. A free-text read is an Intent. | Worker Loader, RPC bindings |
| 3. Helper | Overnight research, a long PDF, a monthly report file | A Workflow that Billy writes. Each step runs one Script and gives its Intents to the Call Runner (changed by [0108](0108-background-job.md): each step is one Job Turn, which can run Scripts). An Approval that waits for days is a Workflow wait between steps ([0008](0008-workers-paid-plan.md): a Helper stays on Workflows). | Workflows |
| 4. Trigger | "Tell me when the price drops" | Condition code with no model Turn. When it fires, it returns an Intent. | Durable Object alarms or Schedules |
| 5. Browser read | Read and watch pages | A read binding over Browser Run. Pages are Untrusted Content, so the run is untrusted. A URL that the model writes is free-text egress, so it is an Intent or passes an allowlist. Browser actions are Intents with their own decision record. | Browser Run behind a Billy binding |

Steps 2 to 5 each get a grilling, issues, and, where this record does not decide a rule, their own decision record.

### 4. Script runner

- **Plain Worker Loader**, not `@cloudflare/codemode`. Billy may copy pure helpers from it (for example the type text from a JSON Schema, a result truncation) with their license, but it does not depend on the package.
- **One Effect service** (a Layer), so tests can replace it. It calls `load()` with `globalOutbound: null`, `limits: { cpuMs, subRequests }`, and a pinned compatibility date (`2026-11-13`, the date of the spike), then calls the Script entry once over RPC.
- **Where it runs.** In slice 1 it runs inside the Personal Agent. Because a CPU loop blocks the Personal Agent for `cpuMs` plus about 2 s, `cpuMs` is low. From step 3, a Workflow step can be the caller, which can keep long Scripts away from the Personal Agent (inferred, not measured).
- **Limits are Behavior Config values.** First values, to be reviewed with real Usage:

  | Value | First value | Bounds |
  | --- | --- | --- |
  | `scriptCpuMillis` | 50 | CPU time of one run (`cpuMs`) |
  | `scriptReadCalls` | 50 | binding RPC calls of one run (`subRequests`) |
  | `scriptWallMillis` | 2000 | wall time of a Script that waits |
  | `scriptResultMaxBytes` | 32768 | the encoded outcome |
  | `scriptSnapshotMaxRows` | 10000 | rows of all snapshots of one run, the same as the row limit of a query |
  | `maxScriptRunsPerTurn` | 4 | runs of one Turn, the same as the probe |
  | `maxIntentsPerRun` | 10 | Intents of one run, the same as the call limit of a Batch |

- **Script failure kind.** A failed run gives a `ScriptFailed` error with one kind: `network_blocked`, `cpu_limit`, `subrequest_limit`, `timed_out`, `script_threw`, or `invalid_outcome`. It is not a Turn failure kind: the Turn goes on, and the model gets the kind as the tool result. One function maps the message text of the runtime to the kind, and it has tests for each message.
- **Outcome decode.** The runner decodes the outcome with Effect Schema. An outcome that does not match the declared type is `invalid_outcome`, and the model gets it as a tool input error with the problems, so it can write the Script again.
- **No pause.** A Script returns and ends. A wait (for example a Helper that waits for an Approval) happens between Scripts, never inside one. No run state stays after the run.

### 5. Snapshot reads

- Each source is a `WorkerEntrypoint` read binding over frozen rows that the Personal Agent reads before the run. Its `props` hold the rows. The Script gets the bindings in its `env`. A Script declares its sources in the `run_script` input, and gets only those bindings.
- **Slice 1 sources:** Trackers (with versions, fields, units, start day, and `dayMeaning`), Tracker entries (only `confirmed` unless the Script asks for drafts, as a query does), day states, Notes, File extracts, and Journal Entries.
- **Each row carries its Trust Level.** A row whose Trust Level code cannot tell is `untrusted`.
- **`dayMeaning`.** Each Tracker version has a short `dayMeaning` text, for example "the night that starts this evening". The default is code text: "the local day of the entry". The setup or a change of a Tracker can set it, with the length cap and the Untrusted Content rules of a Tracker label ([0094](0094-routines-trackers-and-coaching.md) section 7).
- **`search(text)`** on Notes and File extracts matches whole words, with no case and no accents, so a Script does not write its own regular expression.
- A run that would read more rows than `scriptSnapshotMaxRows` is refused before the load, with the reason.
- A run that reads File extracts records a File text read (`Files.recordTextRead`) for each File that it read, so the writes of the Turn join the File copies ([Storage and Forget](../areas/storage-and-forget.md#files)).

### 6. The `run_script` tool

- **Turn kind.** Only the Owner message Turn has it. Proactive Turns, Scheduled Task Turns, and Side Sessions do not.
- **Call class `Read`.** A `run_script` call never changes Owner data. Each Intent of the run is its own call with its own call class, and the Call Runner gates it.
- **Input:** the declared sources and the Script.
- **Fixed bytes.** The typed API declaration is fixed text in the tool definition, so the prefix stays the same bytes and the prompt cache keeps it. The Tracker list (id, name, fields with units, start day, `dayMeaning`) comes from the Owner Context Block of 0094, so the model needs no discovery run. A change of the list is a planned miss (a changed Owner Context Block), as today.
- **Result type.** One outcome with three parts: `values` (typed values), `noData` (a typed refusal `{ kind, trackerIds }`), and `intents`. A refusal has no values. The tool text tells the model to return `noData` each time it would say that it has no data. The `noData` kinds in slice 1 are:
  - `no_tracker`: no Tracker holds what the question asks.
  - `before_first_entry`: the question asks about a period before the first entry of the Tracker.
- **What the model gets back:** the values, or the refusal, and for each Intent its outcome: `ran`, `waits_for_owner`, or `refused` with the reason.
- **Prefix size.** `run_script` does not replace the other tools in the prefix. Look at that again when [#449](https://github.com/kacperborowieckb/billy/issues/449) shows that the prefix is too large.

### 7. Query language and query misses

- The query language of 0094 stays the `code` path and the first choice for what it covers. `run_script` answers what it cannot. The `routines` tool text says so.
- In an Owner message Turn, a question that the grammar cannot answer goes to `run_script`, not to `op: "cannot_compute"`. The `cannot_compute` op stays for the Turn kinds that have `routines` and no `run_script` (the Proactive Turn).
- **Three new miss kinds.** Code records each as a row of `query_misses`, with no Owner text, as today. They are a third group next to the asked kinds and the engine kinds of `query-miss-kinds.ts`:

  | Miss kind | When code records it |
  | --- | --- |
  | `answered_by_script` | One row for each Owner message Turn that has at least one Script run that returned `values` |
  | `no_data_no_tracker` | One row for each Script run that returned `noData` with the kind `no_tracker` |
  | `no_data_before_first_entry` | One row for each Script run that returned `noData` with the kind `before_first_entry` |

- **Tracker id of a row.** The Tracker id when exactly one Tracker is in question (for `answered_by_script`, the Trackers that the successful runs of the Turn declared; for a refusal, its `trackerIds`), else NULL. So one question gives one row, and a count by kind counts questions, not Trackers.
- **Unit of count.** Code cannot see where one question ends, so `answered_by_script` counts Turns: two questions in one Burst count once, and a run before the answer that only looked at the data counts with the answer. A refusal counts runs, so the tool text tells the model to stop after a refusal.
- The miss kind of a refusal is `no_data_` followed by its `noData` kind, so a later refusal kind gets its miss kind by the same rule and needs only a new value in both lists.
- A failed run (a Script failure kind) records no query miss. The Trace has its failure kind.
- The operator read of [#737](https://github.com/kacperborowieckb/billy/issues/737) (`pnpm control query-misses`) groups by kind and decodes the kinds from `queryMissKinds`, so it shows the new kinds when they are in that list.
- The kinds are a database check, so the ticket that adds them rebuilds the check with a migration.

### 8. Call Runner

- **One path.** One module runs a typed call through the full gate path: input decode, the gate decision from the value source ([0102](0102-gate-decides-by-value-source.md)), the card or the Proposal, the Grant cover ([0104](0104-grants.md)), the Outbox with Undo, the Receipt, and the change limit (`maxUnaskedChangesPerRun`).
- **Callers.** The model's tool calls in the AI SDK loop go through it. The code that runs a call after an Approval tap, and the undo after an Undo tap of a Receipt line, become callers of it. Script Intents go through it. Helper steps and Triggers are later callers. No other code path runs a gated call.
- **No new gate rule.** The Call Runner gives every new call the same gate. A call after an Approval tap or an Undo tap is not decided again: it enters the Call Runner with the Owner's tap and runs on the approved path that exists today, with all its checks ([Approvals and trust](../areas/approvals-and-trust.md)), so the tap callers keep their behavior. The value source of a deciding value comes from the same function (`approval/value-source.ts`) for every caller, with all its rules (also its rules for Bounded values and stored labels): a Script value that is not in the Owner words is `Outside`, the same as a model value. A run that read an `untrusted` row decides its Intents with `readOutsideText` set. A run that read an `untrusted` File extract decides them as a run that got `untrusted` File text: the result of `run_script` holds the File text marker, so the existing rule of [0106](0106-file-intake.md) applies with no new rule, before the first Intent runs.
- **Intents.** An Intent names a tool of the tool set of the Turn kind and its input. The Call Runner runs it with no model copy of the values. An Intent for a tool that the Turn kind does not have, or for `run_script`, is refused. Intents count toward the change limit of the run by the same rules as model calls ([Approvals and trust](../areas/approvals-and-trust.md#the-change-limit)), with no rule of their own. A Grant covers an Intent only as it covers the same model call. Each Intent is its own call in the Turn progress and the Trace, so the existing Turn rules for a call apply to it: the Receipt rules decide if it gets a Receipt line, a failed change gets the text reply, and recovery after a reset finds it, although the `run_script` call around it is `Read`.
- **Order of work.** The Call Runner lands first, as its own PR with no change of behavior: all existing Approvals, gate, Grant, Outbox, Undo, and Receipt tests pass with no change to their expectations. Intents come later, on top of it.

### 9. Owner reply

- A normal reply gives only the outcome. Code adds no origin line.
- The `run_script` call and its result are stored in the Conversation like other tool calls, with the Stub rules. When the Owner asks how Billy got a number, the model explains from them.
- The Stub rules win over the explanation. In an `untrusted` Turn, the stored input of a call keeps only its Bounded values, so the Script of that Turn is not in the Conversation. A later "how?" then gets only what the Stub rules kept: for example a small result with no Untrusted Content, but never the Script. No new path gives the model a stored Script, because a Script of an `untrusted` Turn is model text written after Untrusted Content.

### 10. Trace, Usage, and Forget

- **Trace.** For each Script run, the Trace keeps: the Script, the declared sources, the row ids of each source, a hash of the snapshot (SHA-256 of the canonical rows, so a replay shows when the data changed after the run), the outcome, the Intents with their outcomes, the Script failure kind, the limits used, and the Trust Level of the run. It does not copy rows. The Trace skeleton of the Operator shows only the `run_script` call, its Script failure kind, and its Intent outcomes, with no Script, input, or result, as for each other call. The ticket that builds the runner chooses where these fields live (in the Trace record, or in a store that the Trace points to), and that store follows `traceRetentionDays`.
- **Usage.** Usage grows from model steps to model steps and Script runs. Each run writes one Usage row with no tokens and no model, and with the cost of one Dynamic Worker run: `scriptRunCostUsd` of the Behavior Config, first value 0.002. Code counts each run at this price and does not subtract the 1,000 runs a month that the account includes, so the limit never undercounts. The Owner Cost Limit counts the row ([0090](0090-owner-cost-limit.md)), so it becomes a limit on model cost and Script run cost. The ticket that builds the runner changes the Usage record, which today needs a Model Task and a model id.
- **Owner Cost Limit.** Code checks it before each run. At a reached window, the run does not start, and the model gets a code text that says so.
- **Storage manifest.** The Worker Loader binding, the read binding export, and each new store get entries. Each store that keeps a Script, a result, or an Intent has the treatment `delete` or `redact`, and its `findBy` reaches the row ids and the Tracker ids that it names. Export includes the Script runs of the Owner.
- **Forget.** A Forget removes or redacts the stored Scripts, results, and Intents (in the Conversation and in the Trace) that name a forgotten id or hold the text of a forgotten File. As [0089](0089-forget-contract-and-storage-manifest.md) section 8 says, each ticket that adds a store adds its manifest entry, its Forget step, its reference scan, and a deletion test in the same PR.

### 11. Area docs and order of the tickets

- The first ticket that builds the runner adds the area doc `docs/areas/code-mode.md` with the rules that it builds, and a line in the [area doc list](../areas/README.md). Each later ticket updates it.
- Tickets that change an existing area update its doc in the same PR:
  - [Approvals and trust](../areas/approvals-and-trust.md): the Call Runner and Intents.
  - [Conversation and Turns](../areas/conversation-and-turns.md): `run_script` in the tool set of the Owner message Turn, and the Tracker list in the Owner Context Block.
  - [Routines](../areas/routines.md): the new miss kinds, `dayMeaning`, and the `cannot_compute` rule of section 7.
  - [Storage and Forget](../areas/storage-and-forget.md): the new stores and bindings.
- Order:
  1. This record ([#741](https://github.com/kacperborowieckb/billy/issues/741)).
  2. The Call Runner with no change of behavior ([#742](https://github.com/kacperborowieckb/billy/issues/742)).
  3. A Script over Tracker snapshots, end to end: the runner, the Tracker sources, `run_script`, the Trace, Usage, and the manifest entry and Forget step of each store that it adds ([#743](https://github.com/kacperborowieckb/billy/issues/743)).
  4. The typed refusal and the query misses of section 7 ([#744](https://github.com/kacperborowieckb/billy/issues/744)).
  5. Notes, File extracts, and Journal Entries as sources, with taint ([#745](https://github.com/kacperborowieckb/billy/issues/745)).
  6. Script Intents through the Call Runner ([#746](https://github.com/kacperborowieckb/billy/issues/746)).
  7. Forget of the Script runs across all sources (also the File text cases) and their export ([#747](https://github.com/kacperborowieckb/billy/issues/747)).
  8. A small Eval check with the real model ([#748](https://github.com/kacperborowieckb/billy/issues/748)).

## Why

- **Exact answers need code, and the language cannot grow fast enough.** The query language covers the common questions with origin `code`, but the Owner asks correlations, forecasts, text searches, and questions across Routines and Files. Each one in the language needs new code. A Script answers them now, and the probe showed that the cheapest route model writes correct Scripts.
- **Intents as data fit the gate.** The gate decides one call at a time from its input and the value source. A Script that returns Intents gives the gate exactly that input. A Script that ran effects during its run would need a second approval system.
- **One Call Runner.** Two paths that run calls (the tool loop and the Approval tap) already exist, and a third (Intents) would make three places where a gate rule can drift. One path makes "a Script never gets more power than the model" a structural fact, and each later step (Helper, Trigger) only adds a caller.
- **Plain Worker Loader.** Only `cpuMs` protects the Personal Agent from a CPU loop, and only the loader's own `limits` set it. Billy owns the runner, so it can pin the compatibility date, give typed failures, and decode the outcome. The runner seam keeps a later move to a library small.
- **No network, snapshots, and taint by row.** The isolate can reach nothing but the read bindings, so a Script cannot send data out. Frozen snapshots make a run replayable. Taint by row keeps the rule of 0102: what the run read decides how its Intents are gated.
- **Outcome-only replies.** The Owner wants the answer. The stored call lets Billy explain on request, and the origin stays in the records and the Trace for the Operator.
- **Typed refusal and query misses.** A refusal in words is invisible to code. A typed refusal lets code record the miss with no Owner text, so the Operator sees where data or the language must grow.
- **A Trace with a hash, not rows.** A copy of rows would be a hidden copy of Owner data that Forget must find. The row ids and the hash replay the run and show when the data changed.

## Rejected options

- **`@cloudflare/codemode`.** No CPU guard and no plan to add one, effects during the Script, a pause and replay approval system next to Billy's gate, a bypass of the MCP Hub, and a pre-1.0 API that changes fast.
- **Give the Intents back to the model to call.** The model would copy the values, and a copy can change them. Code runs each Intent with the exact values of the Script.
- **Pause and replay inside a Script.** A paused run keeps state that Forget and the Trace must follow, and a replay can give a different result. A Script returns and ends; a wait happens between Scripts.
- **A container, a Linux computer for each Owner, or the Sandbox SDK.** [0003](0003-runtime-and-model-stack.md) keeps them out of scope. A read-only Script needs no file system, no shell, and no network.
- **Only grow the query language.** Each new question kind needs new code, and the miss record shows that the kinds are many. The language stays for what it covers.
- **Scripts in Proactive and Scheduled Task Turns.** The model must stay out of repeated loops, and `code` Metrics cover those Turns.
- **One `code` tool that replaces the other tools in the prefix.** It changes every tool path at once. Look at it again when #449 shows that the prefix is too large.
- **A second gate or a gate rule for Intents.** [0103](0103-no-tool-exceptions-in-the-gate.md): the gate has no rule for one tool, and a rule for one caller would be the same kind of exception.
- **An origin line in each reply.** The Owner asked for the answer. The origin stays in the records and the Trace.

## Known limits

- The Owner sees no difference between a `code` number and a `model_code` number in a normal reply. A wrong reading of the question (probe error 4, "in total" against "more") shows only when the reply names its inputs.
- In an `untrusted` Turn, the stored input of a tool call keeps only its Bounded values, so a later "how did you compute that?" cannot read the Script of a tainted run. The Trace keeps it for the Operator.
- `cpuMs` has about 2 s of slack in production, so a CPU loop blocks the Personal Agent for about 2 s, also with a low `cpuMs`.
- The limits are not enforced locally. Only the deployed dev Worker proves `cpu_limit` and `subrequest_limit`.
- The Usage price counts every run, also the runs that the account includes, so the Owner Cost Limit stops a little early.
- The release status of Dynamic Workers is not stated, and the price can change.
- Open for later steps: whether Forget can delete Workflow instance state (answered by [0108](0108-background-job.md): it can, so the rule that a step result keeps only ids is removed), whether a Script from a Workflow step keeps busy Scripts away from the Personal Agent, and the price and limits of Browser Run.
- The probe data is synthetic and from one Owner. Real-model quality is proven only by the small Eval check of #748 until the tuning phase.

## Verification

Each ticket of #192 adds the checks of its part and runs `pnpm verify`:

- **Call Runner** (highest risk: it changes the path of every tool call): the full existing Approvals, gate, Grant, Outbox, Undo, and Receipt suites pass with no change before any Intent code lands. A parity test: the same call as a model call and as an Intent gives the same gate decision, card, Receipt, and Outbox row.
- **Script runner:** Worker tests for network blocking, outcome decode, each Script failure kind, and the function that maps the message text to the kind. `cpu_limit` and `subrequest_limit` are proved only on the deployed dev Worker. Tests never run an endless Script.
- **Taint, Usage, Owner Cost Limit, Forget, and the storage manifest:** Worker tests through the public paths of the Personal Agent.
- **Prefix bytes:** a test that the tool definitions of the Owner message Turn are the same bytes when the Owner's Trackers change.
- **Script correctness:** a small Eval check of 4 to 6 cases from the probe set with the `primary` route model (#748). The full 16 questions wait for the tuning phase. Paid runs need a stated run plan and cost first.
- **End to end:** control CLI proof in a real Instance: the question, the refusal, the "how" follow-up, and one Intent that makes a card.

## Revisit if

- A Script from the Personal Agent blocks Turns in real use, or `cpuMs` must go above about 200 ms for real questions. Then move Script runs to a Workflow step or a separate Durable Object.
- `@cloudflare/codemode` reaches 1.0 with `limits` and a mode with no effects during the Script.
- Dynamic Workers change price, limits, or release status.
- `answered_by_script` misses show a question kind that many Owners ask. Then add it to the query language, so it gets origin `code`.
- The Owner message tool definitions become too large (#449).

## Rollback

No code depends on this record yet. A rollback before the Call Runner ticket replaces this record with a new one. The Call Runner has no change of behavior, so it can stay after a rollback of the Script parts. After the first Script store exists, a rollback needs a migration and a Forget path for each new store.
