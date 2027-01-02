import {
  deleteRows,
  exportNone,
  exportOnlyFields,
  exportRows,
  noOwnerContent,
  ownerColumn,
  ownerContent,
  perOwnerObject,
  redactRows,
  tableEntry,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

export const traceTables: readonly StorageEntry[] = [
  tableEntry("personal-agent", "feedback", {
    scope: perOwnerObject,
    content: ownerContent("words"),
    forget: deleteRows("event_ids", "words"),
    export: exportRows,
  }),
  tableEntry("personal-agent", "turn_traces", {
    scope: ownerColumn("owner_id"),
    content: ownerContent("record"),
    forget: deleteRows("record", "event_id"),
    export: exportOnlyFields(
      "A debug record that retention removes after 30 days. Only the Script runs of its tool calls leave, because they hold the Script, its row ids, and its outcome",
      "record.steps[].toolCalls[].scriptRun"
    ),
  }),
  tableEntry("personal-agent", "trace_request_parts", {
    scope: perOwnerObject,
    content: ownerContent("content"),
    forget: redactRows("content"),
    export: exportNone("Request parts that Traces share"),
  }),
  tableEntry("personal-agent", "trace_request_part_uses", {
    scope: perOwnerObject,
    content: noOwnerContent("A Trace sequence, a kind, a task, and a hash"),
    forget: deleteRows("trace_sequence"),
    export: exportNone("Links from Traces to shared request parts"),
  }),
  tableEntry("personal-agent", "trace_step_responses", {
    scope: perOwnerObject,
    content: ownerContent("messages"),
    forget: deleteRows("messages", "event_id"),
    export: exportNone("What the model wrote in each step of a Trace"),
  }),
  tableEntry("personal-agent", "model_call_traces", {
    scope: perOwnerObject,
    content: ownerContent("content"),
    forget: deleteRows("event_id"),
    export: exportNone(
      "A debug record of a helper model call that retention removes after 30 days"
    ),
  }),
];
