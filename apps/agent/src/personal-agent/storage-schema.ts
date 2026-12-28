import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";

import { valueIn } from "../check-values.ts";
import type { OwnerMessage } from "../event.ts";
import { fileRefusals } from "../file/message-file.ts";
import type { OwnerId } from "../owner-id.ts";
import {
  approvalAnswers,
  eventKinds,
  inboxStates,
  usageTasks,
  openLoopClosedReasons,
  profileEntryKinds,
  profileEntrySources,
  promptOrigins,
  scheduleActions,
  scheduleSetBy,
  scheduleStates,
  trustLevels,
  turnResults,
} from "./storage-values.ts";

export const inboxEvents = sqliteTable(
  "inbox_events",
  {
    sequence: integer("sequence").primaryKey({ autoIncrement: true }),
    eventId: text("event_id").notNull().unique(),
    kind: text("kind", { enum: eventKinds }).notNull().default("OwnerMessage"),
    channel: text("channel").$type<OwnerMessage["channel"]>(),
    channelUpdateId: text("channel_update_id"),
    conversationId: text("conversation_id"),
    channelMessageId: text("channel_message_id"),
    repliedToChannelMessageId: text("replied_to_channel_message_id"),
    text: text("text"),
    forwardOrigin: text("forward_origin"),
    fileRefusal: text("file_refusal", { enum: fileRefusals }),
    sentAt: text("sent_at"),
    scheduleId: text("schedule_id"),
    dueAt: text("due_at"),
    fireId: text("fire_id"),
    pressId: text("press_id"),
    pendingApprovalId: text("pending_approval_id"),
    answer: text("answer", { enum: approvalAnswers }),
    choice: integer("choice"),
    receiptItemId: text("receipt_item_id"),
    lineSelection: integer("line_selection"),
    receivedAt: text("received_at").notNull(),
    state: text("state", { enum: inboxStates }).notNull(),
  },
  (table) => [
    unique().on(table.channel, table.channelUpdateId),
    unique().on(table.scheduleId, table.dueAt),
    unique().on(table.channel, table.pressId),
    unique().on(table.fireId),
    index("inbox_events_state").on(table.state, table.receivedAt),
    check("inbox_events_state_check", valueIn(table.state, inboxStates)),
    check("inbox_events_kind_check", valueIn(table.kind, eventKinds)),
    check("inbox_events_answer_check", valueIn(table.answer, approvalAnswers)),
    check(
      "inbox_events_choice_check",
      sql`(${table.answer} IS 'choose' AND ${table.choice} IS NOT NULL) OR (${table.answer} IS NOT 'choose' AND ${table.choice} IS NULL)`
    ),
    check(
      "inbox_events_fields_check",
      sql`(${table.kind} = 'OwnerMessage' AND ${table.channel} IS NOT NULL AND ${table.channelUpdateId} IS NOT NULL AND ${table.conversationId} IS NOT NULL AND ${table.channelMessageId} IS NOT NULL AND ${table.text} IS NOT NULL AND ${table.sentAt} IS NOT NULL AND ${table.scheduleId} IS NULL AND ${table.dueAt} IS NULL AND ${table.pressId} IS NULL AND ${table.pendingApprovalId} IS NULL AND ${table.answer} IS NULL AND ${table.receiptItemId} IS NULL AND ${table.fireId} IS NULL) OR (${table.kind} = 'ScheduleFired' AND ${table.scheduleId} IS NOT NULL AND ${table.dueAt} IS NOT NULL AND ${table.channel} IS NULL AND ${table.channelUpdateId} IS NULL AND ${table.conversationId} IS NULL AND ${table.channelMessageId} IS NULL AND ${table.repliedToChannelMessageId} IS NULL AND ${table.text} IS NULL AND ${table.forwardOrigin} IS NULL AND ${table.sentAt} IS NULL AND ${table.pressId} IS NULL AND ${table.pendingApprovalId} IS NULL AND ${table.answer} IS NULL AND ${table.receiptItemId} IS NULL AND ${table.fireId} IS NULL) OR (${table.kind} = 'ApprovalAnswered' AND ${table.channel} IS NOT NULL AND ${table.pressId} IS NOT NULL AND ${table.conversationId} IS NOT NULL AND ${table.channelMessageId} IS NOT NULL AND ${table.pendingApprovalId} IS NOT NULL AND ${table.answer} IS NOT NULL AND ${table.channelUpdateId} IS NULL AND ${table.repliedToChannelMessageId} IS NULL AND ${table.text} IS NULL AND ${table.forwardOrigin} IS NULL AND ${table.sentAt} IS NULL AND ${table.scheduleId} IS NULL AND ${table.dueAt} IS NULL AND ${table.receiptItemId} IS NULL AND ${table.fireId} IS NULL) OR (${table.kind} = 'UndoPressed' AND ${table.channel} IS NOT NULL AND ${table.pressId} IS NOT NULL AND ${table.conversationId} IS NOT NULL AND ${table.channelMessageId} IS NOT NULL AND ${table.receiptItemId} IS NOT NULL AND ${table.pendingApprovalId} IS NULL AND ${table.answer} IS NULL AND ${table.channelUpdateId} IS NULL AND ${table.repliedToChannelMessageId} IS NULL AND ${table.text} IS NULL AND ${table.forwardOrigin} IS NULL AND ${table.sentAt} IS NULL AND ${table.scheduleId} IS NULL AND ${table.dueAt} IS NULL AND ${table.fireId} IS NULL) OR (${table.kind} = 'TriggerFired' AND ${table.fireId} IS NOT NULL AND ${table.channel} IS NULL AND ${table.channelUpdateId} IS NULL AND ${table.conversationId} IS NULL AND ${table.channelMessageId} IS NULL AND ${table.repliedToChannelMessageId} IS NULL AND ${table.text} IS NULL AND ${table.forwardOrigin} IS NULL AND ${table.sentAt} IS NULL AND ${table.scheduleId} IS NULL AND ${table.dueAt} IS NULL AND ${table.pressId} IS NULL AND ${table.pendingApprovalId} IS NULL AND ${table.answer} IS NULL AND ${table.receiptItemId} IS NULL)`
    ),
  ]
);

