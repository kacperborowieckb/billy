import {
  deleteRows,
  exportNone,
  exportRows,
  noOwnerContent,
  ownerColumn,
  ownerContent,
  perOwnerObject,
  tableEntry,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

export const triggerTables: readonly StorageEntry[] = [
  tableEntry("personal-agent", "triggers", {
    scope: ownerColumn("owner_id"),
    content: noOwnerContent(
      "State, version, Trust Level, ids of the watched Trackers, counters, and times"
    ),
    forget: deleteRows("trigger_id"),
    export: exportRows,
  }),
  tableEntry("personal-agent", "trigger_versions", {
    scope: perOwnerObject,
    content: ownerContent(
      "label",
      "when_line",
      "goal",
      "script",
      "read",
      "dry_run_matches"
    ),
    forget: deleteRows("trigger_id"),
    export: exportRows,
  }),
  tableEntry("personal-agent", "trigger_fire_keys", {
    scope: perOwnerObject,
    content: ownerContent("fire_key"),
    forget: deleteRows("trigger_id"),
    export: exportRows,
  }),
  tableEntry("personal-agent", "trigger_fires", {
    scope: perOwnerObject,
    content: ownerContent("fire_key", "match_values"),
    forget: deleteRows("trigger_id", "record_ids"),
    export: exportRows,
  }),
  tableEntry("personal-agent", "trigger_notices", {
    scope: perOwnerObject,
    content: noOwnerContent("Kind, state, and send time of a plain line"),
    forget: deleteRows("trigger_id"),
    export: exportNone("Working state of a message that waits to be sent"),
  }),
];
