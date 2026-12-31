import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

import type { ChannelName } from "../channels/channel-name.ts";
import { valueIn } from "../check-values.ts";
import type { OwnerId } from "../owner-id.ts";
import { trustLevels } from "../personal-agent/storage-values.ts";
import { extractStates, fileKinds, fileOrigins } from "./file.ts";

export const files = sqliteTable(
  "files",
  {
    fileId: text("file_id").primaryKey(),
    ownerId: text("owner_id").$type<OwnerId>().notNull(),
    kind: text("kind", { enum: fileKinds }).notNull(),
    mediaType: text("media_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    pageCount: integer("page_count"),
    durationSeconds: integer("duration_seconds"),
    name: text("name").notNull(),
    caption: text("caption"),
    sourceEventId: text("source_event_id").notNull().unique(),
    channel: text("channel").$type<ChannelName>(),
    origin: text("origin", { enum: fileOrigins }).notNull(),
    trustLevel: text("trust_level", { enum: trustLevels }).notNull(),
    version: integer("version").notNull(),
    extractState: text("extract_state", { enum: extractStates }).notNull(),
    extract: text("extract"),
    createdAt: text("created_at").notNull(),
    jobId: text("job_id"),
  },
  (table) => [
    index("files_job").on(table.jobId),
    check("files_kind_check", valueIn(table.kind, fileKinds)),
    check("files_origin_check", valueIn(table.origin, fileOrigins)),
    check("files_trust_level_check", valueIn(table.trustLevel, trustLevels)),
    check(
      "files_extract_state_check",
      valueIn(table.extractState, extractStates)
    ),
    check(
      "files_extract_check",
      sql`(${table.extract} IS NOT NULL) = (${table.extractState} = 'done')`
    ),
  ]
);

export const fileTextReads = sqliteTable(
  "file_text_reads",
  {
    fileId: text("file_id").notNull(),
    eventId: text("event_id").notNull(),
  },
  (table) => [primaryKey({ columns: [table.fileId, table.eventId] })]
);

export const fileRecordCopies = sqliteTable(
  "file_record_copies",
  {
    fileId: text("file_id").notNull(),
    recordId: text("record_id").notNull(),
  },
  (table) => [primaryKey({ columns: [table.fileId, table.recordId] })]
);
