import type { DeviceId } from "@repo/contracts/pairing";
import { and, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { Effect, Option } from "effect";

import type { OwnerId } from "../owner-id.ts";
import { channelIdentityOf } from "./channel-identity.ts";
import {
  channelIdentities,
  devices,
  owners,
  pairingCodes,
} from "./directory-schema.ts";
import type { ownerStatuses } from "./directory-schema.ts";
import { openDatabase, runBatch, unavailable } from "./directory-session.ts";

export interface NewPairingCode {
  readonly ownerId: OwnerId;
  readonly codeHash: string;
  readonly now: string;
  readonly expiresAt: string;
}

export interface NewDevice {
  readonly deviceId: DeviceId;
  readonly secretHash: string;
  readonly deviceName: string;
}

export interface DevicePairing {
  readonly codeHash: string;
  readonly now: string;
  readonly device: NewDevice;
}

export interface DeviceRecord {
  readonly ownerId: OwnerId;
  readonly secretHash: string;
  readonly status: (typeof ownerStatuses)[number];
}

const deviceChannel = "app";

const deviceIdentityPrefix = `${deviceChannel}:`;

export const deviceIdentityOf = (deviceId: DeviceId) =>
  channelIdentityOf(deviceChannel, deviceId);

const findDeviceIn = Effect.fnUntraced(function* findDeviceIn(
  session: D1DatabaseSession,
  deviceId: DeviceId
) {
  const db = yield* openDatabase(session);
  const rows = yield* db
    .select({
      ownerId: devices.ownerId,
      secretHash: devices.secretHash,
      status: owners.status,
    })
    .from(devices)
    .innerJoin(owners, eq(owners.ownerId, devices.ownerId))
    .where(eq(devices.deviceId, deviceId))
    .pipe(Effect.mapError(unavailable));
  return rows.at(0);
});

export const deviceDirectory = (database: D1Database) => {
  const addPairingCode = Effect.fnUntraced(function* addPairingCode({
    ownerId,
    codeHash,
    now,
    expiresAt,
  }: NewPairingCode) {
    const db = yield* openDatabase(database.withSession("first-primary"));
    yield* runBatch(db, [
      db.delete(pairingCodes).where(lte(pairingCodes.expiresAt, now)),
      db.insert(pairingCodes).values({ codeHash, ownerId, expiresAt }),
    ]).pipe(Effect.mapError(unavailable));
  });

  const pairDevice = Effect.fnUntraced(function* pairDevice({
    codeHash,
    now,
    device,
  }: DevicePairing) {
    const db = yield* openDatabase(database.withSession("first-primary"));
    const insertDevice = db.insert(devices).select(
      db
        .select({
          deviceId: sql<DeviceId>`${device.deviceId}`.as("device_id"),
          ownerId: pairingCodes.ownerId,
          secretHash: sql<string>`${device.secretHash}`.as("secret_hash"),
          deviceName: sql<string>`${device.deviceName}`.as("device_name"),
          pairedAt: sql<string>`${now}`.as("paired_at"),
        })
        .from(pairingCodes)
        .where(
          and(
            eq(pairingCodes.codeHash, codeHash),
            gt(pairingCodes.expiresAt, now)
          )
        )
    );
    const insertIdentity = db.insert(channelIdentities).select(
      db
        .select({
          channelIdentity: sql<string>`${deviceIdentityOf(device.deviceId)}`.as(
            "channel_identity"
          ),
          ownerId: devices.ownerId,
        })
        .from(devices)
        .where(eq(devices.deviceId, device.deviceId))
    );
    const useCode = db
      .delete(pairingCodes)
      .where(eq(pairingCodes.codeHash, codeHash));
    yield* runBatch(db, [insertDevice, insertIdentity, useCode]).pipe(
      Effect.mapError(unavailable)
    );
    const paired = yield* db
      .select({ ownerId: devices.ownerId })
      .from(devices)
      .where(eq(devices.deviceId, device.deviceId))
      .pipe(Effect.mapError(unavailable));
    return Option.fromNullishOr(paired.at(0)?.ownerId);
  });

  const findDevice = Effect.fnUntraced(function* findDevice(
    deviceId: DeviceId
  ) {
    const replicaDevice = yield* findDeviceIn(
      database.withSession("first-unconstrained"),
      deviceId
    );
    const device: DeviceRecord | undefined =
      replicaDevice ??
      (yield* findDeviceIn(database.withSession("first-primary"), deviceId));
    return Option.fromNullishOr(device);
  });

  const forgetDevices = Effect.fnUntraced(function* forgetDevices(
    ownerId: OwnerId
  ) {
    const db = yield* openDatabase(database.withSession("first-primary"));
    const deviceIdentities = db
      .select({
        channelIdentity: sql<string>`${deviceIdentityPrefix} || ${devices.deviceId}`,
      })
      .from(devices)
      .where(eq(devices.ownerId, ownerId));
    yield* runBatch(db, [
      db
        .delete(channelIdentities)
        .where(
          and(
            eq(channelIdentities.ownerId, ownerId),
            inArray(channelIdentities.channelIdentity, deviceIdentities)
          )
        ),
      db.delete(devices).where(eq(devices.ownerId, ownerId)),
      db.delete(pairingCodes).where(eq(pairingCodes.ownerId, ownerId)),
    ]).pipe(Effect.mapError(unavailable));
  });

  return { addPairingCode, pairDevice, findDevice, forgetDevices };
};
