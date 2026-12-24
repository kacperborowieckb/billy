import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

import type { ChannelName } from "../channels/channel-name.ts";
import { valueIn } from "../check-values.ts";

export const transcriptItemKinds = [
  "OwnerText",
  "BillyText",
  "BillyReaction",
  "BillyOwnerProofLink",
  "BillyDocument",
  "BillyApprovals",
  "ApprovalsEdited",
  "BillyTextEdited",
] as const;

export const displayTranscriptItems = sqliteTable(
  "display_transcript_items",
  {
    cursor: integer("cursor").primaryKey({ autoIncrement: true }),
    itemId: text("item_id").notNull().unique(),
    kind: text("kind", { enum: transcriptItemKinds }).notNull(),
    channel: text("channel").$type<ChannelName>().notNull(),
    channelMessageId: text("channel_message_id").notNull(),
    text: text("text").notNull(),
    edgePath: text("edge_path"),
    repliedToChannelMessageId: text("replied_to_channel_message_id"),
    filename: text("filename"),
    undoButtons: text("undo_buttons"),
    eventId: text("event_id"),
    fileId: text("file_id"),
    pageId: text("page_id"),
    recordedAt: text("recorded_at").notNull(),
  },
  (table) => [
    check(
      "display_transcript_items_kind_check",
      valueIn(table.kind, transcriptItemKinds)
    ),
    check(
      "display_transcript_items_edge_path_check",
      sql`(${table.kind} = 'BillyOwnerProofLink') = (${table.edgePath} IS NOT NULL)`
    ),
    check(
      "display_transcript_items_filename_check",
      sql`(${table.kind} = 'BillyDocument') = (${table.filename} IS NOT NULL)`
    ),
    index("display_transcript_items_channel_message_idx").on(
      table.channel,
      table.channelMessageId
    ),
  ]
);

export const displayTranscriptRevision = sqliteTable(
  "display_transcript_revision",
  {
    slot: integer("slot").primaryKey(),
    revision: text("revision").notNull(),
    raisedAt: text("raised_at").notNull(),
  },
  (table) => [
    check("display_transcript_revision_one_row", sql`${table.slot} = 0`),
  ]
);
