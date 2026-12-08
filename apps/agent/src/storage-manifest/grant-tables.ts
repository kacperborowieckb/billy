import {
  deleteRows,
  exportNone,
  exportRows,
  ownerContent,
  perOwnerObject,
  tableEntry,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

export const grantTables: readonly StorageEntry[] = [
  tableEntry("personal-agent", "grants", {
    scope: perOwnerObject,
    content: ownerContent("target"),
    forget: deleteRows("target", "created_from"),
    export: exportRows,
  }),
  tableEntry("personal-agent", "turn_granted_calls", {
    scope: perOwnerObject,
    content: ownerContent("target"),
    forget: deleteRows("target", "event_id"),
    export: exportNone("Working state that marks a call that a Grant ran"),
  }),
];
