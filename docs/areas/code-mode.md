# Code mode

The design is [decision 0107](../decisions/0107-code-mode-and-read-only-compute.md). The code is in `apps/agent/src/code-mode`. This doc holds the rules that the first slice builds: a Script over Tracker snapshots, end to end (issue [#743](https://github.com/kacperborowieckb/billy/issues/743)). Each later ticket of [#192](https://github.com/kacperborowieckb/billy/issues/192) updates it.

## Parts

- **Script runner** (`script-runner.ts`): the Effect service `ScriptRunner`. It loads a Script on Worker Loader (binding `SCRIPT_LOADER`) with `globalOutbound: null`, `limits: { cpuMs, subRequests }`, and the pinned compatibility date `2026-11-13`, and calls the Script entry once over RPC.
- **Read binding** (`tracker-snapshot.ts`): the `WorkerEntrypoint` `TrackerSnapshot`, a top-level export of the Worker. Its `props` hold the frozen rows of one run. The Personal Agent makes it with `ctx.exports.TrackerSnapshot({ props })`.
- **Snapshot read** (`script-sources.ts`): reads the frozen rows of the declared sources before the run, counts them, and hashes them.
- **The tool** (`run-script-tool.ts`, fixed text in `script-api.ts`): `run_script`.

## The Script

- A Script is plain JavaScript with no types, no import, and no export. It declares `async function run(api)` and returns `{ values }`. Code adds `export default run` and an entry module that builds a frozen `api` over the read binding.
- The `api` has `today` and `timeZone` (of the Owner, UTC when unknown), `trackers()`, `entries(trackerId, range?)`, and `dayStates(trackerId, range?)`. Each call is one binding RPC call, so `subRequests` bounds the read calls of a run. A Tracker that the Script did not declare gives an error.
- **Outcome.** The runner decodes the result with Effect Schema as `{ values: Json }`, and checks that its JSON is at most `scriptResultMaxBytes`. In this slice the outcome has values only; the typed refusal (#744) and Intents (#746) come later.

## Script failure kinds

- A failed run gives `ScriptFailed` with one kind: `network_blocked`, `cpu_limit`, `subrequest_limit`, `timed_out`, `script_threw`, or `invalid_outcome`. It is not a Turn failure kind: the Turn goes on.
- The runtime gives no error codes. `failureKindOfMessage` maps the message text: "not permitted to access the internet" (from `fetch()` and from `connect()` of `cloudflare:sockets`) is `network_blocked`, "exceeded CPU time limit" is `cpu_limit`, "Too many subrequests" is `subrequest_limit`, and any other thrown error is `script_threw`.
- `timed_out` comes from a wall timeout of `scriptWallMillis`. It stops only a Script that waits. A CPU loop blocks the Personal Agent until `cpuMs` stops it, about `cpuMs` plus 2 s in production.
- `invalid_outcome` is a result of the wrong shape or size.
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

- A Script declares `sources: { trackerIds, drafts? }`. The Personal Agent reads, for those Trackers only:
  - **Trackers**: id, name, current version, fields with units, `startedOn` (the day of the first `confirmed` entry, or null), `dayMeaning`, and the Trust Level of the Routine.
  - **Entries**: id, Tracker id and version, day, `loggedAt`, state, values with each number in the unit of its field, and a Trust Level. Only `confirmed` entries unless `drafts` is true.
  - **Day states** from `startedOn` to yesterday, as [Routines](routines.md#day-states) defines them.
- A row whose entry or Routine is `untrusted` is `untrusted`. The run is `untrusted` when it read any `untrusted` row; then code puts the values for the model inside the Untrusted Content marker, so the Turn becomes `untrusted` by the rule of [Approvals and trust](approvals-and-trust.md).
- A run whose rows are more than `scriptSnapshotMaxRows` does not load and gets the reason. An unknown Tracker id is a tool error.
- **Snapshot hash.** SHA-256 of the JSON of the rows, so a replay shows when the data changed after the run.

## The `run_script` tool

- **Turn kind.** Only the main Conversation (the Owner message Turn and the reply after an answer) has it. Proactive Turns, Scheduled Task Turns, Side Sessions, and `make_proposal` do not.
- **Call class `Read`.** A model call of `run_script` goes through the Call Runner like every other tool call ([Approvals and trust](approvals-and-trust.md)); the gate runs a `Read` call at once. It runs outside the transaction of the tool call, so the Usage row of a run stays when the run fails.
- **Fixed bytes.** The typed API declaration is fixed text in the tool description. The Tracker list comes from the Owner Context Block ([Routines](routines.md#tools-and-context)), so the tool definitions stay the same bytes when the Trackers change.
- **Order of checks.** The run count of the reply, then the Owner Cost Limit, then the snapshot read, then one Usage row, then the run.
- **Result for the model.** `{ trackerIds, values, next }`. A refusal (run count, cost limit, too many rows) is `{ refused, next }` with the reason, and no run.
- **Owner reply.** A normal reply gives only the outcome, with no origin line. The `run_script` call and its result are stored in the Conversation like other tool calls, with the Stub rules, so a later "how did you compute that?" explains from the Script.

## Usage and the Owner Cost Limit

- Each run that loads writes one Usage row in `model_usage` with the task `script_run`, no model id, no tokens, and the cost `scriptRunCostUsd`. Code counts each run and does not subtract the runs that the account includes.
- Code checks the [Owner Cost Limit](conversation-and-turns.md#owner-cost-limit) before each run. At a reached window the run does not start, and the model gets the window and its reset time.

## Trace

- The Trace of the Turn keeps, on the tool call of each run, `scriptRun`: the Script, the declared sources, the row ids (Trackers and entries), the row count, the snapshot hash, the outcome, the Script failure kind and message, the limits used, the Trust Level, and the run time. It copies no rows. Retention follows `traceRetentionDays` with the Trace.
- The Trace skeleton shows only the `run_script` call and its Script failure kind (`scriptFailure`), with no Script, input, or result.
- A reset during the Turn loses the `scriptRun` record of the runs before it; the stored tool call stays.

## Storage and Forget

- `SCRIPT_LOADER` has a manifest entry with no Owner content: the isolate and the read binding keep no state after a run. The Trace and the Conversation keep the Script.
- A Forget of a Routine removes the Trace of a run that read its Tracker (`turn_traces` is found by its record) and redacts the stored `run_script` call and its result, which name the Tracker ids ([Storage and Forget](storage-and-forget.md)).

## Known limits

- The typed refusal and its query misses, Notes, File extracts, and Journal Entries as sources, Intents, and the full Forget and export of Script runs are later tickets of #192.
- `maxScriptRunsPerTurn` counts the runs of one tool set. A restart of the Turn keeps the count; an Approval answer builds a new tool set.

## Why

- Numbers about the Owner's records come from code. A Script answers the questions that the query language cannot, and the probe showed that the `primary` route model writes correct Scripts ([0107](../decisions/0107-code-mode-and-read-only-compute.md)).
- Only `cpuMs` stops a CPU loop, so Billy owns a plain Worker Loader runner with its own limits, typed failures, and outcome decode.
- Frozen snapshots and a hash with row ids make a run replayable with no hidden copy of Owner data.
