import {
  deleteRows,
  exportNone,
  exportRows,
  noOwnerContent,
  ownerColumn,
  ownerContent,
  perOwnerObject,
  tableEntry,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

export const fileTables: readonly StorageEntry[] = [
  tableEntry("personal-agent", "files", {
    scope: ownerColumn("owner_id"),
    content: ownerContent("name", "caption", "extract"),
    forget: deleteRows("file_id", "job_id"),
    export: exportRows,
  }),
  tableEntry("personal-agent", "files_fts", {
    scope: perOwnerObject,
    content: ownerContent("name", "caption", "extract"),
    forget: deleteRows("file_id"),
    export: exportNone("A search index that holds a copy of the files table"),
  }),
  tableEntry("personal-agent", "file_text_reads", {
    scope: perOwnerObject,
    content: noOwnerContent("A File id and the Event id of a Turn"),
    forget: deleteRows("file_id", "event_id"),
    export: exportRows,
  }),
  tableEntry("personal-agent", "file_record_copies", {
    scope: perOwnerObject,
    content: noOwnerContent("A File id and the id of a record made from it"),
    forget: deleteRows("file_id", "record_id"),
    export: exportRows,
  }),
];
