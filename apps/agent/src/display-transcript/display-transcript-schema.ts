import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import type { ChannelName } from "../channels/channel-name.ts";
import { valueIn } from "../check-values.ts";

export const transcriptItemKinds = [
  "OwnerText",
  "BillyText",
  "BillyReaction",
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
    eventId: text("event_id"),
    recordedAt: text("recorded_at").notNull(),
  },
  (table) => [
    check(
      "display_transcript_items_kind_check",
      valueIn(table.kind, transcriptItemKinds)
    ),
  ]
);
