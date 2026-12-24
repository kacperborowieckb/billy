import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { defaultPrimaryChannel } from "../channels/channel-name.ts";
import type { ChannelName } from "../channels/channel-name.ts";
import { valueIn } from "../check-values.ts";
import {
  pendingApprovalKinds,
  pendingApprovalStates,
  proposalActionStates,
  trustLevels,
} from "../personal-agent/storage-values.ts";
import {
  encodeApprovalOrigin,
  ownerMessageBurstOrigin,
} from "./approval-origin.ts";
import { callClasses } from "./call-class.ts";

export const pendingApprovals = sqliteTable(
  "pending_approvals",
  {
    pendingApprovalId: text("pending_approval_id").primaryKey(),
    kind: text("kind", { enum: pendingApprovalKinds })
      .notNull()
      .default("approval"),
    position: integer("position").notNull(),
    turnEventId: text("turn_event_id").notNull(),
    toolCallId: text("tool_call_id").notNull(),
    toolName: text("tool_name"),
    frozenInput: text("frozen_input"),
    summary: text("summary"),
    fromFileText: integer("from_file_text", { mode: "boolean" })
      .notNull()
      .default(false),
    trustLevel: text("trust_level", { enum: trustLevels })
      .notNull()
      .default("untrusted"),
    state: text("state", { enum: pendingApprovalStates }).notNull(),
    createdAt: text("created_at").notNull(),
    expiresAt: text("expires_at").notNull(),
    channel: text("channel")
      .$type<ChannelName>()
      .notNull()
      .default(defaultPrimaryChannel),
    channelMessageId: text("channel_message_id"),
    copyMessageIds: text("copy_message_ids"),
    remindAt: text("remind_at"),
    reminderMessageIds: text("reminder_message_ids"),
    answeredChannel: text("answered_channel").$type<ChannelName>(),
    result: text("result"),
    reviewerReason: text("reviewer_reason"),
    expectedFingerprint: text("expected_fingerprint"),
    targetFingerprint: text("target_fingerprint"),
    callClass: text("call_class", { enum: callClasses }),
    grantKind: text("grant_kind"),
    grantTarget: text("grant_target"),
    grantBounds: text("grant_bounds"),
    shortLine: text("short_line"),
    ownerSummary: text("owner_summary"),
    ownerDetails: text("owner_details"),
    answerLabels: text("answer_labels"),
    serverQuestion: text("server_question"),
    serverAnswer: text("server_answer"),
    origin: text("origin")
      .notNull()
      .default(encodeApprovalOrigin(ownerMessageBurstOrigin)),
    proposal: text("proposal"),
    selectedChoice: integer("selected_choice"),
    lineSelection: integer("line_selection"),
    recordIds: text("record_ids", { mode: "json" })
      .$type<readonly string[]>()
      .notNull()
      .default([]),
  },
  (table) => [
    uniqueIndex("pending_approvals_position").on(table.position),
    index("pending_approvals_turn").on(table.turnEventId, table.state),
    index("pending_approvals_state_expiry").on(table.state, table.expiresAt),
    index("pending_approvals_state_reminder").on(table.state, table.remindAt),
    check(
      "pending_approvals_state_check",
      valueIn(table.state, pendingApprovalStates)
    ),
    check(
      "pending_approvals_kind_check",
      valueIn(table.kind, pendingApprovalKinds)
    ),
    check(
      "pending_approvals_server_question_check",
      sql`(${table.kind} = 'server_question') = (${table.serverQuestion} IS NOT NULL) AND (${table.kind} = 'server_question' OR ${table.serverAnswer} IS NULL)`
    ),
    check(
      "pending_approvals_trust_level_check",
      valueIn(table.trustLevel, trustLevels)
    ),
    check(
      "pending_approvals_draft_check",
      sql`${table.state} <> 'draft' OR (${table.channelMessageId} IS NULL AND ${table.result} IS NULL AND ${table.selectedChoice} IS NULL)`
    ),
    check(
      "pending_approvals_call_check",
      sql`(${table.kind} IN ('choice_proposal', 'batch')) = (${table.toolName} IS NULL) AND (${table.toolName} IS NULL) = (${table.frozenInput} IS NULL) AND (${table.toolName} IS NULL) = (${table.summary} IS NULL)`
    ),
    check(
      "pending_approvals_proposal_check",
      sql`(${table.kind} IN ('choice_proposal', 'batch')) = (${table.proposal} IS NOT NULL) AND (${table.kind} IN ('choice_proposal', 'batch') OR ${table.selectedChoice} IS NULL)`
    ),
  ]
);

export const proposalActionRuns = sqliteTable(
  "proposal_action_runs",
  {
    pendingApprovalId: text("pending_approval_id").notNull(),
    actionIndex: integer("action_index").notNull(),
    state: text("state", { enum: proposalActionStates }).notNull(),
    result: text("result"),
    startedAt: text("started_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.pendingApprovalId, table.actionIndex] }),
    check(
      "proposal_action_runs_state_check",
      valueIn(table.state, proposalActionStates)
    ),
  ]
);
