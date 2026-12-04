# Storage and Forget

The current rules for the storage manifest, which lists every store of the Personal Agent, the MCP Hub, and the Directory. The design of Forget is in [decision 0089](../decisions/0089-forget-contract-and-storage-manifest.md). The manifest, the guard stores, the Forget Plan, the executor, the Tombstone, and the reply are the parts of it. Terms follow [CONTEXT.md](../../CONTEXT.md). The code is in `apps/agent/src/storage-manifest`.

## The manifest

- **One typed list.** `storageManifest` has one entry for each store. A store is a table of the Personal Agent, of the MCP Hub, or of the Directory, a prefix of Durable Object key-value storage, a binding of `wrangler.jsonc`, or an external store.
- **Fields of an entry.** `store`, `scope`, `content`, `forget`, and `export`.
- **`scope`** says how the store keeps one Owner apart: an `owner-column`, one Durable Object for each Owner, a key prefix, or `global` with a reason.
- **`content`** names the fields that can hold Owner content, or says `none` with a reason.
- **`forget`** has one treatment (`delete`, `redact`, `cancel`, or `keep`) and `findBy`, the columns that a Forget searches for ids. A `cancel` also says what happens to the row afterwards (`thenRow`). A `keep` has a reason. An entry whose rows have different kinds can name a different treatment for one row kind (`rowKindTreatments`): the Conversation rows are redacted, and the Summary row is deleted.
- **`export`** is `rows`, or `none` with a reason. The export path itself is a later feature.
- **Directory stores of the Mobile Channel.** `devices`, `pairing_codes`, and `used_owner_proofs` have the treatment `delete` by `owner_id` for Forget-me for the account (`Directory.forgetDevices`). A Forget of picked items does not touch them ([Mobile Channel](mobile-channel.md)).
- **The Display transcript.** The Forget rule of `display_transcript_items` is in [Mobile Channel](mobile-channel.md#forget).
- **External stores** are entries with `keep` and a reason: the Telegram chat, the Connection servers, the logs of AI Gateway and the model provider, the logs of the search provider, and the Worker logs. Analytics Engine and the `AI` binding are entries of their bindings.
- **Platform tables are not stores.** A table that starts with `_cf_` or `sqlite_`, and the shadow tables of a virtual table, have no entry. The virtual table `notes_fts` has one.
- **The agents library.** Its tables (`cf_agents_*` and `cf_agent_tool_runs`) and its key prefix `cf_agents:` have entries with no Owner content. A new version of the library that adds a table fails the test until someone reads the table and adds its entry.

## The test

`test/storage-manifest.test.ts` reads the real stores of a connected Owner: the `sqlite_master` of the migrated Personal Agent, of the MCP Hub, and of the Directory, the keys in both Durable Objects, and the bindings of `wrangler.jsonc`. It fails for a store with no entry and for an entry with no store.

- The key prefixes of the MCP Hub come from `hubKeyPrefixes` (`src/mcp/hub-key-prefixes.ts`), which every key helper of the hub uses. A key that the connected Owner writes with a new prefix fails the test. `control/hub-key-prefixes.test.ts` fails for a literal key prefix anywhere in `src/mcp` (also one that a helper builds) and for a registry prefix that no code uses, so a new or stale prefix cannot skip the registry.
- `storageManifestProblems` also fails for an entry with Owner content and no treatment, for an entry with `content: none` and no reason, for a `keep` or an `export: none` with no reason, for a `cancel` with no `thenRow`, for an external store that is not `keep`, and for two entries of one store.
- A migration that adds a table fails `pnpm verify` until its entry exists.

## The Journal record schema

- A string field of a Journal record is marked with one of four helpers of `journal/journal-field.ts`: `IdText`, `CodeText`, `TimeText`, or `ContentText`.
- A field that can hold Owner text, model text, or text of a service is `ContentText`. A Forget will redact these fields.
- `test/unit/journal-field-marks.test.ts` fails for an unmarked string field.

## The Forget guard

- **The stores.** The table `forget_guard` has one row while a Forget runs and no row at any other time. The row has the Forget id and the Pending Approval id of the plan. The table `forget_runs` has one row for each step of a Forget that is not done (`forget_id`, `step`, `recorded_at`). The column `mcp_read_ids.event_id` holds the Turn Event that read the result id, and it is empty for a row from before the migration.
- **The exceptions.** With a guard row, `journal_entries` accepts an UPDATE that changes `record` only, and `turn_traces` accepts a DELETE of a row newer than the floor of 7 days. Without a guard row, every UPDATE and DELETE that aborted before still aborts, and the retention step still deletes a Trace older than the floor. Every DELETE of a Journal Entry and every UPDATE of a Trace abort in both cases.
- **One writer.** Only `src/forget/forget-guard.ts` opens and closes the guard row. `control/forget-guard-writer.test.ts` fails for any other module that names the guard table, and for any module but the Forget executor (`src/forget/forget-executor.ts`) that imports or calls the writer. The schema and the manifest may name the table.
- **Tests.** `test/forget-guard.test.ts` covers each case with and without a guard row.

## The Forget Plan

- **The tool.** `forget_preview` (`src/forget/forget-preview-tool.ts`) has the Risk Class `read` and the write class `forget_plan`. The model passes the Note ids and Profile entry ids that it picked, at most 50 Notes. The gate denies it in an `untrusted` run and in a run that is not in `AskOwner` mode ([approvals and trust](approvals-and-trust.md)). ([decision 0091](../decisions/0091-forget-preview-stays-in-the-tool-set.md)) The tool itself refuses in a Turn that answers a forwarded message and in the reply Turn after a tap, because the tool set of the main Conversation does not change with the trust of a Burst (a change would break the prompt cache prefix). A Scheduled Task Turn and a Proactive Turn do not have the tool.
- **Expansion.** `src/forget/forget-scope.ts` checks that each id is stored, adds the Schedules that name a picked Note, or whose text holds a picked id, (`schedules.note_id` and `schedule_open_loops`), and lists the active ones as cancelled. It adds the Turns of the `source_event_id` of each picked item and of each Schedule.
- **The reference scan.** `src/forget/reference-scan.ts` reads the `findBy` columns of the Personal Agent tables of the manifest. A row counts when a column holds a forgotten id (`instr`). The Turns of those rows join the plan, and a second scan by the Event ids of the Turns lists their rows in the tables that have an `event_id` or `turn_event_id` column. Open Pending Approvals and pending Events among the rows are listed to be cancelled. The scan skips each row whose Turn is a preview Turn of the same `forget_id`, and each shared Trace part that only such Traces use, so a new preview never counts the records of an earlier one.
- **The caps.** The plan refuses more than 50 Notes and more than 200 Turns, and an id that is not stored. The model gets the reason and no Pending Approval exists.
- **The plan.** The table `forget_plans` has one row for each Forget id: the Pending Approval id, the hash, and the frozen ids and row numbers for each store. The hash is the SHA-256 of the sorted scope. The Pending Approval has the kind `forget_plan`, the Risk Class `needsApproval`, the frozen input `forgetId` and `planHash`, and an expiry of 10 minutes. A new `forget_preview` call replaces an open plan: the Forget id stays, the old Pending Approval is withdrawn (a draft is deleted), and the plan keeps the Event ids of all its preview Turns.
- **The preview.** Code writes it from stored data. It has the Note titles (first line, cut to 60 characters), the counts, the Schedules that it cancels, and the lines that say what stays. The model's text is never in it. It is the Owner Summary of the Pending Approval, and the model reads only a line with counts.

## The Forget executor

- **The tap.** The tool `forget_execute` (`src/forget/forget-execute-tool.ts`) is in the tool set of the run that checks and executes an approved call only. The tool set of the reply Turn after the tap does not have it, so the model never sees it, and the tool refuses a call that has no Owner approval. A tap on Approve runs it in Turn order, as the first work of the next Turn, so no model Turn runs at the same time. Its input is the frozen `forgetId` and `planHash`.
- **The rescan.** The executor runs the expansion and the reference scan again from the picked ids, and skips the records of the preview Turns of its own Forget id. If the result differs from the plan (a Turn read a forgotten Note after the preview), it deletes nothing. It makes a new preview for the same Forget id (`continuesForgetId`), and the Owner must tap again. If a picked item is gone, or the set grew past the caps of 50 Notes and 200 Turns, it deletes nothing and makes no preview. The model tells the Owner and asks what to forget.
- **One transaction.** `src/forget/forget-executor.ts` opens the guard, cancels the open work, applies each treatment, writes the Tombstone, and closes the guard in one transaction of the Durable Object storage. An error rolls back the whole Forget.
- **Cancel.** Each open Pending Approval that the scan finds (the scan reads its id, Turn, frozen input, Proposal, Server Question, and result) becomes `withdrawn`, and each pending Event becomes `done`. Then both are redacted. The Schedules of the plan are deleted, and the alarm is moved after the transaction.
- **The treatments.** `src/forget/forget-treatments.ts` maps each table of the Personal Agent with a treatment and columns to search to code. Such a table with no code fails `test/unit/forget-treatments.test.ts`. A `delete` removes the rows of the plan. A Note, a Profile entry, or a Schedule is deleted only when its id is one of the picked or expanded ids, so a Note that a redacted Turn captured for another reason stays. A `redact` writes a Stub: the Conversation rows get the text "Forgotten", a Journal record gets "Forgotten" in each field marked `content` and "forgotten" in place of each forgotten id, an Event of the inbox and the Events that a redacted Turn answered lose their text, and a Pending Approval loses its summary, its question, its answer, and its result, and its frozen input unless it is the Forget Plan itself, whose frozen input holds only the Forget id and the hash. Its kind and times stay.
- **Also removed.** The Summary, each Owner Context Block version that holds a forgotten Profile entry, the Trace parts that no Trace uses any more, the rows of `mcp_read_ids` with no Event (they cannot be tied to a Turn), and each row of `forget_plans` that names a forgotten id, so a plan that the Owner rejected or let expire keeps no id. A Forget with an open step cannot start again for the same ids, because those ids are gone: the preview refuses an unknown id.
- **The prompt cache.** A Forget changes the Conversation rows and deletes the Summary, so the executor marks the history break `stub_in_turn_before` for the main Conversation. The next call is a planned miss with that reason, unless a reason that ranks higher applies (cache lifetime, a deploy, or a change of the Owner Context Block), so it is never an unexplained miss. A new reason would need a migration of the check on `prefix_cache_sessions`.
- **The Tombstone.** One Journal Entry `Forgotten` with the Forget id, the time, the Pending Approval id, the count of rows for each store and treatment (the redaction of the Approvals of stale plans is not counted), the ids of the deleted Notes, Profile entries, and Schedules, and the names of the steps that are still open. It holds no title, no text, and no Event id of a redacted Turn. Its `eventId` is the Event of the press.
- **The reply.** Code writes it (`src/forget/forget-reply.ts`). It says by count what was deleted and cancelled, names each open step, and lists what stays: the Telegram chat, the data at a Connection, the logs of the model provider and of the search provider, and the copies with no id. It never says "everything". The Conversation gets one Receipt row for it and no undo item. If the executor did not forget (a new preview, or a failure), the model answers from the outcome.
- **Steps outside the Personal Agent.** A `ForgetStep` (`src/forget/forget-steps.ts`) has a name and an idempotent run. The transaction writes one row of `forget_runs` for each step. Each alarm of the agent runs the open steps. While a step is open, a retry is due on a 5 minute boundary after the oldest open step was recorded (`forgetStepRetryMinutes`). The agent has one alarm for the earliest due work, so a retry can wait for earlier work. When a step ends, code appends the Journal Entry `ForgetStepDone` and removes the row. The Tombstone is never changed. No store outside the Personal Agent needs a step today, so the list of steps is empty. A new store of that kind adds its step in the same PR as its manifest entry.
- **Tests.** `test/forget-executor.test.ts` proves, through the Edge, the Durable Object, the scripted model, and the fake Telegram API, that after a Forget every table that the test reads holds no forgotten id and none of the texts of the forgotten items (the test keeps a Note that was not picked, skips the Tombstone, which keeps the ids on purpose, and reads the search index files in a second check, and it cannot prove that no other copy exists), the Tombstone exists, a new preview replaces a tap when the scope grew, the open work is cancelled, the Journal keeps its kind, ids, and times, and an open step is retried and closed.

## Operator checklist

The Operator records these settings after a deploy. A test cannot prove them.

- **AI Gateway log setting.** Each model request sends `cf-aig-collect-log-payload: false`, and a test checks it. The gateway-level logging setting in the Cloudflare account is not checked by code. Look at it on the deployed account, record the value (logging off, or the retention time of the logs), and say so in the PR of a change of the gateway. A Forget cannot delete these logs. The reply names the logs of the model provider as a thing that stays.

## Rules for new stores

A new table, key prefix, or binding adds its entry in the same PR ([decision 0089](../decisions/0089-forget-contract-and-storage-manifest.md), section 8). A new key prefix of the MCP Hub goes into `hubKeyPrefixes`.

## Why

- A list that fails a test is the only list that stays true. Forget is correct only for the stores that someone remembered ([0089](../decisions/0089-forget-contract-and-storage-manifest.md)).
