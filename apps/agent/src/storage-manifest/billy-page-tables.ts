import {
  deleteRows,
  exportRows,
  noOwnerContent,
  ownerColumn,
  ownerContent,
  perOwnerObject,
  tableEntry,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

export const billyPageTables: readonly StorageEntry[] = [
  tableEntry("personal-agent", "billy_pages", {
    scope: ownerColumn("owner_id"),
    content: noOwnerContent(
      "A page id, its current version, counters, and times"
    ),
    forget: deleteRows("page_id"),
    export: exportRows,
  }),
  tableEntry("personal-agent", "billy_page_versions", {
    scope: perOwnerObject,
    content: ownerContent("name", "layout", "sources"),
    forget: deleteRows("name", "layout", "sources"),
    export: exportRows,
  }),
  tableEntry("personal-agent", "billy_page_values", {
    scope: perOwnerObject,
    content: ownerContent("data"),
    forget: deleteRows("record_ids"),
    export: exportRows,
  }),
  tableEntry("personal-agent", "billy_page_files", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "A File id, its page and version, and the ids of the records that it shows"
    ),
    forget: deleteRows("file_id", "record_ids"),
    export: exportRows,
  }),
];