export const ownerChannelConversations = sqliteTable(
  "owner_channel_conversations",
  {
    channel: text("channel").$type<OwnerMessage["channel"]>().primaryKey(),
    conversationId: text("conversation_id").notNull(),
    recordedAt: text("recorded_at").notNull(),
    newestMessageId: text("newest_message_id"),
    latestOwnerSentAt: text("latest_owner_sent_at"),
  }
);

export const journalEntries = sqliteTable("journal_entries", {
  sequence: integer("sequence").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").$type<OwnerId>().notNull(),
  recordedAt: text("recorded_at").notNull(),
  kind: text("kind").notNull(),
  eventId: text("event_id").notNull(),
  record: text("record").notNull(),
});

export const modelUsage = sqliteTable(
  "model_usage",
  {
    sequence: integer("sequence").primaryKey({ autoIncrement: true }),
    ownerId: text("owner_id").$type<OwnerId>().notNull(),
    recordedAt: text("recorded_at").notNull(),
    task: text("task", { enum: usageTasks }).notNull(),
    eventId: text("event_id"),
    modelId: text("model_id"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    cachedInputTokens: integer("cached_input_tokens"),
    costUsd: real("cost_usd"),
  },
  (table) => [
    index("model_usage_budget").on(table.ownerId, table.task, table.recordedAt),
    index("model_usage_event").on(table.eventId),
  ]
);

export const turnTraces = sqliteTable(
  "turn_traces",
  {
    sequence: integer("sequence").primaryKey({ autoIncrement: true }),
    ownerId: text("owner_id").$type<OwnerId>().notNull(),
    recordedAt: text("recorded_at").notNull(),
    eventId: text("event_id").notNull(),
    result: text("result", { enum: turnResults }).notNull(),
    record: text("record").notNull(),
  },
  (table) => [
    index("turn_traces_event").on(table.eventId),
    check("turn_traces_result_check", valueIn(table.result, turnResults)),
  ]
);

export const notes = sqliteTable(
  "notes",
  {
    noteId: text("note_id").primaryKey(),
    ownerId: text("owner_id").$type<OwnerId>().notNull(),
    text: text("text").notNull(),
    url: text("url"),
    sourceEventId: text("source_event_id").notNull(),
    sourceChannel: text("source_channel")
      .$type<OwnerMessage["channel"]>()
      .notNull(),
    sourceConversationId: text("source_conversation_id").notNull(),
    sourceChannelMessageId: text("source_channel_message_id").notNull(),
    sourceForwardOrigin: text("source_forward_origin"),
    trustLevel: text("trust_level", { enum: trustLevels }).notNull(),
    textHash: text("text_hash").notNull(),
    capturedAt: text("captured_at").notNull(),
    lastCheckedAt: text("last_checked_at").notNull(),
    openLoopKind: text("open_loop_kind"),
    openLoopState: text("open_loop_state"),
    openLoopClosedReason: text("open_loop_closed_reason"),
    openLoopDueAt: text("open_loop_due_at"),
    replacedByNoteId: text("replaced_by_note_id").references(
      (): AnySQLiteColumn => notes.noteId
    ),
  },
  (table) => [
    unique().on(table.sourceEventId, table.textHash),
    index("notes_open_loops").on(table.openLoopState, table.openLoopDueAt),
    check("notes_trust_level_check", valueIn(table.trustLevel, trustLevels)),
    check(
      "notes_open_loop_check",
      sql`(${table.openLoopKind} IS NULL AND ${table.openLoopState} IS NULL AND ${table.openLoopClosedReason} IS NULL AND ${table.openLoopDueAt} IS NULL) OR (${table.openLoopKind} IS NOT NULL AND trim(${table.openLoopKind}) <> '' AND ${table.openLoopState} IS 'open' AND ${table.openLoopClosedReason} IS NULL) OR (${table.openLoopKind} IS NOT NULL AND trim(${table.openLoopKind}) <> '' AND ${table.openLoopState} IS 'closed' AND ${table.openLoopClosedReason} IS NOT NULL AND ${valueIn(table.openLoopClosedReason, openLoopClosedReasons)})`
    ),
  ]
);

export const noteLinks = sqliteTable(
  "note_links",
  {
    fromNoteId: text("from_note_id")
      .notNull()
      .references(() => notes.noteId, { onDelete: "cascade" }),
    toNoteId: text("to_note_id")
      .notNull()
      .references(() => notes.noteId, { onDelete: "cascade" }),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.fromNoteId, table.toNoteId] }),
    index("note_links_to_note").on(table.toNoteId),
    check(
      "note_links_ordered_check",
      sql`${table.fromNoteId} < ${table.toNoteId}`
    ),
  ]
);

