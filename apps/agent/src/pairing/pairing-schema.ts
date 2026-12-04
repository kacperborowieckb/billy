import { sqliteTable, text } from "drizzle-orm/sqlite-core";

export const pairingButtonRequests = sqliteTable("pairing_button_requests", {
  eventId: text("event_id").primaryKey().notNull(),
});

export const devicesButtonRequests = sqliteTable("devices_button_requests", {
  eventId: text("event_id").primaryKey().notNull(),
});
