import {
  deleteRows,
  exportRows,
  ownerContent,
  perOwnerObject,
  tableEntry,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

export const reminderCheckTables: readonly StorageEntry[] = [
  tableEntry("personal-agent", "reminder_checks", {
    scope: perOwnerObject,
    content: ownerContent("help", "done_words"),
    forget: deleteRows("schedule_id", "turn_event_id"),
    export: exportRows,
  }),
];
