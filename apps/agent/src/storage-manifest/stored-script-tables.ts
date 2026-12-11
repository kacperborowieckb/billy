import {
  deleteRows,
  exportRows,
  noOwnerContent,
  ownerColumn,
  ownerContent,
  perOwnerObject,
  tableEntry,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

export const storedScriptTables: readonly StorageEntry[] = [
  tableEntry("personal-agent", "stored_scripts", {
    scope: ownerColumn("owner_id"),
    content: noOwnerContent(
      "State, version, Trust Level, Schedule id, Trigger id, counters, and times"
    ),
    forget: deleteRows("stored_script_id", "trigger_id"),
    export: exportRows,
  }),
  tableEntry("personal-agent", "stored_script_versions", {
    scope: perOwnerObject,
    content: ownerContent("label", "goal", "script", "read", "manifest"),
    forget: deleteRows(
      "stored_script_id",
      "label",
      "goal",
      "script",
      "sources",
      "read",
      "manifest"
    ),
    export: exportRows,
  }),
  tableEntry("personal-agent", "stored_script_runs", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "Run state, failure kind, time, and the ids of the records that a run read"
    ),
    forget: deleteRows("stored_script_id", "record_ids"),
    export: exportRows,
  }),
];
