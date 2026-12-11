# Code mode

The design is [decision 0107](../decisions/0107-code-mode-and-read-only-compute.md). The code is in `apps/agent/src/code-mode`. This doc holds the rules that the first slice builds: a Script over Tracker snapshots, end to end (issue [#743](https://github.com/kacperborowieckb/billy/issues/743)), Notes, File extracts, and Journal Entries as sources, with taint ([#745](https://github.com/kacperborowieckb/billy/issues/745)), Intents through the Call Runner ([#746](https://github.com/kacperborowieckb/billy/issues/746)), Script reads of MCP services in an Owner message Turn ([#888](https://github.com/kacperborowieckb/billy/issues/888)), and Script reads of the web ([#889](https://github.com/kacperborowieckb/billy/issues/889)). Each later ticket of [#192](https://github.com/kacperborowieckb/billy/issues/192) and of [#886](https://github.com/kacperborowieckb/billy/issues/886) updates it.

## Parts

- **Script runner** (`script-runner.ts`): the Effect service `ScriptRunner`. It runs a Script on Worker Loader (binding `SCRIPT_LOADER`) with `globalOutbound: null`, `limits: { cpuMs, subRequests }`, and the pinned compatibility date `2026-11-13`, and calls the Script entry over RPC once for each run. It has two paths:
  - **`load()`**: a run with no stable id starts a new Dynamic Worker. `run_script` uses this path.
  - **`get()`**: a run with a stable id uses the Dynamic Worker of that id, which Cloudflare can keep for a later run. The caller gives one id only to the same Script and limits. The Trigger check uses it ([Triggers](triggers.md#check)).
- **Data of a run.** The read binding, `today`, `timeZone`, and in a Turn with a deadline the read RPC target are the argument of the call on both paths. The Dynamic Worker has no `env`, because `get()` keeps the first one.
- **Read binding** (`source-snapshot.ts`): the `WorkerEntrypoint` `SourceSnapshot`, a top-level export of the Worker. Its `props` hold the frozen rows of one run. The Personal Agent makes it with `ctx.exports.SourceSnapshot({ props })`.
- **Word search** (`word-search.ts`): `matchesWholeWords`, the `search` of Notes and File extracts.
- **Snapshot read** (`script-sources.ts`): reads the frozen rows of the declared sources before the run, counts them, and hashes them.
- **The tool** (`run-script-tool.ts`, fixed text in `script-api.ts`): `run_script`.
- **Intents** (`script-intents.ts`): runs the Intents of a run through the Call Runner, in order.
- **Script reads** (`script-reads.ts`, the RPC target in `script-read-target.ts`): gives each `api.call` of a run to the decide-only read of the Call Runner (`runRead`) and keeps its Trace record.

## The Script

- A Script is plain JavaScript with no types, no import, and no export. It declares `async function run(api)` and returns `{ values }`, with `intents` or not. Code adds `export default run` and an entry module that builds a frozen `api` over the read binding of the call.
- The `api` has `today` and `timeZone` (of the Owner, UTC when unknown), `trackers()`, `entries(trackerId, range?)`, `dayStates(trackerId, range?)`, `notes(filter?)`, `fileExtracts(filter?)`, `journal(filter?)`, and `call(tool, input)` ([Script reads](#script-reads)). Each call is one binding RPC call, so `subRequests` bounds the read calls of a run. A Tracker or a source that the Script did not declare gives an error.
- **Outcome.** The runner decodes the result with Effect Schema as either `{ values: Json, intents?: { tool, input }[] }` or `{ noData: { kind, trackerIds } }`, with no other key, and checks that its JSON is at most `scriptResultMaxBytes`. A refusal has no Intents.
- **Typed refusal.** `noData` says that the data for the question is not there. A refusal has no values. Its kinds are `no_tracker` (no Tracker holds what the question asks) and `before_first_entry` (the question asks about a period before the first entry of a Tracker). Its `trackerIds` must be declared sources, else the run is `invalid_outcome`, so a refusal never carries other text. The tool text tells the model to return `noData` each time it would say that it has no data, to tell the Owner with no number, and to run no other Script for that question.

## Script failure kinds

- A failed run gives `ScriptFailed` with one kind: `network_blocked`, `cpu_limit`, `subrequest_limit`, `timed_out`, `script_threw`, or `invalid_outcome`. It is not a Turn failure kind: the Turn goes on.
- The runtime gives no error codes. `failureKindOfMessage` maps the message text: "not permitted to access the internet" (from `fetch()` and from `connect()` of `cloudflare:sockets`) is `network_blocked`, "exceeded CPU time limit" is `cpu_limit`, "Too many subrequests" is `subrequest_limit`, and any other thrown error is `script_threw`.
- `timed_out` comes from a wall timeout: the Turn deadline for a run in a Turn with a deadline (the Owner message Turn and the Job Turn), else `scriptWallMillis` (a Trigger check). It stops only a Script that waits. A CPU loop blocks the Personal Agent until `cpuMs` stops it, about `cpuMs` plus 2 s in production.
- `invalid_outcome` is a result of the wrong shape or size, a result with both `values` and `noData`, a refusal that names a Tracker that the sources do not declare, or more than `maxIntentsPerRun` Intents. No Intent of an `invalid_outcome` run runs.
- The model gets each failure as a tool error with the kind and what to change, so it can write the Script again. A failed `untrusted` run instead gives a normal result with `failed`, the same text inside the Untrusted Content marker, because a thrown message can hold row text and only a normal result makes the Turn `untrusted`.

## Limits

Values of the Behavior Config ([0107](../decisions/0107-code-mode-and-read-only-compute.md) section 4):

| Value | Now | Bounds |
| --- | --- | --- |
| `scriptCpuMillis` | 50 | CPU time of one run (`cpuMs`) |
| `scriptReadCalls` | 50 | binding RPC calls of one run (`subRequests`) |
| `scriptWallMillis` | 2000 | wall time of a Script that waits, in a run with no Turn deadline |
| `scriptResultMaxBytes` | 32768 | the encoded outcome |
| `scriptSnapshotMaxRows` | 10000 | rows of all snapshots of one run |
| `maxScriptRunsPerTurn` | 4 | runs of one tool set (one reply) |
| `maxIntentsPerRun` | 10 | Intents of one run, the same as the call limit of a Batch |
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

- **Turn kind.** The main Conversation (the Owner message Turn and the reply after an answer) and the Job Turn of a Background Job have it ([Background Jobs](background-jobs.md#job-turn)). Proactive Turns, Scheduled Task Turns, Side Sessions, and `make_proposal` do not.
- **Call class `Read`.** A model call of `run_script` goes through the Call Runner like every other tool call ([Approvals and trust](approvals-and-trust.md)); the gate runs a `Read` call at once. It runs outside the transaction of the tool call, so the Usage row of a run stays when the run fails.
- **Fixed bytes.** The typed API declaration is fixed text in the tool description. The Tracker list comes from the Owner Context Block ([Routines](routines.md#tools-and-context)), so the tool definitions stay the same bytes when the Trackers change.
- **Order of checks.** The run count of the reply, then the Owner Cost Limit, then the snapshot read, then one Usage row, then the run.
- **Result for the model.** `{ trackerIds, values, next }`, or `{ trackerIds, noData, next }` for a typed refusal; the `next` of a refusal tells the model to give no number. A run that read an `untrusted` row puts its `noData` inside the Untrusted Content marker like its values. A refusal (run count, cost limit, too many rows) is `{ refused, next }` with the reason, and no run.
- **Result with Intents.** `{ trackerIds, values, intents, next }`: for each Intent, in order, its tool and its outcome: `ran` with the output of the tool, `waits_for_owner` with the Pending Approval id, `refused` with the reason, or `failed` with the reason when the tool ran and failed or its input did not decode. The `next` tells the model that an Intent that waits or was refused is not done.
- **Owner reply.** A normal reply gives only the outcome, with no origin line. The `run_script` call and its result are stored in the Conversation like other tool calls, with the Stub rules, so a later "how did you compute that?" explains from the Script.

## Intents

- **What an Intent is.** A typed call that a Script returns as data: `{ tool, input }`, a tool of the tool set of the Turn and its input, exactly as the model would call it. The Script runs nothing.
- **One path.** After a run with `values`, code gives each Intent to the Call Runner (`run`, [Approvals and trust](approvals-and-trust.md#the-call-runner)) with the exact values of the Script and no model copy. It gets the same input decode, gate decision, value source, Grant cover, Auto-review, card, Outbox, Receipt, and change limit as the same model call. A Script value that is not in the Owner words is `Outside`, as a model value is. No gate rule is for Intents.
- **Refused before the Call Runner.** An Intent for `run_script`, or for a tool that the tool set of the Turn does not have, is `refused` and is not stored as a call.
- **Taint before the first Intent.** When the run is `untrusted`, code gives its marked result to the Turn trust before the first Intent, so the Intents are decided with `readOutsideText`, and after an `untrusted` File extract with the File text rules of [0106](../decisions/0106-file-intake.md) section 4. Nothing lowers the Trust Level.
- **Each Intent is its own call.** Its call id is the `run_script` call id with `-intent-<n>`. A call that runs is recorded in the Turn progress by its own tool; a call that waits or is refused by the gate is recorded with the waiting text or its `execution-denied` reason, as the closed model call is. When the Turn keeps its steps, each Intent call goes right after the result of its `run_script` call (`intent-steps.ts`), so the Receipt rules, the Undo button, the Conversation, and recovery after a reset treat it as any call of the Turn.
- **Card.** A call that waits gets its card from the card maker of the Turn (`askOwner` of the Turn gate), the same function that makes the card of a model call. The Approval tap runs it from the Pending Approval like any card.

## Script reads

Decided in [decision 0112](../decisions/0112-composed-reads.md). This section holds what is built: reads of MCP services in an Owner message Turn ([#888](https://github.com/kacperborowieckb/billy/issues/888)) and in a Job Turn ([#890](https://github.com/kacperborowieckb/billy/issues/890)), and reads of the web ([#889](https://github.com/kacperborowieckb/billy/issues/889)).

- **`api.call(tool, input)`.** In a Turn with a deadline, a Script reads a connected service with `api.call("call_mcp_tool", input)` and the web with `api.call("search_web", input)` and `api.call("read_page", input)`, the same input as the model call. Only a call of class `Read` runs. Each other tool, and a `call_mcp_tool` call of another class, gives `refused` with the reason `make_it_an_intent`, and nothing runs.
- **When the model uses it.** The tool text of `run_script` and one line of the system text tell the model: for 3 or more reads of one kind (`call_mcp_tool`, `search_web`, or `read_page`), make the reads in one Script with `api.call` and return only the values; make 1 or 2 reads itself ([#897](https://github.com/kacperborowieckb/billy/issues/897)). For a question about each item of a set in a connected service or on the web (which items have or do not have a value, compare, count, rank, average), the model gets the full set first with a search, list, or query read, then reads each item in one Script and computes the answer in code, never from the snippets of a search or a search for the word of the value. This text names no service ([#900](https://github.com/kacperborowieckb/billy/issues/900)). To take a value from the text of a read, the tool text tells the Script to match it loosely and, when a match finds nothing, to return the text around the key word. The tool text is a constant, so the API declaration prefix stays the same bytes across Turns.
- **RPC target.** The Personal Agent gives the Script one RPC target for the run in the call argument (`ScriptReadTarget`). The Dynamic Worker keeps `globalOutbound: null` and no `env`. With no RPC target (a Trigger check), `api.call` gives `refused` with `not_in_turn`.
- **One gate path, decide only.** Each read goes to `runRead` of the Call Runner of the Turn: the input decode, the chosen input, the same settled decision as the same model call (value source, Grant, review), the run, the Usage row, the Journal Entry, and the ids that code read. A decision that would ask the Owner gives `needs_owner` and makes no Pending Approval and no card. A Deny gives `refused` with its deny code. A Script read is not stored in the Conversation, and it makes no connect button and no server-question card.
- **Job Turn.** A Script read of a Job Turn gets the decision of the same model call of the Job Turn. A read that would make a job card gives `needs_owner`, and the Script makes no card. A read that the Job Turn denies gives `refused` with the deny code. A read tool runs with the Event id of the Job Turn, so each Usage row of a Script read counts in the cost of the job ([Background Jobs](background-jobs.md#job-limits)).
- **Outcome to the Script**, a value and never a thrown error:
  - `{ status: "ok", text, data }`: for `call_mcp_tool`, the full result text, and the structured result or the parsed JSON of the text, else `null` (the shape of `api.readResult` of a Trigger). For `search_web`, `data` is `{ provider, results: [{ url, title, description }] }`. For `read_page`, `data` is `{ url, markdown, truncated, characterCount }`: the final URL and the Markdown cut at `pageReadMaxCharacters`, the same text as the model call gets. For both, `text` is the JSON of `data`, with no Untrusted Content marker.
  - `{ status: "needs_owner" }`: the gate would ask the Owner, or the service asks the Owner a question.
  - `{ status: "refused", reason }`: `make_it_an_intent`, `not_in_turn`, `invalid_input`, `tool_refused` (the tool refused the call, for example a changed tool definition), or a deny code.
  - `{ status: "failed", kind }`: for `call_mcp_tool`, `timed_out`, `failed`, `not_connected`, `needs_sign_in`, `insufficient_scope`, `input_unsupported`, or `service_error`. For `search_web`, the Web Search failure reason (`timed_out`, `http_error`, `request_failed`, `invalid_response`, `binding_unavailable`). For `read_page`, the page read failure reason (`blocked`, `rate_limited`, `page_error`, `timed_out`, `request_failed`, `invalid_response`, `binding_unavailable`), or `empty` for a page with no text.
- **Taint at once.** Code gives each read result to the Turn trust right after the read, so the next read of the same run is decided with `readOutsideText` and the Source Connections. A Connection, `web-search`, or `page:<host>` of the final URL that gave a result is a Source Connection of the Turn, except after a bounded read. A URL in a `search_web` or `read_page` result is a Found URL of the Turn, so "search, then read the top pages" runs with no tap; after outside text, a `read_page` call of a URL that is not a Found URL gives `needs_owner` in an Owner message Turn and `refused` with `url_not_found` in a Job Turn, as the model call of that Turn, and Browser Run gets no call. The reply row of the Turn stores only the Source Connections of the model calls, so a Source Connection of a Script read does not carry over to a later Turn (the later gate is stricter, not looser). When the snapshot of the run is `untrusted`, code marks the Turn trust before the first read. A run with any outside result is `untrusted`: its values go inside the Untrusted Content marker, and its Intents are decided with that Turn trust. Ids of a read result count as ids that code read.
- **Wall time.** A run in a Turn with a deadline waits until the Turn deadline (`turnTimeLimitMillis` for the Owner message Turn, `jobTurnTimeLimitMillis` for the Job Turn), not `scriptWallMillis`. The Job Turn deadline is set when the Job Turn opens, and the tool host and the model calls of that Job Turn use the same deadline. `scriptReadCalls` counts each `api.call`.
- **Usage.** Each `search_web` and `read_page` read writes its `web_search` or `page_read` Usage row, as the model call does, so the Owner Cost Limit counts it. `run_script` checks the Owner Cost Limit before each run.
- **Proof.** The smoke Eval Cases with a recorded Notion server and the steps of the real Instance proof are built ([#891](https://github.com/kacperborowieckb/billy/issues/891)). They do not pass yet: the `primary` route model makes each read itself and calls no `run_script` ([#897](https://github.com/kacperborowieckb/billy/issues/897)). The Notion step of the real Instance proof needs the sign-in of the repository owner.

## Stored Scripts

Accepted in [decision 0113](../decisions/0113-standing-permission-over-typed-effects.md), not built. The tickets of [#906](https://github.com/kacperborowieckb/billy/issues/906) build it.

- **A Stored Script version freezes** the Script, its declared reads, its manifest (the tools that it may call, each with the bounds that it may use), its start (a Schedule with the Action `RunStoredScript`, or a Trigger fire), its label, and the stored goal in the Owner words. It shares the frozen-version model and the frozen read of a Trigger version ([Triggers](triggers.md)).
- **No model in a run.** A run reads its declared reads, computes, and gives its Intents to the Call Runner. Code sends the Receipt lines in one message. A throw, a failed read, or a refused Intent gives one plain line with no model call.
- **Confinement.** The Call Runner refuses an Intent of a tool that the manifest does not hold, and an Intent with a value outside a manifest bound.
- **Authority.** The card gives none. Only a Grant or the Undoable rule lets an Intent change things with no tap ([Approvals and trust](approvals-and-trust.md#standing-permission-over-typed-effects)). Another Intent inside the manifest waits for a tap on a card that code sends, with the 7-day expiry of a job card.
- **Setup.** The model writes the Script in an Owner message Turn. Code runs a dry run on the real data with one `script_run` Usage row, then sends one card whose text code writes from the manifest: the manifest line and the Grant lines that it needs, and the Owner chooses each line. A Look card comes first when the source rule asks for the dry run read. Setup is allowed after `untrusted` history. A Grant line shows only when code finds each of its bound values in the Owner words of the setup or change Turn ([Approvals and trust](approvals-and-trust.md#standing-permission-over-typed-effects)).
- **Controls.** The tool `stored_scripts` has `set_up`, `list`, `pause`, `resume`, `change`, and `stop`, with the call classes of the `triggers` tool. Each change is a new version with its own card. A Revoke of a Grant does not pause or stop a Stored Script.
- **Records.** A stable Script id, a `script_run` Usage row for each run, the Owner Cost Limit, read records for Forget, and the Trace with no copy of outside text. Each new store gets its storage manifest entry, its Forget step, and a deletion test in the same PR.
- **Not in a Background Job.**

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

- The Trace of the Turn keeps, on the tool call of each run, `scriptRun`: the Script, the declared sources, the row ids (Trackers and entries), the row count, the snapshot hash, the outcome, the Script failure kind and message, the limits used, the Trust Level, the run time, and the Intents (call id, tool, input, outcome, reason, and Pending Approval id). It copies no rows. Retention follows `traceRetentionDays` with the Trace.
- For each Script read, `scriptRun.reads` keeps the call id, the tool, the destination (the catalog id, `web-search`, or `page:<host>` of the input URL), the stored input by the Stub rule of the tool (Bounded arguments only), the gate decision, the status, the reason code or failure kind, the size in bytes, and the SHA-256 of the result text. It keeps no result text and no free-text argument.
- The Trace skeleton shows only the `run_script` call, its Script failure kind (`scriptFailure`), its Intent outcomes (`intentOutcomes`), and the tool names of its reads (`scriptReadTools`), with no Script, input, or result.
- A reset during the Turn loses the `scriptRun` record of the runs before it; the stored tool call stays.

## Storage and Forget

- `SCRIPT_LOADER` has a manifest entry with no Owner content: the isolate and the read binding keep no state after a run. The Trace and the Conversation keep the Script.
- A Forget of a Routine removes the Trace of a run that read its Tracker (`turn_traces` is found by its record) and redacts the stored `run_script` call and its result, which name the Tracker ids ([Storage and Forget](storage-and-forget.md)).
- A Forget of a Note finds the Turn of a run that read it by the Note id in the Trace, and redacts the Turn. A Forget of a File finds it through `file_text_reads`, also after the Trace is gone.
- **File text.** Before a run, code records a File text read for the Turn for each File behind the row ids of the run: a File that the run read, and the File of each row that is a copy of a File (`file_record_copies`). The rule covers each kind of source, because it reads all row ids of the run. A Forget of the File then redacts the stored `run_script` call and its result, and deletes the Trace, also after the Trace no longer names the row ids. A Note that the same Turn captures becomes a copy of the File.
- **Read records.** Before a run, code writes one row of `script_run_reads` (Turn Event id, record id) for each Tracker, entry, Note, and File that the run read. A result can hold the text of a record and not its id, for example a Note text. The reference scan finds the Turn by this row after the Trace is gone, so a Forget of the record redacts the stored `run_script` call and its result. A Forget deletes the rows of the Turn. Journal sequences are not recorded, because a Forget never picks a Journal Entry.
- **Intents.** Intents add no store. Each Intent call and its result are Conversation rows of the Turn of the run, its card is a Pending Approval, and its Trace entry is in the `scriptRun` of the run. The reference scan that finds the Turn of the run (by the Trace, `file_text_reads`, or `script_run_reads`) redacts the Intent calls with the `run_script` call, so a Forget of a record that a Script read leaves no Intent that copied its text. A change that an Intent made (for example a new Note) is an Owner record like the same change of the model.
- **Export.** The stored `run_script` calls and results leave with the Conversation rows. The Trace exports only the `scriptRun` field of its tool calls (export `fields`), so the Script of an `untrusted` Turn, which the Conversation does not keep, also leaves.

## Known limits

- The tool calls of the Trace are the calls of the model: an Intent or a Script read is in the Trace only inside the `scriptRun` of its `run_script` call.
- A Script read is not replayable: the hash shows only that a result changed.
- A read that the Script starts and does not wait for can end after the run, and then its Trace record is not kept. Its Journal Entry and its taint of the Turn stay.
- The Turn deadline is shared: a Script that waits for slow reads leaves less time for the rest of the Turn.
- Taint is by snapshot, not by the rows that the Script returned: one forwarded Note makes each run over Notes `untrusted`.
- `maxScriptRunsPerTurn` counts the runs of one tool set. A restart of the Turn keeps the count; an Approval answer builds a new tool set.

## Why

- Numbers about the Owner's records come from code. A Script answers the questions that the query language cannot, and the probe showed that the `primary` route model writes correct Scripts ([0107](../decisions/0107-code-mode-and-read-only-compute.md)).
- Only `cpuMs` stops a CPU loop, so Billy owns a plain Worker Loader runner with its own limits, typed failures, and outcome decode.
- Frozen snapshots and a hash with row ids make a run replayable with no hidden copy of Owner data.
