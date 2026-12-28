import type { DeviceId } from "@repo/contracts/pairing";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { valueIn } from "../check-values.ts";
import type { OwnerId } from "../owner-id.ts";
import type { ChannelIdentity } from "./channel-identity.ts";
import { deletionSteps } from "./deletion-steps.ts";

export const ownerStatuses = ["active", "suspended"] as const;

export const registrationStates = ["open", "closed"] as const;

export const owners = sqliteTable(
  "owners",
  {
    ownerId: text("owner_id").$type<OwnerId>().primaryKey().notNull(),
    status: text("status", { enum: ownerStatuses }).notNull(),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    check("owners_status_check", valueIn(table.status, ownerStatuses)),
  ]
);

export const channelIdentities = sqliteTable(
  "channel_identities",
  {
    channelIdentity: text("channel_identity")
      .$type<ChannelIdentity>()
      .primaryKey()
      .notNull(),
    ownerId: text("owner_id")
      .$type<OwnerId>()
      .notNull()
      .references(() => owners.ownerId),
  },
  (table) => [index("channel_identities_owner").on(table.ownerId)]
);

export const registration = sqliteTable(
  "registration",
  {
    singleton: integer("singleton").primaryKey().notNull(),
    state: text("state", { enum: registrationStates }).notNull(),
  },
  (table) => [
    check("registration_singleton_check", sql`${table.singleton} = 1`),
    check("registration_state_check", valueIn(table.state, registrationStates)),
  ]
);

export const devices = sqliteTable(
  "devices",
  {
    deviceId: text("device_id").$type<DeviceId>().primaryKey().notNull(),
    ownerId: text("owner_id")
      .$type<OwnerId>()
      .notNull()
      .references(() => owners.ownerId),
    secretHash: text("secret_hash").notNull(),
    deviceName: text("device_name").notNull(),
    pairedAt: text("paired_at").notNull(),
  },
  (table) => [index("devices_owner").on(table.ownerId)]
);

export const pairingCodes = sqliteTable(
  "pairing_codes",
  {
    codeHash: text("code_hash").primaryKey().notNull(),
    ownerId: text("owner_id")
      .$type<OwnerId>()
      .notNull()
      .references(() => owners.ownerId),
    expiresAt: text("expires_at").notNull(),
  },
  (table) => [
    index("pairing_codes_owner").on(table.ownerId),
    index("pairing_codes_expiry").on(table.expiresAt),
  ]
);

export const usedOwnerProofs = sqliteTable(
  "used_owner_proofs",
  {
    proofHash: text("proof_hash").primaryKey().notNull(),
    ownerId: text("owner_id")
      .$type<OwnerId>()
      .notNull()
      .references(() => owners.ownerId),
    expiresAt: text("expires_at").notNull(),
  },
  (table) => [
    index("used_owner_proofs_owner").on(table.ownerId),
    index("used_owner_proofs_expiry").on(table.expiresAt),
  ]
);

export const invites = sqliteTable(
  "invites",
  {
    inviteId: text("invite_id").primaryKey().notNull(),
    codeHash: text("code_hash").notNull(),
    friendLabel: text("friend_label").notNull(),
    inviterName: text("inviter_name").notNull(),
    createdAt: text("created_at").notNull(),
    expiresAt: text("expires_at").notNull(),
    cancelledAt: text("cancelled_at"),
    joinedAt: text("joined_at"),
    ownerId: text("owner_id")
      .$type<OwnerId>()
      .references(() => owners.ownerId),
  },
  (table) => [
    uniqueIndex("invites_code_hash").on(table.codeHash),
    uniqueIndex("invites_owner").on(table.ownerId),
    check(
      "invites_joined_check",
      sql`(${table.ownerId} IS NULL) = (${table.joinedAt} IS NULL)`
    ),
    check(
      "invites_one_end_check",
      sql`${table.ownerId} IS NULL OR ${table.cancelledAt} IS NULL`
    ),
  ]
);

export const firstOwnerClaim = sqliteTable(
  "first_owner_claim",
  {
    singleton: integer("singleton").primaryKey().notNull(),
    codeHash: text("code_hash").notNull(),
    createdAt: text("created_at").notNull(),
    expiresAt: text("expires_at").notNull(),
    claimedAt: text("claimed_at"),
    ownerId: text("owner_id")
      .$type<OwnerId>()
      .references(() => owners.ownerId),
    setupTimeZone: text("setup_time_zone"),
  },
  (table) => [
    check("first_owner_claim_singleton_check", sql`${table.singleton} = 1`),
    check(
      "first_owner_claim_claimed_check",
      sql`(${table.ownerId} IS NULL) = (${table.claimedAt} IS NULL)`
    ),
  ]
);

export const ownerRemovals = sqliteTable(
  "owner_removals",
  {
    ownerId: text("owner_id")
      .$type<OwnerId>()
      .primaryKey()
      .notNull()
      .references(() => owners.ownerId),
    removedAt: text("removed_at").notNull(),
    deleteAt: text("delete_at").notNull(),
    toldAt: text("told_at"),
    deletionStartedAt: text("deletion_started_at"),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    lastFailedStep: text("last_failed_step", { enum: deletionSteps }),
    lastFailedAt: text("last_failed_at"),
  },
  (table) => [
    index("owner_removals_delete_at").on(table.deleteAt),
    check(
      "owner_removals_last_failed_step_check",
      sql`${table.lastFailedStep} IS NULL OR ${valueIn(table.lastFailedStep, deletionSteps)}`
    ),
  ]
);
