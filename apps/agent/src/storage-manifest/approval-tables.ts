import {
  cancelThen,
  exportRows,
  ownerContent,
  perOwnerObject,
  redactRows,
  tableEntry,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

export const approvalTables: readonly StorageEntry[] = [
  tableEntry("personal-agent", "pending_approvals", {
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
      "grant_target",
      "grant_bounds"
    ),
    forget: cancelThen(
      "redact",
      "pending_approval_id",
      "turn_event_id",
      "frozen_input",
      "proposal",
      "server_question",
      "result",
      "grant_target",
      "grant_bounds",
      "record_ids"
    ),
    export: exportRows,
  }),
  tableEntry("personal-agent", "proposal_action_runs", {
    scope: perOwnerObject,
    content: ownerContent("result"),
    forget: redactRows("pending_approval_id", "result"),
    export: exportRows,
  }),
];
