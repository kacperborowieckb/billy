import { index, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const feedbackRows = sqliteTable(
  "feedback",
  {
    feedbackId: text("feedback_id").primaryKey(),
    sentAt: text("sent_at").notNull(),
    words: text("words"),
    answerUntil: text("answer_until"),
    eventIds: text("event_ids", { mode: "json" })
      .$type<readonly string[]>()
      .notNull(),
  },
  (table) => [index("feedback_sent").on(table.sentAt)]
);
