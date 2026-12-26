import { sql } from "drizzle-orm";
import {
  check,
  index,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { valueIn } from "../check-values.ts";
import type { OwnerId } from "../owner-id.ts";
import {
  contactDetailNames,
  contactDetailSources,
} from "./contact-detail-names.ts";

export const contactDetails = sqliteTable(
  "contact_details",
  {
    detailId: text("detail_id").primaryKey(),
    ownerId: text("owner_id").$type<OwnerId>().notNull(),
    name: text("name", { enum: contactDetailNames }).notNull(),
    value: text("value").notNull(),
    source: text("source", { enum: contactDetailSources }).notNull(),
    sourceEventId: text("source_event_id").notNull(),
    profileEntryId: text("profile_entry_id"),
    setAt: text("set_at").notNull(),
    endedAt: text("ended_at"),
  },
  (table) => [
    uniqueIndex("contact_details_one_current")
      .on(table.name)
      .where(sql`${table.endedAt} IS NULL`),
    index("contact_details_profile_entry").on(table.profileEntryId),
    check(
      "contact_details_name_check",
      valueIn(table.name, contactDetailNames)
    ),
    check(
      "contact_details_source_check",
      sql`(${table.source} = 'owner_words' AND ${table.profileEntryId} IS NULL) OR (${table.source} = 'profile' AND ${table.profileEntryId} IS NOT NULL)`
    ),
  ]
);