export const profileEntries = sqliteTable(
  "profile_entries",
  {
    entryId: text("entry_id").primaryKey(),
    ownerId: text("owner_id").$type<OwnerId>().notNull(),
    kind: text("kind", { enum: profileEntryKinds }).notNull(),
    text: text("text").notNull(),
    source: text("source", { enum: profileEntrySources })
      .notNull()
      .default("owner"),
    sourceEventId: text("source_event_id").notNull(),
    addedAt: text("added_at").notNull(),
  },
  (table) => [
    unique().on(table.kind, table.text),
    check("profile_entries_kind_check", valueIn(table.kind, profileEntryKinds)),
  ]
);

export const schedules = sqliteTable(
  "schedules",
  {
    scheduleId: text("schedule_id").primaryKey(),
    ownerId: text("owner_id").$type<OwnerId>().notNull(),
    action: text("action", { enum: scheduleActions }).notNull(),
    setBy: text("set_by", { enum: scheduleSetBy }).notNull(),
    text: text("text").notNull(),
    promptOrigin: text("prompt_origin", { enum: promptOrigins })
      .notNull()
      .default("model_text"),
    noteId: text("note_id").references(() => notes.noteId),
    nextDueAt: text("next_due_at").notNull(),
    recurrence: text("recurrence"),
    recurrenceTimeZone: text("recurrence_time_zone"),
    localTimeZone: text("local_time_zone"),
    state: text("state", { enum: scheduleStates }).notNull(),
    sourceEventId: text("source_event_id").notNull(),
    requestKey: text("request_key").notNull(),
    createdAt: text("created_at").notNull(),
    changedAt: text("changed_at").notNull(),
  },
  (table) => [
    unique().on(table.sourceEventId, table.requestKey),
    index("schedules_state_due").on(table.state, table.nextDueAt),
    index("schedules_note").on(table.noteId),
    check("schedules_action_check", valueIn(table.action, scheduleActions)),
    check("schedules_set_by_check", valueIn(table.setBy, scheduleSetBy)),
    check("schedules_state_check", valueIn(table.state, scheduleStates)),
    check(
      "schedules_recurrence_check",
      sql`(${table.recurrence} IS NULL) = (${table.recurrenceTimeZone} IS NULL)`
    ),
  ]
);
