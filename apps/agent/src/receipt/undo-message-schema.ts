import { primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

import type { ChannelName } from "../channels/channel-name.ts";

export const undoMessages = sqliteTable(
  "undo_messages",
  {
    channel: text("channel").$type<ChannelName>().notNull(),
    channelMessageId: text("channel_message_id").notNull(),
    conversationId: text("conversation_id").notNull(),
    eventId: text("event_id").notNull(),
    text: text("text").notNull(),
    offers: text("offers").notNull(),
    recordedAt: text("recorded_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.channel, table.channelMessageId] })]
);
