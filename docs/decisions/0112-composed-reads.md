# 0112: A Script reads connected services and the web through the Call Runner, with the same live gate decision as the model

Status: accepted

Partly superseded: [0125](0125-own-accounts-together-and-the-web-after-private-text.md): an own account read also adds no Source Connection, and a read of a Connection closes the web for the next `search_web` of the run.

Date: 2026-12-11

Issue [#887](https://github.com/kacperborowieckb/billy/issues/887), spec [#886](https://github.com/kacperborowieckb/billy/issues/886), umbrella [#565](https://github.com/kacperborowieckb/billy/issues/565) (phase 3). The repository owner grilled the spec on 2026-12-11 (Q1 to Q6). A rule that the spec does not decide has the mark "chosen in this record". Terms follow [CONTEXT.md](../../CONTEXT.md).

This record has no code. Its rules are accepted but not true in code until the tickets of #886 are built. [Code mode](../areas/code-mode.md#script-reads) says which rules are built. This is step 2 of [0107](0107-code-mode-and-read-only-compute.md) section 3.

It follows these records:

- [0089](0089-forget-contract-and-storage-manifest.md): the storage manifest and Forget.
- [0090](0090-owner-cost-limit.md): the Owner Cost Limit.
- [0093](0093-bounded-read-adds-no-source.md): a bounded read adds no Source Connection.
- [0101](0101-one-call-class.md): the call class.
- [0102](0102-gate-decides-by-value-source.md): the gate decides from the value source.
- [0103](0103-no-tool-exceptions-in-the-gate.md): the gate has no rule for one tool.
- [0107](0107-code-mode-and-read-only-compute.md): code mode, the Script runner, and the Call Runner.
- [0108](0108-background-job.md): Background Jobs and the Job Turn.
- [0109](0109-trigger.md): the Trigger and its frozen read.
- [0110](0110-web-search-ships-exa.md): Web Search.
- [0111](0111-page-read-and-found-url.md): the Page read and the Found URL rule.

The section [What this changes in earlier records](#what-this-changes-in-earlier-records) names each rule that it changes.

## Facts that the decision uses

- The Owner asks questions that need many reads of connected services and the web: "Which Notion pages have no summary?", "Which meetings next week have no agenda page?", "Find the 5 best reviews of this phone and compare their prices".
- Today the model makes each read itself. Each full result goes into the context of the model, so a question over 20 pages is slow, costly, and often stops at the step limit or the Turn time limit. The model then compares the results in its own text, and numbers and lists from model text are not exact (vision principle 5).
- A Script runs in a Dynamic Worker with no `env` and `globalOutbound: null`. It reaches only what the Personal Agent gives it as the argument of the call (the read binding of the Snapshot, [code mode](../areas/code-mode.md#parts)). An RPC target in that argument is the same kind of reach.
- `subRequests` counts binding RPC calls, so each call of a Script to an RPC target counts against `scriptReadCalls` (50).
- The MCP Hub runs the calls of one Connection one at a time.
- `search_web` and `read_page` each write a Usage row, and the Owner Cost Limit counts it ([0110](0110-web-search-ships-exa.md), [0111](0111-page-read-and-found-url.md)). A Job Turn counts the cost in its job.
- The Turn deadlines are Behavior Config values: `turnTimeLimitMillis` (90 s) for an Owner message Turn and `jobTurnTimeLimitMillis` (5 min) for a Job Turn. `scriptWallMillis` is 2 s.
- A Trigger already reads one frozen MCP call and gives its condition Script `api.readResult` as `{ text, data }` ([Triggers](../areas/triggers.md)).

## Decision

**A Script can read connected services and the web, under the same gate as the model.**

### 1. Terms

- **Script read**: a read call that a Script makes through `api.call`. It goes through the Call Runner and gets the live gate decision of the same call of the model, at the time that the Script makes it. It never asks the Owner.

### 2. The `api.call` read

- `api.call(tool, input)` takes the name of a tool and its input. It runs only these tools of the tool set of the Turn kind:
  - `call_mcp_tool` when the call class of the call is `Read` ([0101](0101-one-call-class.md)),
  - `search_web`,
  - `read_page`.
- Each other tool, and a `call_mcp_tool` call of another call class, gives `refused` with the reason "make it an Intent". Nothing runs.
- **The RPC target.** The Personal Agent gives the Script one RPC target for the run, as part of the call argument, the same way as the read binding of the Snapshot. The Dynamic Worker still has no `env` and no network (`globalOutbound: null`).
- **One gate path.** Each call goes through the Call Runner: the input decode, the chosen input (for example the chosen `connection` of `call_mcp_tool`), the gate decision from the value source, the run, the Usage row, the Journal Entry, the ids that code read, and the call log. There is no second gate path and no gate rule for a Script read ([0103](0103-no-tool-exceptions-in-the-gate.md)).
- **Decide only, never ask.** A Script read uses a mode of the Call Runner in which a decision that would ask the Owner makes no Pending Approval and no card. The call does not run.
- **Job Turn.** A Script read of a Job Turn gets the decision of the same model call of the Job Turn. A call that would make a job card gives `needs_owner`. A call that the Job Turn denies, for example a `read_page` with a URL that is not found after outside text ([0111](0111-page-read-and-found-url.md)), gives `refused` with the reason of the denial.
- **Outcome to the Script.** A returned value, never a thrown error, so a Script can go on with partial data:
  - `{ status: "ok", text, data }`: `text` is the result text, and `data` is the structured result or the parsed JSON, else `null`. This is the shape of `api.readResult` of a Trigger.
  - `{ status: "needs_owner" }`: the gate would ask the Owner.
  - `{ status: "refused", reason }`: the gate or the tool refused the call. The reason is a fixed code with no outside text.
  - `{ status: "failed", kind }`: the call failed. The kind is a fixed failure kind of the tool, for example `blocked` of a Page read.
- **Tool text.** The tool text of `run_script` adds `api.call` to the fixed API declaration, so the prefix stays the same bytes. It tells the model:
  - When it does not know the shape of a result, make one call itself first.
  - On `needs_owner`, make that call itself, so that the Owner taps, and then run the Script again.

### 3. Gate and taint

The rules of the gate do not change. They apply to a new caller:

- In a run that read no outside text, each `Read` call runs.
- The first outside result of a Script read sets `readOutsideText` for the run and the Turn at once, so the next Script read of the same Script is decided with it.
- A Connection, `web-search`, or `page:<host>` that gave a result is a Source Connection of the Turn, except after a bounded read ([0093](0093-bounded-read-adds-no-source.md)).
- A bounded read runs to any Connection. An id that a Script read gets counts as an id that code read.
- A URL in a `search_web` or `read_page` result of a Script read is a Found URL of the run, so "search, then read the top pages" runs with no tap. A URL that the Script builds is not found, so after outside text its `read_page` gives `needs_owner`.
- A run with any outside result is `untrusted`, as a run with an `untrusted` Snapshot row is now. The values for the model are inside the Untrusted Content marker, and the Turn becomes `untrusted`.
- The Intents of the run go through the Call Runner after the run, decided with `readOutsideText` and the Source Connections of the run.

### 4. Where

- The Owner message Turn and the Job Turn get `api.call`. Each has `run_script` now.
- The condition Script of a Trigger keeps its one frozen read that the Owner approved on the card, and gets no `api.call`.
- Side Sessions get no `run_script` ([0107](0107-code-mode-and-read-only-compute.md) principle 8).

### 5. Limits

- **No new limit.** The bounds that exist cover Script reads:
  - `scriptReadCalls` (50, the `subRequests` limit) counts each binding call, so it also counts each `api.call`.
  - The MCP Hub runs the calls of one Connection one at a time.
  - Each `search_web` and `read_page` call writes its Usage row, and the Owner Cost Limit counts it. A Job Turn counts it in the cost of its job.
  - `scriptCpuMillis` still bounds CPU.
- **Wall time.** A run in an Owner message Turn or a Job Turn can wait until the deadline of its Turn (`turnTimeLimitMillis` or `jobTurnTimeLimitMillis`), not `scriptWallMillis`. A Trigger check keeps `scriptWallMillis`, because it has no `api.call`.
- If real Usage shows a problem, a limit is added then.

### 6. Trace, Usage, Journal, and Forget

- **No stored copy of outside results.** The result text lives only in the run.
- **Trace.** The Trace of the run keeps, for each Script read:
  - the tool,
  - the destination (catalog id, `web-search`, or `page:<host>`),
  - the Bounded arguments by the Stub rule of `call_mcp_tool`,
  - the gate decision,
  - the status,
  - the size,
  - a hash (SHA-256, as the Snapshot hash; chosen in this record) of the result text.

  It keeps no result text and no free-text argument, the same rule as for Web Search in the Trace. The Trace skeleton adds the tool names.

- **Conversation.** The values of the Script in the Conversation follow the Stub rules that exist: an `untrusted` run is stored as a Stub.
- **Usage and Journal.** A Script read gets the same rows as the same call of the model, from the Call Runner. The `script_run` Usage row does not change.
- **Forget.** There is no new store. The storage manifest does not change.

### 7. Order of the tickets

1. This record ([#887](https://github.com/kacperborowieckb/billy/issues/887)).
2. `api.call` for MCP reads in the Owner message Turn: the RPC target, the decide-only mode of the Call Runner, the outcome shape, taint and Source Connections, ids that code read, the Trace record, and the wall time ([#888](https://github.com/kacperborowieckb/billy/issues/888)).
3. `search_web` and `read_page` through `api.call`, with the Found URL rule ([#889](https://github.com/kacperborowieckb/billy/issues/889)).
4. `api.call` in the Job Turn ([#890](https://github.com/kacperborowieckb/billy/issues/890)).
5. Real Instance proof and smoke Eval Cases ([#891](https://github.com/kacperborowieckb/billy/issues/891)).

Each ticket updates [code mode](../areas/code-mode.md) and runs `pnpm verify`.

## What this changes in earlier records

- [0107](0107-code-mode-and-read-only-compute.md):
  - **Principle 2 (No network).** "Only bounded-value reads bind directly. A free-text read of a Connection is egress, so it is an Intent" becomes: each Script read gets the live gate decision of the same call of the model, through the Call Runner. The source rule, the bounded read, and the Found URL rule decide as they do for the model. A read that would ask the Owner does not run, shows no card, and gives the Script `needs_owner`. The isolate keeps `globalOutbound: null`.
  - **Section 3, the row of step 2.** "Read bindings over Connections, through the MCP Hub. Bounded-value reads only. A free-text read is an Intent." becomes: `api.call` for `call_mcp_tool` reads, `search_web`, and `read_page`, through the Call Runner, in the Owner message Turn and the Job Turn.
  - **Section 3, the row of step 5.** A URL that the Script builds is not a Found URL, so after outside text the gate decides it as it decides the same model call: `needs_owner` in place of a card. It is no longer only an Intent or an allowlist.
  - **Section 1 (Script) and principle 5 (Frozen snapshots).** A Script reads frozen Snapshots of its declared sources, and in an Owner message Turn and a Job Turn also makes live Script reads. A Script read is not a Snapshot.
  - **Section 4 (`scriptWallMillis`).** A run in an Owner message Turn or a Job Turn waits until the deadline of its Turn. `scriptWallMillis` bounds only a Trigger check.
  - **Section 8 (Callers).** Script reads are a caller of the Call Runner, in the decide-only mode.
  - **Principle 10 (Replayable Trace).** A Script read is not replayable: the Trace keeps its hash and no result text.
- [0111](0111-page-read-and-found-url.md), **Considered options ("A page source for `run_script`").** A Script can read a page through `api.call`. A URL that a Script builds is free text, so the Found URL rule decides it, as for the model.
- [0089](0089-forget-contract-and-storage-manifest.md), [0090](0090-owner-cost-limit.md), [0093](0093-bounded-read-adds-no-source.md), [0101](0101-one-call-class.md), [0102](0102-gate-decides-by-value-source.md), [0103](0103-no-tool-exceptions-in-the-gate.md), [0108](0108-background-job.md), and [0109](0109-trigger.md): no rule changes. Each gets a new caller of its rules.

## Why

- **One gate for the model and the Script.** A Script that gets the same live gate decision as the model never gets more power than the model (user story 2). An Intent for each free-text read would give the Owner a card for each page of a question over 20 pages, and the Script could not use the result.
- **Never ask inside a Script.** A Script never pauses ([0107](0107-code-mode-and-read-only-compute.md) section 4). A card in the middle of a run would need a paused run with state that Forget and the Trace must follow. `needs_owner` lets the model make the one call that needs a tap, and then run the Script again.
- **A typed outcome, not an error.** A Script over many reads can go on with the reads that ran and tell the model which did not.
- **Taint at once.** The next read of the same run is decided with what the run read before, so an injected instruction in a read result cannot steer a later read of the same Script.
- **No new limit.** The read-call limit, the MCP Hub queue, the Usage rows, and the Owner Cost Limit bound Script reads. The owner asked whether limits are needed; the existing bounds cover them (Q4).
- **The Turn deadline as the wall time.** A Script that reads 20 pages waits for the network. `scriptWallMillis` (2 s) is for a Script that reads frozen rows. The Turn deadline already bounds a Turn that the model runs with the same reads.
- **No stored copy.** A copy of outside results would be a store that Forget must find. A hash shows what the run read, with no text.

## Rejected options

- **Bounded-value reads only, and a free-text read as an Intent** (0107 principle 2 as it was). It cannot answer the questions of the spec in one step. Rejected in the grilling (Q1).
- **One binding for each tool** (`api.mcp`, `api.search`, `api.page`). Three shapes and three code paths for one gate. Rejected in the grilling (Q2): one general `api.call`.
- **A card or a pause inside a Script.** See [Why](#why).
- **`api.call` in a Trigger condition Script or in a Side Session.** A Trigger check runs with no model and no Owner, on a frozen read that the Owner approved. A Side Session has no `run_script` ([0107](0107-code-mode-and-read-only-compute.md) principle 8). Rejected in the grilling (Q3).
- **New limits for Script reads** (a cap of reads, of pages, or of cost for each run). No measured need. Rejected in the grilling (Q4).
- **Output schemas or examples in Reviewed Profiles.** The model makes one call itself when it does not know the shape (Q5). Later, in the tuning phase, if Scripts often fail on the shape.
- **A stored copy of outside results for replay.** Rejected in the grilling (Q6).
- **Writes from a Script.** A change stays an Intent.

## Known limits

- A Script read is not replayable. The hash shows only that a result changed.
- A run that waits for many slow reads stops at the Turn deadline with `timed_out`, and the reads that ran give no values to the model.
- The Turn deadline is shared: a long Script leaves less time for the rest of the Turn.
- `cpuMs` and `subRequests` are not enforced locally, so `subrequest_limit` with `api.call` is proved only on the deployed dev Worker.
- A Script that reads the same Connection many times waits in the queue of the MCP Hub.
- The model must make a call itself first when it does not know the shape of a result. That costs one step.

## Verification

Each ticket adds the checks of its part and runs `pnpm verify`. [The agent guide](../verification/agent.md#code-mode-later-tickets) lists them. The highest risk is a gate bypass: a Script read runs a call that the same model call could not run, for example a text read to a Connection that is not a source after outside text, or a URL that is not found.

## Rollback

No code depends on this record yet. A rollback before the first code replaces this record with a new one. After the code, a rollback removes `api.call` from the tool text and the RPC target. There is no new store, so no migration and no Forget path.

## Revisit if

- Real Usage shows Script reads that cost too much or take too long. Then add a limit.
- Scripts often fail on the shape of a result. Then add output schemas or examples to the Reviewed Profiles.
- An Eval Case or an Owner report shows an injected instruction that steers a Script read.
- A Trigger or a Side Session needs live reads.
