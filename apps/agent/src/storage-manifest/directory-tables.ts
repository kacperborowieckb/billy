import {
  exportNone,
  exportRows,
  globalBecause,
  keepBecause,
  noOwnerContent,
  ownerColumn,
  tableEntry,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

export const directoryTables: readonly StorageEntry[] = [
  tableEntry("directory", "owners", {
    scope: ownerColumn("owner_id"),
    content: noOwnerContent("An Owner id, a status code, and a time"),
    forget: keepBecause(
      "The Directory routes messages to Owners. Forget-me for the account is out of scope of decision 0089"
    ),
    export: exportRows,
  }),
  tableEntry("directory", "channel_identities", {
    scope: ownerColumn("owner_id"),
    content: noOwnerContent("A channel identity of the Owner and an Owner id"),
    forget: keepBecause(
      "The Directory routes messages to Owners. Forget-me for the account is out of scope of decision 0089"
    ),
    export: exportRows,
  }),
  tableEntry("directory", "registration", {
    scope: globalBecause("One row that says if registration is open"),
    content: noOwnerContent("A singleton key and a state code"),
    forget: keepBecause("An Operator setting with no Owner content"),
    export: exportNone("An Operator setting"),
  }),
  tableEntry("directory", "d1_migrations", {
    scope: globalBecause("Migration bookkeeping of the database"),
    content: noOwnerContent("Migration names and times that wrangler writes"),
    forget: keepBecause("Migration bookkeeping with no Owner content"),
    export: exportNone("Migration bookkeeping"),
  }),
];
