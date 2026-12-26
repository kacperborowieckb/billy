# 0089: Forget has one contract, and every store is in a storage manifest

Status: accepted

Date: 2026-12-04

Issue [#138](https://github.com/kacperborowieckb/billy/issues/138), part of [#565](https://github.com/kacperborowieckb/billy/issues/565). Facts come from [0033](archive/0033-prompt-and-conversation-architecture.md), [0034](archive/0034-architecture-review-changes.md), [0038](archive/0038-conversation-tool-history.md), and the [Conversation and Turns](../areas/conversation-and-turns.md) area doc. The Tracker, Routine, and View spec parts of #565 each need their own record. Each of them must follow the rules of this record.

[0106](0106-file-intake.md) adds to this contract for Files: an R2 prefix entry kind, derived records, and the first step outside the Personal Agent.

[0114](0114-night-review.md) adds to the expansion of a Forget Plan (section 4): the Notes that a picked Note replaced.

[0118](0118-goal-plans-and-one-self-started-budget.md) adds the Goal Plans of a forgotten Profile entry to the same expansion. [0120](0120-reminder-check.md) adds the Brief that quotes a forgotten message as the reason of a skipped Reminder.

This record has no code. It fixes the design, so that the first Tracker table is born with a Forget path.

## Decision

### 1. A storage manifest lists every store

- **One list in code.** `apps/agent` has one typed list, the storage manifest. It has one entry for each place where the Personal Agent, the MCP Hub, or the Directory keeps data: a SQLite table, a prefix of Durable Object key-value storage, a Directory table, and, when they exist, an R2 prefix, a vector namespace, Workflow state, and a browser session. Metrics and logs that go to a service of Cloudflare are in the list too, as external stores.
- **Fields of an entry.**
  - `store`: the table, prefix, or namespace.
  - `scope`: how it keeps one Owner apart: an `owner_id` column, one Durable Object for each Owner, or a key prefix.
  - `content`: the columns or fields that can hold Owner content, or `none` with a reason (for example, "ids and codes that code writes").
  - `forget`: one treatment (see 3), and `findBy`, the columns that a Forget searches for ids.
  - `export`: `rows`, or `none` with a reason. The export path itself is a later feature. The field makes each new store say how its data would leave.
- **A test fails on an unregistered store.** The test reads the real `sqlite_master` of a migrated Personal Agent (the MCP Hub tables are in it) and of the Directory, the key prefixes that the code writes in the Personal Agent and in the MCP Hub, and the bindings in `wrangler.jsonc` (D1, R2, Vectorize, Workflows, queues, KV, Analytics Engine, Durable Objects). It fails for each store that has no entry and for each entry that has no store. A migration that adds a table fails `pnpm verify` until its entry exists.
- **A store with Owner content has a Forget treatment.** The test fails for an entry with `content` other than `none` and no treatment, and for an entry with `content: none` and no reason.
- **Later capabilities.** A Tracker table, a File blob prefix, a vector namespace, and a Workflow state each register the same way. This is item 1 of the capability checklist of #565. A new kind of store needs its Forget treatment before its code merges.

### 2. A Forget runs as one atomic step, past a guard

- **The guard.** A table `forget_guard` has one row while a Forget runs, and no row at any other time. The triggers on `journal_entries` and `turn_traces` keep their rules (the Journal aborts every UPDATE and DELETE, and a Trace aborts every UPDATE and a DELETE of a row newer than the floor, so the daily retention step still works). They add one exception: they allow the change below when the guard row exists. Then:
  - `journal_entries` accepts only an UPDATE that changes `record`. It aborts a change to `sequence`, `owner_id`, `recorded_at`, `kind`, or `event_id`, and every DELETE.
  - `turn_traces` accepts a DELETE of any row, also one newer than the floor of 7 days. It still aborts every UPDATE.
  - The guard row has the Forget id and the Pending Approval id of its Forget Plan. Only the Forget executor inserts it.
- **One local transaction.** Today every store with Owner content is in the Personal Agent. The executor opens the guard, applies every treatment of the plan, writes the Tombstone, and closes the guard in one synchronous `transactionSync` of the Durable Object. An error rolls back the whole Forget, so the guard cannot stay open and no half Forget exists. The cap of a plan (see 4) keeps the transaction small.
- **A store outside the Personal Agent.** A transaction cannot cover another Durable Object, R2, or a Workflow. An entry of such a store declares its own idempotent Forget step. The local transaction then also writes a row `forget_runs` with the steps that remain, and the alarm retries them until each one is done. The Tombstone says which steps are still open, and the reply does not say "done" for them. When a step ends, the alarm appends a Journal Entry `ForgetStepDone` with the Forget id and the step. An append needs no guard, and the Tombstone is never changed. A Forget that has an open step blocks a new Forget of the same ids from starting again.
- **Why a guard row and not a trigger that checks the content.** The schema of a Journal record decides which fields are content, and that knowledge belongs in the executor, in one place with its tests, not in SQL that must repeat it for each record kind. The guard makes the exception narrow in time and in columns. A test proves that, with no guard row, each UPDATE and each DELETE that aborted before still aborts, and that nothing but the executor writes the guard row. Without a guard row, a Trace row older than the floor can still be deleted by the retention step, and nothing else changes.
- **Ordering with other work.** The executor runs as a job in the order of Turns (one Turn at a time), so no Turn runs while it runs. Before it deletes, it cancels the work that holds a forgotten id: each open Pending Approval, each pending Event of the inbox, and each Schedule that names a forgotten id. A Connection call is part of a Turn, so none is in flight. A later store with long work (a Helper or a Workflow) must register a cancel step in its manifest entry.

### 3. Four treatments

| Treatment | Meaning | Used for |
| --- | --- | --- |
| `delete` | The row or value is removed for good. | Content that has no meaning without the content: Notes, Profile entries, links, Schedules tied to a forgotten Note, stored inputs, Receipt text, undo records, Traces, Summary |
| `redact` | The row stays. Its content fields change to a Stub that names no content. | A row that other rows point to, or that keeps ids and times: Conversation rows, Turn progress, Events of the inbox, Journal Entries, Pending Approvals |
| `cancel` | Work stops, then the row gets `delete` or `redact`. | An open Pending Approval, a pending Event, a Schedule that is due |
| `keep` | Nothing changes. The entry says why. | A store with no Owner content |

A `redact` writes a Stub that code writes from the row kind and the fixed text "Forgotten". It never keeps part of the old text. A Conversation row or a row of the Turn progress that is one half of a tool call pair keeps the name and the call id of the tool, so that no call stays without its result ([#1225](https://github.com/kacperborowieckb/billy/issues/1225)). The Journal row keeps its kind, ids, and times, and its fields that the Journal record schema marks as content change to the fixed text. A field of a Journal record that holds Owner text, model text, or text of a service is marked `content` in its Effect schema, and a test fails for an unmarked string field that is not an id, a code, or a time.

### 4. A Forget Plan freezes what the Forget deletes

- **The tool.** `forget_preview` is a `read` tool of an Owner message Turn. The model passes the ids that it picked: Note ids and Profile entry ids. Code expands the set, shows it, and stores it as a Forget Plan. The model cannot add an id after the preview.
- **Only the Owner can start it.** Code refuses `forget_preview` in a Scheduled Task Turn, a Proactive Turn, and an `untrusted` Turn, and does not offer the tool there. The Approval is the Owner's tap on a button of the plan. A message that the Owner forwards, a saved link, or an old Note therefore cannot start a Forget.
- **Expansion by code.** From each picked Note, code adds:
  - the Note links that name it and its Open Loop fields (the Open Loop goes with the Note);
  - each Schedule that names it, which is cancelled and listed (a Reminder or a follow-up);
  - the Turns that made or changed it, from `source_event_id` and the Journal Entries `NoteCaptured` and `NoteUpdated` (the same for Profile entries, from `source_event_id`).
- **The reference scan.** For each forgotten UUID (Note, Profile entry, Schedule, Pending Approval, Event), code searches the `findBy` columns of the stores in the manifest, with `instr`, for the id. A UUID is random, so a hit is a copy and a miss is none. An MCP result id is not a UUID: it can be a short string or a number, and `mcp_read_ids` keeps it with its Connection. Code never searches for it by text. The ticket adds the column `event_id` (the Turn Event that read the id) to `mcp_read_ids`, and the Forget deletes the rows whose `event_id` is the Event of a Turn that it redacts. A row from before the migration has no `event_id`. A Forget deletes all such rows once, because they cannot be tied to a Turn. A later read of that old result id is refused, and the model reads the result again. The scan finds the Turns that read a Note, for example by `search_notes`, in the Conversation rows and in the Traces. It also finds the Owner Context Block versions that hold a forgotten Profile entry, by the exact text that code wrote into the block. The scan works with ids, because a search for the text of a Note finds only exact copies and would give a false promise.
- **Turns that count.** A Turn counts when it made or changed a forgotten item, or when its rows or Trace hold a forgotten id. The Forget redacts the Conversation rows of the whole Turn, also its unrelated words. The preview says how many Turns that is.
- **The preview.** Code writes it from stored data, in the Owner's chat: the Note titles (first line, cut), the counts for each treatment, the Schedules that it cancels, and the lines "stays" (see 6). It never uses model text. The plan has a cap of 50 Notes and 200 Turns. A larger set is refused with a request for a narrower scope. The plan keeps its full id list and a hash. A tap binds to that hash. The plan records the Event id of its preview Turn and a `forget_id` that stays the same for each replacement of the plan. The records of the Forget itself (the Pending Approval of the plan, and the Conversation rows and the Trace of each preview Turn of that `forget_id`) are not new copies. The rescan skips them, and the executor redacts or deletes them with the rest. So a new preview cannot cause another preview. At the tap, before it deletes anything, the executor runs the expansion and the scan again. If the result holds an id, a Turn, or a store row that the plan does not hold (for example, a Turn that read a forgotten Note after the preview), it deletes nothing, and Billy shows a new preview for a new tap.
- **The tap.** The plan is a Pending Approval of a new kind `forget_plan`, with the Risk Class `needsApproval` and one Approve button and one Reject button. It expires after 10 minutes. Any other message from the Owner leaves it open until it expires. A new `forget_preview` call replaces an open plan. A typed "yes" cannot run a call ([0088](0088-offer-a-set-of-changes-with-one-button.md)), so the tap is the confirmation. An answer after the expiry runs nothing.
- **A new write class.** `forget_plan` is a new write class (checklist item 2 of #565). It is never `undoable` and never `allow`ed by Auto-review. A model run that wants to forget gets only the preview. Only the Owner's tap executes.

### 5. The Tombstone and the reply

- **The Tombstone.** One Journal Entry `Forgotten` with the Forget id, the time, the Pending Approval id, the counts for each store, and the ids of the Notes, Profile entries, and Schedules that it deleted. It holds no title, no text, and no Event id of a redacted Turn. The Journal keeps its other Entries (redacted).
- **The reply.** Code writes it. It says what was deleted by count, what was cancelled, and what stays (see 6). It never says "everything". The Conversation gets one Receipt row for it, and no undo item.
- **Recall after Forget.** `search_notes` and the Owner Context Block read the stores again, so they show no forgotten content. The Summary is deleted. The next Compaction writes a new one from the rows that stay ([Conversation and Turns](../areas/conversation-and-turns.md)). The next call after a Forget is a planned miss of the prompt cache.

### 6. What a Forget does not remove

A Forget removes only what the Personal Agent stores. The reply and the area doc name these:

- The messages in the Telegram chat. The bot cannot delete old messages for sure. The Owner can delete them in Telegram.
- The data at a Connection (for example a Notion page or a Calendar event that Billy wrote earlier). A removal there is a separate call through the gate.
- Logs of the model route and the model provider, and the search provider. The log settings of AI Gateway belong to the Operator ([0005](../decisions/0005-model-transport-and-billing.md)). A test cannot prove them. The Operator checklist of a ticket records the setting.
- Copies that have no id in them: a paraphrase of a forgotten Note in another Note, and words of the Owner in a later message that name no forgotten id. The model picks the matches, and the preview lists them all, so the Owner sees the scope before the tap.

The manifest records the first three as external stores with `forget: keep` and a reason, so that nobody believes they are covered.

### 7. Out of scope

- Forget-me for the whole account (the Directory item of [architecture](../product/architecture.md)). Its own record is [0117](0117-removal-and-forget-me-for-the-account.md).
- A Forget from a proactive Turn, a Scheduled Task Turn, or an `untrusted` Turn.
- Undo of a Forget, and a trash. The preview is the safety net.
- The export path itself. The manifest field `export` only makes each store say how it would work.

### 8. Rules for new capabilities

A Tracker, a Routine, a File, or any later store must, in the same PR as its first table or prefix: add its manifest entry, add its `delete` or `redact` step to the executor with a test that the forgotten id is absent from every store, and cover its ids in the reference scan. A Routine with a Tracker forgets the Routine, its entries, and its Schedules in one plan. A derived page or a cached Metric is a store too.

## Supersedes

Nothing. It fixes the open questions 1 to 6 of #138 and the rules that [0033](archive/0033-prompt-and-conversation-architecture.md) and [0034](archive/0034-architecture-review-changes.md) left open. It changes question 4 of #138: a typed "yes" becomes a button, and any other reply leaves the plan open until it expires instead of cancelling it. The scan at the tap makes that safe.

## Why

- **A list that fails a test is the only list that stays true.** Forget is correct only for the stores that someone remembered. The Tracker and later capabilities add stores faster than a reviewer can follow.
- **Ids give a complete scan for what the Owner picked.** A text search misses a copy that the model changed, and a search of all storage by meaning is not a promise that anyone can test. An id scan finds each copy that holds the id, and the preview and the reply say what it cannot find.
- **Delete a Trace, redact the rest.** A Trace is a debug record, and the Journal keeps the skeleton of its Turn after the retention period anyway. A Trace has no part that the Owner needs. A Conversation row, an Event, and a Journal Entry are pointed to by other rows, so they stay as Stubs.
- **A guard row and one transaction.** The append-only triggers protect the Journal from the agent, and the exception must not be a weaker lock for everybody. A guard that only the executor writes, inside one transaction, keeps the window as small as the work.
- **A tap and not a typed word.** A tap is Owner proof by the existing Approval path, is bound to frozen ids, and cannot be started by a forwarded text or by the model.

## Known limits

- The treatments of the first list are a start. The test of the manifest and the review of each ticket are the authority for the final list, because a table can be added before the code of the ticket.
- The reference scan is a linear search over the rows of the Owner. A Personal Agent has one Owner and Traces older than 30 days are gone, so this is small. A Tracker with many rows needs an index on its ids in its own record.
- A Forget deletes the whole Trace of a Turn that held a forgotten id. A replay of that Trace is not possible. A Trace that points to a deleted Owner Context Block version replays with the part reported as removed by Forget.
- The cap of 50 Notes means a big project needs more than one Forget.

## Rollback

No stored format changes in this record. The tickets that follow add a migration for `forget_guard`, the guard triggers, and the Pending Approval kind `forget_plan`. Each of them has its own rollback.

## Revisit if

- A tester or the Owner reports a copy that a Forget left, and the copy had a forgotten id in it. That is a bug in the scan, not in this record.
- A real Eval shows that the model picks too few or too many Notes for "about X". Then the pick may need a second, narrower step.
- The cap of the plan is too small in daily use.
- A hosted phase needs a Forget-me for the account that the Owner starts. [0117](0117-removal-and-forget-me-for-the-account.md) covers the one that the Operator starts.
