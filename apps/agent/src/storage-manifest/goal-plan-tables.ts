import {
  deleteRows,
  exportRows,
  keepBecause,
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
  tableEntry("personal-agent", "planned_jobs", {
    scope: perOwnerObject,
    content: ownerContent("task", "reason", "private_words"),
    forget: deleteRows(
      "planned_job_id",
      "goal_plan_id",
      "planned_in_event_id",
      "start_event_id",
      "finding_ids",
      "record_ids"
    ),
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
  tableEntry("personal-agent", "goal_helps", {
    scope: perOwnerObject,
    content: ownerContent("text", "result", "calendar_event"),
    forget: deleteRows("goal_plan_id", "source_ids", "trigger_id"),
    export: exportRows,
  }),
  tableEntry("personal-agent", "quiet_look_subjects", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "The id of a goal plan, a help, a Note, or a calendar event that a Quiet Look saw, its state as a version, a time, or a word from a closed list, and the time of the look"
    ),
    forget: deleteRows("subject"),
    export: exportRows,
  }),
  tableEntry("personal-agent", "quiet_looks", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "The Event id and the start time of a Quiet Look, a result from a closed list, and the time of a watch that its job suggested"
    ),
    forget: keepBecause(
      "The row holds no id of a record that the Owner can forget"
    ),
    export: exportRows,
  }),
  tableEntry("personal-agent", "wake_reasons", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "The Event id of a wake, the kind and the id of a goal plan, a Schedule, a Trigger, or a chat message, a reason from a closed list, and the time of the wake"
    ),
    forget: deleteRows("subject_id"),
    export: exportRows,
  }),
];
