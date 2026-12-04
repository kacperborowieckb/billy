# Storage and Forget

The current rules for the storage manifest, which lists every store of the Personal Agent, the MCP Hub, and the Directory. The design of Forget is in [decision 0089](../decisions/0089-forget-contract-and-storage-manifest.md). The manifest and the guard stores are the first parts of it. The Forget Plan and the executor are later tickets. Terms follow [CONTEXT.md](../../CONTEXT.md). The code is in `apps/agent/src/storage-manifest`.

## The manifest

- **One typed list.** `storageManifest` has one entry for each store. A store is a table of the Personal Agent, of the MCP Hub, or of the Directory, a prefix of Durable Object key-value storage, a binding of `wrangler.jsonc`, or an external store.
- **Fields of an entry.** `store`, `scope`, `content`, `forget`, and `export`.
- **`scope`** says how the store keeps one Owner apart: an `owner-column`, one Durable Object for each Owner, a key prefix, or `global` with a reason.
- **`content`** names the fields that can hold Owner content, or says `none` with a reason.
- **`forget`** has one treatment (`delete`, `redact`, `cancel`, or `keep`) and `findBy`, the columns that a Forget searches for ids. A `cancel` also says what happens to the row afterwards (`thenRow`). A `keep` has a reason. An entry whose rows have different kinds can name a different treatment for one row kind (`rowKindTreatments`): the Conversation rows are redacted, and the Summary row is deleted.
- **`export`** is `rows`, or `none` with a reason. The export path itself is a later feature.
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
- **One writer.** Only `src/forget/forget-guard.ts` opens and closes the guard row. `control/forget-guard-writer.test.ts` fails for any other module that names the guard table, and for any module but the Forget executor (`src/forget/forget-executor.ts`, a later ticket) that imports or calls the writer.
- **Tests.** `test/forget-guard.test.ts` covers each case with and without a guard row.

## Rules for new stores

A new table, key prefix, or binding adds its entry in the same PR ([decision 0089](../decisions/0089-forget-contract-and-storage-manifest.md), section 8). A new key prefix of the MCP Hub goes into `hubKeyPrefixes`.

## Why

- A list that fails a test is the only list that stays true. Forget is correct only for the stores that someone remembered ([0089](../decisions/0089-forget-contract-and-storage-manifest.md)).
