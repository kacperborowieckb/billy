import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

import { valueIn } from "../check-values.ts";
import type { OwnerId } from "../owner-id.ts";
import { trustLevels } from "../personal-agent/storage-values.ts";
import {
  triggerNoticeKinds,
  triggerNoticeStates,
  triggerPauseReasons,
  triggerStates,
} from "./trigger-values.ts";

export const triggers = sqliteTable(
  "triggers",
  {
    triggerId: text("trigger_id").primaryKey(),
    ownerId: text("owner_id").$type<OwnerId>().notNull(),
    state: text("state", { enum: triggerStates }).notNull(),
    version: integer("version").notNull(),
    trustLevel: text("trust_level", { enum: trustLevels }).notNull(),
    sourceEventId: text("source_event_id").notNull(),
    createdAt: text("created_at").notNull(),
    watchedTrackerIds: text("watched_tracker_ids").notNull(),
    watchesNotes: integer("watches_notes", { mode: "boolean" }).notNull(),
    watchesFileExtracts: integer("watches_file_extracts", {
      mode: "boolean",
    }).notNull(),
    wakeSequence: integer("wake_sequence").notNull().default(0),
    checkedSequence: integer("checked_sequence").notNull().default(0),
    checkCount: integer("check_count").notNull().default(0),
    usageDay: text("usage_day"),
    lastCheckedAt: text("last_checked_at"),
    lastFailure: text("last_failure"),
    watchedSince: text("watched_since"),
    nextPollAt: text("next_poll_at"),
    forgetCount: integer("forget_count").notNull().default(0),
    pausedFor: text("paused_for", { enum: triggerPauseReasons }),
    failingSince: text("failing_since"),
    toldUnchecked: integer("told_unchecked", { mode: "boolean" })
      .notNull()
      .default(false),
    goalPlanId: text("goal_plan_id"),
  },
  (table) => [
    index("triggers_state").on(table.state),
    check("triggers_state_check", valueIn(table.state, triggerStates)),
    check("triggers_trust_level_check", valueIn(table.trustLevel, trustLevels)),
  ]
);

export const triggerVersions = sqliteTable(
  "trigger_versions",
  {
    triggerId: text("trigger_id").notNull(),
    version: integer("version").notNull(),
    label: text("label").notNull(),
    whenLine: text("when_line").notNull(),
    goal: text("goal").notNull(),
    script: text("script").notNull(),
    sources: text("sources").notNull(),
    dryRunMatches: text("dry_run_matches").notNull(),
    endsAt: text("ends_at").notNull(),
    createdAt: text("created_at").notNull(),
    proposalId: text("proposal_id"),
    read: text("read"),
    awaitsLook: integer("awaits_look", { mode: "boolean" })
      .notNull()
      .default(false),
    storedScriptId: text("stored_script_id"),
    storedScriptVersion: integer("stored_script_version"),
  },
  (table) => [primaryKey({ columns: [table.triggerId, table.version] })]
);

export const triggerFireKeys = sqliteTable(
  "trigger_fire_keys",
  {
    triggerId: text("trigger_id").notNull(),
    fireKey: text("fire_key").notNull(),
  },
  (table) => [primaryKey({ columns: [table.triggerId, table.fireKey] })]
);

export const triggerFires = sqliteTable(
  "trigger_fires",
  {
    fireId: text("fire_id").primaryKey(),
    triggerId: text("trigger_id").notNull(),
    version: integer("version").notNull(),
    fireKey: text("fire_key").notNull(),
    matchValues: text("match_values").notNull(),
    trustLevel: text("trust_level", { enum: trustLevels }).notNull(),
    readUntrustedFileText: integer("read_untrusted_file_text", {
      mode: "boolean",
    }).notNull(),
    recordIds: text("record_ids").notNull(),
    firedAt: text("fired_at").notNull(),
    heldUntil: text("held_until"),
  },
  (table) => [
    index("trigger_fires_trigger").on(table.triggerId),
    check(
      "trigger_fires_trust_level_check",
      valueIn(table.trustLevel, trustLevels)
    ),
  ]
);

export const triggerNotices = sqliteTable(
  "trigger_notices",
  {
    noticeId: text("notice_id").primaryKey(),
    triggerId: text("trigger_id").notNull(),
    kind: text("kind", { enum: triggerNoticeKinds }).notNull(),
    state: text("state", { enum: triggerNoticeStates }).notNull(),
    sendAt: text("send_at").notNull(),
  },
  (table) => [
    check(
      "trigger_notices_kind_check",
      valueIn(table.kind, triggerNoticeKinds)
    ),
    check(
      "trigger_notices_state_check",
      valueIn(table.state, triggerNoticeStates)
    ),
  ]
);
