# Code mode

The design is [decision 0107](../decisions/0107-code-mode-and-read-only-compute.md). The code is in `apps/agent/src/code-mode`. This doc holds the rules that the first slice builds: a Script over Tracker snapshots, end to end (issue [#743](https://github.com/kacperborowieckb/billy/issues/743)), and Notes, File extracts, and Journal Entries as sources, with taint ([#745](https://github.com/kacperborowieckb/billy/issues/745)). Each later ticket of [#192](https://github.com/kacperborowieckb/billy/issues/192) updates it.

## Parts

- **Script runner** (`script-runner.ts`): the Effect service `ScriptRunner`. It loads a Script on Worker Loader (binding `SCRIPT_LOADER`) with `globalOutbound: null`, `limits: { cpuMs, subRequests }`, and the pinned compatibility date `2026-11-13`, and calls the Script entry once over RPC.
- **Read binding** (`source-snapshot.ts`): the `WorkerEntrypoint` `SourceSnapshot`, a top-level export of the Worker. Its `props` hold the frozen rows of one run. The Personal Agent makes it with `ctx.exports.SourceSnapshot({ props })`.
- **Word search** (`word-search.ts`): `matchesWholeWords`, the `search` of Notes and File extracts.
- **Snapshot read** (`script-sources.ts`): reads the frozen rows of the declared sources before the run, counts them, and hashes them.
- **The tool** (`run-script-tool.ts`, fixed text in `script-api.ts`): `run_script`.

## The Script

- A Script is plain JavaScript with no types, no import, and no export. It declares `async function run(api)` and returns `{ values }`. Code adds `export default run` and an entry module that builds a frozen `api` over the read binding.
- The `api` has `today` and `timeZone` (of the Owner, UTC when unknown), `trackers()`, `entries(trackerId, range?)`, `dayStates(trackerId, range?)`, `notes(filter?)`, `fileExtracts(filter?)`, and `journal(filter?)`. Each call is one binding RPC call, so `subRequests` bounds the read calls of a run. A Tracker or a source that the Script did not declare gives an error.
- **Outcome.** The runner decodes the result with Effect Schema as either `{ values: Json }` or `{ noData: { kind, trackerIds } }`, with no other key, and checks that its JSON is at most `scriptResultMaxBytes`. Intents (#746) come later.
- **Typed refusal.** `noData` says that the data for the question is not there. A refusal has no values. Its kinds are `no_tracker` (no Tracker holds what the question asks) and `before_first_entry` (the question asks about a period before the first entry of a Tracker). Its `trackerIds` must be declared sources, else the run is `invalid_outcome`, so a refusal never carries other text. The tool text tells the model to return `noData` each time it would say that it has no data, to tell the Owner with no number, and to run no other Script for that question.

## Script failure kinds

- A failed run gives `ScriptFailed` with one kind: `network_blocked`, `cpu_limit`, `subrequest_limit`, `timed_out`, `script_threw`, or `invalid_outcome`. It is not a Turn failure kind: the Turn goes on.
- The runtime gives no error codes. `failureKindOfMessage` maps the message text: "not permitted to access the internet" (from `fetch()` and from `connect()` of `cloudflare:sockets`) is `network_blocked`, "exceeded CPU time limit" is `cpu_limit`, "Too many subrequests" is `subrequest_limit`, and any other thrown error is `script_threw`.
- `timed_out` comes from a wall timeout of `scriptWallMillis`. It stops only a Script that waits. A CPU loop blocks the Personal Agent until `cpuMs` stops it, about `cpuMs` plus 2 s in production.
- `invalid_outcome` is a result of the wrong shape or size, a result with both `values` and `noData`, or a refusal that names a Tracker that the sources do not declare.
- The model gets each failure as a tool error with the kind and what to change, so it can write the Script again. A failed `untrusted` run instead gives a normal result with `failed`, the same text inside the Untrusted Content marker, because a thrown message can hold row text and only a normal result makes the Turn `untrusted`.

## Limits

Values of the Behavior Config ([0107](../decisions/0107-code-mode-and-read-only-compute.md) section 4):

| Value | Now | Bounds |
| --- | --- | --- |
| `scriptCpuMillis` | 50 | CPU time of one run (`cpuMs`) |
| `scriptReadCalls` | 50 | binding RPC calls of one run (`subRequests`) |
| `scriptWallMillis` | 2000 | wall time of a Script that waits |
| `scriptResultMaxBytes` | 32768 | the encoded outcome |
| `scriptSnapshotMaxRows` | 10000 | rows of all snapshots of one run |
| `maxScriptRunsPerTurn` | 4 | runs of one tool set (one reply) |
| `scriptRunCostUsd` | 0.002 | the Usage cost of one run |

`cpuMs` and `subRequests` are not enforced locally (Worker tests, `pnpm control dev`). Tests never run an endless Script.

## Snapshot sources

- A Script declares `sources: { trackerIds?, drafts?, notes?, fileExtracts?, journal? }`. The sources can be empty: a question about something that no Tracker holds runs a Script with no sources that returns `noData` with the kind `no_tracker`. The Personal Agent reads only what they declare. For the declared Trackers:
  - **Trackers**: id, name, current version, fields with units, `startedOn` (the day of the first `confirmed` entry, or null), `dayMeaning`, and the Trust Level of the Routine.
  - **Entries**: id, Tracker id and version, day, `loggedAt`, state, values with each number in the unit of its field, and a Trust Level. Only `confirmed` entries unless `drafts` is true.
  - **Day states** from `startedOn` to yesterday, as [Routines](routines.md#day-states) defines them.
- **Notes** (`notes: true`): every Note with id, local day, `capturedAt`, text, URL, and the Trust Level of the Note.
- **File extracts** (`fileExtracts: true`): every File whose extract is `done`, with id, name, kind, local day, `receivedAt`, the extract text, and the Trust Level of the File ([Storage and Forget](storage-and-forget.md#files)). A photo or PDF extract is `untrusted`.
- **Journal Entries** (`journal: { from?, to? }`, a range of local days): sequence, kind, local day, `recordedAt`, and the fields of the record with no `ContentText` field, so a row holds only ids, codes, times, and numbers of code and is `owner`. A short range keeps the run under `scriptSnapshotMaxRows`.
- **Search.** `notes` and `fileExtracts` take `{ from?, to?, search? }`. `search` keeps a row whose text holds each word of the search, in order, as whole words, with no case and no accents: "dentist" does not match "Dental floss" ([0107](../decisions/0107-code-mode-and-read-only-compute.md) section 5). `journal` takes `{ from?, to?, kinds? }`.
- **Taint follows data.** A row whose entry, Routine, Note, or File is `untrusted` is `untrusted`. The run is `untrusted` when its snapshot holds any `untrusted` row, also a row that the Script did not return, because the Script could read each row of its snapshot; nothing lowers the Trust Level. Then code puts the values (or the failure) for the model inside the Untrusted Content marker, so the Turn becomes `untrusted` and its gate decides with `readOutsideText` by the rule of [Approvals and trust](approvals-and-trust.md). A run over only `owner` rows does not change the Turn trust.
- **File text.** When the snapshot holds an `untrusted` File extract, the marker also holds the File text marker, so the run is one that got `untrusted` File text and the rules of [0106](../decisions/0106-file-intake.md) section 4 apply: each later change of the Turn waits for the Owner. Before the run, code records a File text read (`Files.recordTextRead`) for each File of the snapshot, so the writes of the Turn join the File copies and a Forget of the File finds the Turn.
- A run whose rows are more than `scriptSnapshotMaxRows` does not load and gets the reason. An unknown Tracker id is a tool error.
- **Snapshot hash.** SHA-256 of the JSON of the rows, so a replay shows when the data changed after the run. The row ids in the Trace are those of Trackers, entries, Notes, Files, and Journal Entries (sequences).

## The `run_script` tool

- **Turn kind.** Only the main Conversation (the Owner message Turn and the reply after an answer) has it. Proactive Turns, Scheduled Task Turns, Side Sessions, and `make_proposal` do not.
- **Call class `Read`.** A model call of `run_script` goes through the Call Runner like every other tool call ([Approvals and trust](approvals-and-trust.md)); the gate runs a `Read` call at once. It runs outside the transaction of the tool call, so the Usage row of a run stays when the run fails.
- **Fixed bytes.** The typed API declaration is fixed text in the tool description. The Tracker list comes from the Owner Context Block ([Routines](routines.md#tools-and-context)), so the tool definitions stay the same bytes when the Trackers change.
- **Order of checks.** The run count of the reply, then the Owner Cost Limit, then the snapshot read, then one Usage row, then the run.
- **Result for the model.** `{ trackerIds, values, next }`, or `{ trackerIds, noData, next }` for a typed refusal; the `next` of a refusal tells the model to give no number. A run that read an `untrusted` row puts its `noData` inside the Untrusted Content marker like its values. A refusal (run count, cost limit, too many rows) is `{ refused, next }` with the reason, and no run.
- **Owner reply.** A normal reply gives only the outcome, with no origin line. The `run_script` call and its result are stored in the Conversation like other tool calls, with the Stub rules, so a later "how did you compute that?" explains from the Script.

## Usage and the Owner Cost Limit

- Each run that loads writes one Usage row in `model_usage` with the task `script_run`, no model id, no tokens, and the cost `scriptRunCostUsd`. Code counts each run and does not subtract the runs that the account includes.
- Code checks the [Owner Cost Limit](conversation-and-turns.md#owner-cost-limit) before each run. At a reached window the run does not start, and the model gets the window and its reset time.

## Query misses

Code records the miss kinds of [0107](../decisions/0107-code-mode-and-read-only-compute.md) section 7 as rows of `query_misses`, with no Owner text ([Routines](routines.md#parts)):

| Miss kind | When code records it | Tracker id |
| --- | --- | --- |
| `answered_by_script` | Once for each `run_script` tool set (one Owner message Turn) with at least one run that returned `values` | The Tracker when the runs with values declared exactly one, else NULL |
| `no_data_no_tracker` | For each run that returned `noData` with the kind `no_tracker` | The Tracker when `trackerIds` names exactly one, else NULL |
| `no_data_before_first_entry` | For each run that returned `noData` with the kind `before_first_entry` | The same rule |

- The miss kind of a refusal is `no_data_` and its `noData` kind (`noDataMissKindOf`), so a new refusal kind needs a new value in `noDataKinds` and in `scriptMissKinds`; the type check fails when one is missing.
- The `answered_by_script` row has a fixed id for the tool set. The first run with values writes it; a later run with values of the same tool set updates its Tracker id. So two questions in one Burst count once.
- A failed run (a Script failure kind) and a refused run (run count, cost limit, too many rows) record no miss.
- The Operator read `pnpm control query-misses` shows the new kinds with the others.

## Trace

- The Trace of the Turn keeps, on the tool call of each run, `scriptRun`: the Script, the declared sources, the row ids (Trackers and entries), the row count, the snapshot hash, the outcome, the Script failure kind and message, the limits used, the Trust Level, and the run time. It copies no rows. Retention follows `traceRetentionDays` with the Trace.
- The Trace skeleton shows only the `run_script` call and its Script failure kind (`scriptFailure`), with no Script, input, or result.
- A reset during the Turn loses the `scriptRun` record of the runs before it; the stored tool call stays.

## Storage and Forget

- `SCRIPT_LOADER` has a manifest entry with no Owner content: the isolate and the read binding keep no state after a run. The Trace and the Conversation keep the Script.
- A Forget of a Routine removes the Trace of a run that read its Tracker (`turn_traces` is found by its record) and redacts the stored `run_script` call and its result, which name the Tracker ids ([Storage and Forget](storage-and-forget.md)).
- A Forget of a Note finds the Turn of a run that read it by the Note id in the Trace, and redacts the Turn. A Forget of a File finds it through `file_text_reads`, also after the Trace is gone.
- **File text.** Before a run, code records a File text read for the Turn for each File behind the row ids of the run: a File that the run read, and the File of each row that is a copy of a File (`file_record_copies`). The rule covers each kind of source, because it reads all row ids of the run. A Forget of the File then redacts the stored `run_script` call and its result, and deletes the Trace, also after the Trace no longer names the row ids. A Note that the same Turn captures becomes a copy of the File.
- **Read records.** Before a run, code writes one row of `script_run_reads` (Turn Event id, record id) for each Tracker, entry, Note, and File that the run read. A result can hold the text of a record and not its id, for example a Note text. The reference scan finds the Turn by this row after the Trace is gone, so a Forget of the record redacts the stored `run_script` call and its result. A Forget deletes the rows of the Turn. Journal sequences are not recorded, because a Forget never picks a Journal Entry.
- **Export.** The stored `run_script` calls and results leave with the Conversation rows. The Trace exports only the `scriptRun` field of its tool calls (export `fields`), so the Script of an `untrusted` Turn, which the Conversation does not keep, also leaves.

## Known limits

- Intents are a later ticket of #192. Intents get their Forget with their store, and Trace fields when they land.
- Taint is by snapshot, not by the rows that the Script returned: one forwarded Note makes each run over Notes `untrusted`.
- `maxScriptRunsPerTurn` counts the runs of one tool set. A restart of the Turn keeps the count; an Approval answer builds a new tool set.

## Why

- Numbers about the Owner's records come from code. A Script answers the questions that the query language cannot, and the probe showed that the `primary` route model writes correct Scripts ([0107](../decisions/0107-code-mode-and-read-only-compute.md)).
- Only `cpuMs` stops a CPU loop, so Billy owns a plain Worker Loader runner with its own limits, typed failures, and outcome decode.
- Frozen snapshots and a hash with row ids make a run replayable with no hidden copy of Owner data.
