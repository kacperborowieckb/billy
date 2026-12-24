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
import { firstPageVersion } from "./billy-page-values.ts";
import type { PageFilePurpose } from "./billy-page-values.ts";

export const billyPages = sqliteTable(
  "billy_pages",
  {
    pageId: text("page_id").primaryKey(),
    ownerId: text("owner_id").$type<OwnerId>().notNull(),
    version: integer("version").notNull(),
    createdAt: text("created_at").notNull(),
    lastOpenedAt: text("last_opened_at"),
    cardEventId: text("card_event_id"),
    forgetCount: integer("forget_count").notNull().default(0),
    lastVersion: integer("last_version").notNull().default(firstPageVersion),
    deletedAt: text("deleted_at"),
  },
  (table) => [index("billy_pages_card").on(table.cardEventId)]
);

export const billyPageVersions = sqliteTable(
  "billy_page_versions",
  {
    pageId: text("page_id").notNull(),
    version: integer("version").notNull(),
    name: text("name").notNull(),
    locale: text("locale").notNull(),
    layout: text("layout").notNull(),
    sources: text("sources").notNull(),
    trustLevel: text("trust_level", { enum: trustLevels }).notNull(),
    readUntrustedFileText: integer("read_untrusted_file_text", {
      mode: "boolean",
    }).notNull(),
    sourceEventId: text("source_event_id").notNull(),
    createdAt: text("created_at").notNull(),
    undoneAt: text("undone_at"),
  },
  (table) => [
    primaryKey({ columns: [table.pageId, table.version] }),
    check(
      "billy_page_versions_trust_level_check",
      valueIn(table.trustLevel, trustLevels)
    ),
  ]
);

export const billyPageValues = sqliteTable(
  "billy_page_values",
  {
    pageId: text("page_id").notNull(),
    version: integer("version").notNull(),
    source: text("source").notNull(),
    data: text("data").notNull(),
    readAt: text("read_at").notNull(),
    trustLevel: text("trust_level", { enum: trustLevels }).notNull(),
    readUntrustedFileText: integer("read_untrusted_file_text", {
      mode: "boolean",
    }).notNull(),
    recordIds: text("record_ids").notNull(),
    ownAccounts: text("own_accounts").notNull().default("[]"),
  },
  (table) => [
    primaryKey({ columns: [table.pageId, table.version, table.source] }),
    check(
      "billy_page_values_trust_level_check",
      valueIn(table.trustLevel, trustLevels)
    ),
  ]
);

export const billyPageFiles = sqliteTable(
  "billy_page_files",
  {
    fileId: text("file_id").primaryKey(),
    pageId: text("page_id").notNull(),
    version: integer("version").notNull(),
    purpose: text("purpose").$type<PageFilePurpose>().notNull(),
    recordIds: text("record_ids").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [index("billy_page_files_page").on(table.pageId, table.version)]
);
