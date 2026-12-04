import type { DeviceId } from "@repo/contracts/pairing";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

import { valueIn } from "../check-values.ts";
import type { OwnerId } from "../owner-id.ts";
import type { ChannelIdentity } from "./channel-identity.ts";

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
