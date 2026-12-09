import { fileTables } from "./file-tables.ts";
import { grantTables } from "./grant-tables.ts";
import {
  cancelThen,
  deleteRows,
  exportNone,
  exportRows,
  keepBecause,
  noOwnerContent,
  ownerColumn,
  ownerContent,
  perOwnerObject,
  redactRows,
  redactRowsExcept,
  tableEntry,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

const personalAgentTable = (name: string, rest: Omit<StorageEntry, "store">) =>
  tableEntry("personal-agent", name, rest);

const bookkeeping = (name: string, reason: string) =>
  personalAgentTable(name, {
    scope: perOwnerObject,
    content: noOwnerContent(reason),
    forget: keepBecause(reason),
    export: exportNone(reason),
  });

const agentsLibraryTable = (name: string) =>
  bookkeeping(
    name,
    "The agents library creates this table. Billy code does not write Owner content into it"
  );

const applicationTables: readonly StorageEntry[] = [
  bookkeeping(
    "__drizzle_migrations",
    "Migration hashes, names, and times that the migrator writes"
  ),
  personalAgentTable("journal_entries", {
    scope: ownerColumn("owner_id"),
    content: ownerContent("record"),
    forget: redactRows("record", "event_id"),
    export: exportRows,
  }),
  personalAgentTable("model_usage", {
    scope: ownerColumn("owner_id"),
    content: noOwnerContent(
      "Model id, task, token counts, cost, and ids that code writes. A Script run row has no model and no tokens, only its cost"
    ),
    forget: keepBecause("Counts and ids only, with no Owner content"),
    export: exportRows,
  }),
  personalAgentTable("notes", {
    scope: ownerColumn("owner_id"),
    content: ownerContent(
      "text",
      "url",
      "source_forward_origin",
      "open_loop_kind"
    ),
    forget: deleteRows("note_id", "source_event_id"),
    export: exportRows,
  }),
  personalAgentTable("notes_fts", {
    scope: perOwnerObject,
    content: ownerContent("text", "url"),
    forget: deleteRows("note_id"),
    export: exportNone("A search index that holds a copy of the notes table"),
  }),
  personalAgentTable("note_links", {
    scope: perOwnerObject,
    content: noOwnerContent("Two Note ids and a time"),
    forget: deleteRows("from_note_id", "to_note_id"),
    export: exportRows,
  }),
  personalAgentTable("profile_entries", {
    scope: ownerColumn("owner_id"),
    content: ownerContent("text"),
    forget: deleteRows("entry_id", "source_event_id"),
    export: exportRows,
  }),
  personalAgentTable("schedules", {
    scope: ownerColumn("owner_id"),
    content: ownerContent("text"),
    forget: cancelThen("delete", "schedule_id", "note_id", "source_event_id"),
    export: exportRows,
  }),
  personalAgentTable("routines", {
    scope: perOwnerObject,
    content: ownerContent("name"),
    forget: deleteRows("routine_id"),
    export: exportRows,
  }),
  personalAgentTable("routine_versions", {
    scope: perOwnerObject,
    content: ownerContent("manifest"),
    forget: deleteRows("routine_id"),
    export: exportRows,
  }),
  personalAgentTable("trackers", {
    scope: perOwnerObject,
    content: ownerContent("name"),
    forget: deleteRows("routine_id", "tracker_id"),
    export: exportRows,
  }),
  personalAgentTable("tracker_versions", {
    scope: perOwnerObject,
    content: ownerContent("fields", "day_meaning"),
    forget: deleteRows("routine_id", "tracker_id"),
    export: exportRows,
  }),
  personalAgentTable("tracker_entries", {
    scope: perOwnerObject,
    content: ownerContent("values"),
    forget: deleteRows("routine_id", "tracker_id", "entry_id"),
    export: exportRows,
  }),
  personalAgentTable("entry_revisions", {
    scope: perOwnerObject,
    content: ownerContent("values"),
    forget: deleteRows("routine_id", "tracker_id", "entry_id"),
    export: exportRows,
  }),
  personalAgentTable("query_misses", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "A miss kind from a closed list and the Tracker id of a query that code could not answer"
    ),
    forget: redactRows("tracker_id"),
    export: exportRows,
  }),
  personalAgentTable("coaching_signals", {
    scope: perOwnerObject,
    content: ownerContent("numbers"),
    forget: deleteRows("routine_id", "other_routine_id"),
    export: exportRows,
  }),
  personalAgentTable("check_in_answers", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "A Routine id and version, a period, and an entry id"
    ),
    forget: deleteRows("routine_id", "entry_id"),
    export: exportRows,
  }),
  personalAgentTable("schedule_open_loops", {
    scope: perOwnerObject,
    content: noOwnerContent("A Schedule id and a Note id"),
    forget: deleteRows("schedule_id", "note_id"),
    export: exportRows,
  }),
  personalAgentTable("owner_preferences", {
    scope: perOwnerObject,
    content: ownerContent("value"),
    forget: keepBecause(
      "A Forget picks Notes and Profile entries, not settings. Code validates each value as a time zone, hours, a number, or a code"
    ),
    export: exportRows,
  }),
  personalAgentTable("display_transcript_items", {
    scope: perOwnerObject,
    content: ownerContent("text"),
    forget: deleteRows("event_id", "text", "file_id"),
    export: exportRows,
  }),
  personalAgentTable("owner_channel_conversations", {
    scope: perOwnerObject,
    content: noOwnerContent("The channel, the chat id, and message ids"),
    forget: keepBecause("Ids and times that code writes"),
    export: exportRows,
  }),
  personalAgentTable("inbox_events", {
    scope: perOwnerObject,
    content: ownerContent("text", "forward_origin"),
    forget: cancelThen(
      "redact",
      "event_id",
      "schedule_id",
      "pending_approval_id",
      "text"
    ),
    export: exportRows,
  }),
  personalAgentTable("conversation_messages", {
    scope: perOwnerObject,
    content: ownerContent("message"),
    forget: redactRowsExcept(
      [{ rowKind: "summary", treatment: "delete" }],
      "message",
      "event_id"
    ),
    export: exportRows,
  }),
  bookkeeping(
    "conversation_recorded_events",
    "Event ids that mark which Events the Conversation has recorded"
  ),
  bookkeeping(
    "refused_compaction_blocks",
    "A slot, a Conversation sequence, and a time"
  ),
  personalAgentTable("pending_approvals", {
    scope: perOwnerObject,
    content: ownerContent(
      "frozen_input",
      "summary",
      "short_line",
      "owner_summary",
      "owner_details",
      "server_question",
      "server_answer",
      "proposal",
      "result",
      "reviewer_reason",
      "grant_target"
    ),
    forget: cancelThen(
      "redact",
      "pending_approval_id",
      "turn_event_id",
      "frozen_input",
      "proposal",
      "server_question",
      "result",
      "grant_target"
    ),
    export: exportRows,
  }),
  personalAgentTable("proposal_action_runs", {
    scope: perOwnerObject,
    content: ownerContent("result"),
    forget: redactRows("pending_approval_id", "result"),
    export: exportRows,
  }),
  personalAgentTable("turn_progress", {
    scope: perOwnerObject,
    content: ownerContent("message"),
    forget: deleteRows("message", "event_id"),
    export: exportNone("Working state of a Turn, which a finished Turn drops"),
  }),
  personalAgentTable("turn_stored_inputs", {
    scope: perOwnerObject,
    content: ownerContent("input"),
    forget: deleteRows("input", "event_id"),
    export: exportNone("Working state that keeps the input of a tool call"),
  }),
  personalAgentTable("turn_target_labels", {
    scope: perOwnerObject,
    content: ownerContent("label"),
    forget: deleteRows("label", "event_id"),
    export: exportNone("Working state that names the target of a tool call"),
  }),
  personalAgentTable("turn_receipts", {
    scope: perOwnerObject,
    content: ownerContent("receipt"),
    forget: deleteRows("receipt", "event_id"),
    export: exportRows,
  }),
  personalAgentTable("receipt_undos", {
    scope: perOwnerObject,
    content: ownerContent("inverse", "owner_line"),
    forget: deleteRows("inverse", "owner_line", "event_id"),
    export: exportNone("Instructions that undo one change"),
  }),
  personalAgentTable("undo_messages", {
    scope: perOwnerObject,
    content: ownerContent("text", "offers"),
    forget: deleteRows("text", "offers", "event_id"),
    export: exportNone("A copy of a sent message that has Undo buttons"),
  }),
  personalAgentTable("turn_context_blocks", {
    scope: perOwnerObject,
    content: ownerContent("text"),
    forget: deleteRows("text", "event_id"),
    export: exportNone("A copy of the Turn Context Block that a Turn sent"),
  }),
  bookkeeping("turn_model_steps", "An Event id and the key of a model step"),
  bookkeeping(
    "turn_unallowed_changes",
    "An Event id and the id of a tool call"
  ),
  bookkeeping(
    "write_back_markers",
    "An Event id, a kind code, and times that code writes"
  ),
  personalAgentTable("turn_traces", {
    scope: ownerColumn("owner_id"),
    content: ownerContent("record"),
    forget: deleteRows("record", "event_id"),
    export: exportNone("A debug record that retention removes after 30 days"),
  }),
  personalAgentTable("trace_request_parts", {
    scope: perOwnerObject,
    content: ownerContent("content"),
    forget: deleteRows("content"),
    export: exportNone("Request parts that Traces share"),
  }),
  personalAgentTable("trace_request_part_uses", {
    scope: perOwnerObject,
    content: noOwnerContent("A Trace sequence, a kind, a task, and a hash"),
    forget: deleteRows("trace_sequence"),
    export: exportNone("Links from Traces to shared request parts"),
  }),
  bookkeeping("trace_retention_runs", "A slot and the time of the last run"),
  bookkeeping(
    "prefix_cache_sessions",
    "Hashes and times of the prompt cache of each task"
  ),
  personalAgentTable("proactive_messages", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "Event ids, Note ids, an outcome code, and times that code writes"
    ),
    forget: deleteRows("open_loop_ids", "event_id", "connected_event_id"),
    export: exportRows,
  }),
  personalAgentTable("mcp_connections", {
    scope: perOwnerObject,
    content: noOwnerContent("A catalog id, a state code, and a time"),
    forget: keepBecause("The state of a Connection holds no Owner content"),
    export: exportRows,
  }),
  personalAgentTable("mcp_tools", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "Tool definitions that the Connection server publishes"
    ),
    forget: keepBecause("The text comes from the service, not from the Owner"),
    export: exportNone("A copy of a service definition that a refresh renews"),
  }),
  personalAgentTable("mcp_connect_requests", {
    scope: perOwnerObject,
    content: noOwnerContent("An Event id and a catalog id"),
    forget: keepBecause("Ids only, with no Owner content"),
    export: exportNone("Working state of a Connection request"),
  }),
  personalAgentTable("pairing_button_requests", {
    scope: perOwnerObject,
    content: noOwnerContent("An Event id"),
    forget: keepBecause("Ids only, with no Owner content"),
    export: exportNone("Working state of a pairing button request"),
  }),
  personalAgentTable("devices_button_requests", {
    scope: perOwnerObject,
    content: noOwnerContent("An Event id"),
    forget: keepBecause("Ids only, with no Owner content"),
    export: exportNone("Working state of a Your devices button request"),
  }),
  personalAgentTable("mcp_read_ids", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "A catalog id and an id that a Connection returned"
    ),
    forget: deleteRows("event_id"),
    export: exportNone("Working state that remembers which ids a Turn read"),
  }),
  personalAgentTable("owner_cost_limits", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "A window name, a limit in dollars, and times that code writes"
    ),
    forget: keepBecause("Limits and times only, with no Owner content"),
    export: exportRows,
  }),
  bookkeeping(
    "forget_guard",
    "One row with a Forget id and a Pending Approval id, while a Forget runs"
  ),
  bookkeeping(
    "forget_runs",
    "Forget ids, step names, and times of the steps that a Forget has not finished"
  ),
  personalAgentTable("forget_plans", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "A Forget id, a Pending Approval id, a hash, and the ids and row numbers that a Forget Plan froze, with no title and no text"
    ),
    forget: deleteRows("forget_id"),
    export: exportNone("A frozen plan that the Forget removes when it runs"),
  }),
];

const agentsLibraryTableNames = [
  "cf_agent_tool_runs",
  "cf_agents_facet_runs",
  "cf_agents_fibers",
  "cf_agents_jobs",
  "cf_agents_mcp_servers",
  "cf_agents_runs",
  "cf_agents_state",
  "cf_agents_task_runs",
  "cf_agents_task_steps",
  "cf_agents_workflows",
] as const;

export const agentsLibraryTables: readonly StorageEntry[] =
  agentsLibraryTableNames.map(agentsLibraryTable);

export const personalAgentTables: readonly StorageEntry[] = [
  ...grantTables,
  ...fileTables,
  ...applicationTables,
  ...agentsLibraryTables,
];
