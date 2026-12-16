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

export const goalPlanTables: readonly StorageEntry[] = [
  tableEntry("personal-agent", "goal_plans", {
    scope: ownerColumn("owner_id"),
    content: ownerContent("goal", "why", "done_when", "next_step", "billy_can"),
    forget: deleteRows("goal_plan_id", "profile_entry_ids"),
    export: exportRows,
  }),
  tableEntry("personal-agent", "goal_plan_questions", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "A goal plan id, the id of the message or the Routine that shows the goal reached, the Event id of the Brief that asks, times, and an answer from a closed list"
    ),
    forget: deleteRows("goal_plan_id", "evidence_id"),
    export: exportRows,
  }),
];
