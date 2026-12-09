import {
  deleteRows,
  exportRows,
  noOwnerContent,
  perOwnerObject,
  tableEntry,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

export const scriptRunTables: readonly StorageEntry[] = [
  tableEntry("personal-agent", "script_run_reads", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "The Event id of a Turn and the id of a record that a Script run of the Turn read"
    ),
    forget: deleteRows("record_id", "event_id"),
    export: exportRows,
  }),
];
