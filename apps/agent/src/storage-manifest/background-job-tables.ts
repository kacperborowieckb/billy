import {
  cancelThen,
  deleteRows,
  exportNone,
  exportRows,
  ownerContent,
  perOwnerObject,
  tableEntry,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

const workingState =
  "Working state of a Background Job. The Owner gets its result as a message, and the Conversation keeps the Write-back";

export const backgroundJobTables: readonly StorageEntry[] = [
  tableEntry("personal-agent", "background_jobs", {
    scope: perOwnerObject,
    content: ownerContent(
      "start_context",
      "notepad",
      "found_urls",
      "page_update"
    ),
    forget: cancelThen("delete", "job_id"),
    export: exportNone(workingState),
  }),
  tableEntry("personal-agent", "work_log_entries", {
    scope: perOwnerObject,
    content: ownerContent("text", "finding_key"),
    forget: deleteRows(
      "event_id",
      "entry_id",
      "subject_id",
      "record_ids",
      "text",
      "finding_key"
    ),
    export: exportRows,
  }),
  tableEntry("personal-agent", "background_job_messages", {
    scope: perOwnerObject,
    content: ownerContent("text", "receipt", "items"),
    forget: cancelThen("delete", "job_id"),
    export: exportNone(workingState),
  }),
  tableEntry("personal-agent", "background_job_changes", {
    scope: perOwnerObject,
    content: ownerContent("receipt"),
    forget: cancelThen("delete", "job_id"),
    export: exportNone(workingState),
  }),
  tableEntry("personal-agent", "background_job_pictures", {
    scope: perOwnerObject,
    content: ownerContent("url", "caption"),
    forget: cancelThen("delete", "job_id"),
    export: exportNone(workingState),
  }),
  tableEntry("personal-agent", "background_job_forms", {
    scope: perOwnerObject,
    content: ownerContent("report"),
    forget: cancelThen("delete", "job_id"),
    export: exportNone(workingState),
  }),
  tableEntry("personal-agent", "background_job_form_codes", {
    scope: perOwnerObject,
    content: ownerContent("host", "url"),
    forget: cancelThen("delete", "job_id"),
    export: exportNone(workingState),
  }),
  tableEntry("personal-agent", "background_job_steering", {
    scope: perOwnerObject,
    content: ownerContent("text"),
    forget: cancelThen("delete", "job_id"),
    export: exportNone(workingState),
  }),
  tableEntry("personal-agent", "background_job_parts", {
    scope: perOwnerObject,
    content: ownerContent("brief", "result"),
    forget: cancelThen("delete", "job_id"),
    export: exportNone(workingState),
  }),
];
