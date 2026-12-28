import {
  deleteRows,
  exportNone,
  exportRows,
  globalBecause,
  keepBecause,
  noOwnerContent,
  ownerColumn,
  ownerContent,
  tableEntry,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

export const directoryTables: readonly StorageEntry[] = [
  tableEntry("directory", "owners", {
    scope: ownerColumn("owner_id"),
    content: noOwnerContent("An Owner id, a status code, and a time"),
    forget: keepBecause(
      "The Directory routes messages to Owners, so a Forget of picked items keeps the row. Forget-me for the account deletes it (Directory deleteRemovedOwner)"
    ),
    export: exportRows,
  }),
  tableEntry("directory", "channel_identities", {
    scope: ownerColumn("owner_id"),
    content: noOwnerContent("A channel identity of the Owner and an Owner id"),
    forget: keepBecause(
      "The Directory routes messages to Owners, so a Forget of picked items keeps the row. Forget-me for the account deletes it (Directory deleteRemovedOwner)"
    ),
    export: exportRows,
  }),
  tableEntry("directory", "devices", {
    scope: ownerColumn("owner_id"),
    content: ownerContent("device_name"),
    forget: {
      ...deleteRows("owner_id"),
      reason:
        "Forget-me for the account deletes the Devices, their Channel Identities, and their device secret hashes (Directory forgetDevices). A Forget of picked items has no id in these rows",
    },
    export: exportRows,
  }),
  tableEntry("directory", "pairing_codes", {
    scope: ownerColumn("owner_id"),
    content: noOwnerContent(
      "The hash of a one-time pairing code, an Owner id, and an expiry time"
    ),
    forget: {
      ...deleteRows("owner_id"),
      reason:
        "Forget-me for the account deletes the open pairing codes of the Owner (Directory forgetDevices)",
    },
    export: exportNone("A one-time code that is valid for 10 minutes"),
  }),
  tableEntry("directory", "used_owner_proofs", {
    scope: ownerColumn("owner_id"),
    content: noOwnerContent(
      "The hash of a used Telegram login proof, an Owner id, and an expiry time"
    ),
    forget: {
      ...deleteRows("owner_id"),
      reason:
        "Forget-me for the account deletes the used login proofs of the Owner (Directory forgetDevices)",
    },
    export: exportNone("A used login proof that ends after 11 minutes"),
  }),
  tableEntry("directory", "invites", {
    scope: ownerColumn("owner_id"),
    content: ownerContent("friend_label", "inviter_name"),
    forget: keepBecause(
      "The Operator's record of who joined with which invite. A Forget of picked items has no id in these rows. Forget-me for the account deletes the invite of the Owner (Directory deleteRemovedOwner)"
    ),
    export: exportNone("An Operator record, with the hash of a used code"),
  }),
  tableEntry("directory", "first_owner_claim", {
    scope: ownerColumn("owner_id"),
    content: noOwnerContent(
      "The hash of the code of the claim link, its times, the id of the Owner who claimed the Instance, and the time zone of the computer that made the link"
    ),
    forget: keepBecause(
      "The Operator's record that the Instance is claimed. A Forget of picked items has no id in this row, and the removal of a friend cannot remove the first Owner"
    ),
    export: exportNone("An Operator record, with the hash of a used code"),
  }),
  tableEntry("directory", "owner_removals", {
    scope: ownerColumn("owner_id"),
    content: noOwnerContent(
      "An Owner id, the times of the removal and the deletion, and the count and step code of failed attempts"
    ),
    forget: keepBecause(
      "The state of a removal. Forget-me for the account deletes the row in its last step (Directory deleteRemovedOwner)"
    ),
    export: exportNone("Working state of a removal"),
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
