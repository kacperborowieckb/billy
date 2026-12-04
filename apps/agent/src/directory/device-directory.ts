import type { DeviceId } from "@repo/contracts/pairing";
import { and, asc, eq, gt, like, lte, notExists, sql } from "drizzle-orm";
import { Effect, Option } from "effect";

import type { OwnerId } from "../owner-id.ts";
import { channelIdentityOf } from "./channel-identity.ts";
import {
  channelIdentities,
  devices,
  owners,
  pairingCodes,
  usedOwnerProofs,
} from "./directory-schema.ts";
import type { ownerStatuses } from "./directory-schema.ts";
import { openDatabase, runBatch, unavailable } from "./directory-session.ts";

export interface NewPairingCode {
  readonly ownerId: OwnerId;
  readonly codeHash: string;
  readonly now: string;
  readonly expiresAt: string;
}

export interface ProvenPairingCode extends NewPairingCode {
  readonly proofHash: string;
  readonly proofExpiresAt: string;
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

export interface PairedDeviceRow {
  readonly deviceId: DeviceId;
  readonly deviceName: string;
  readonly pairedAt: string;
}

export interface DeviceOfOwner {
  readonly ownerId: OwnerId;
  readonly deviceId: DeviceId;
}

export interface UsedOwnerProof {
  readonly proofHash: string;
  readonly now: string;
  readonly expiresAt: string;
}

export type DeviceRevoke = "Revoked" | "NoSuchDevice";

export type ProvenDeviceRevoke = DeviceRevoke | "ProofUsed";

export interface DeviceRecord {
  readonly ownerId: OwnerId;
  readonly secretHash: string;
  readonly status: (typeof ownerStatuses)[number];
}

const deviceChannel = "app";

const deviceIdentityPrefix = `${deviceChannel}:`;

export const deviceIdentityOf = (deviceId: DeviceId) =>
  channelIdentityOf(deviceChannel, deviceId);

type DirectoryDatabase = Effect.Success<ReturnType<typeof openDatabase>>;

const deviceOfOwnerExists = (
  db: DirectoryDatabase,
  { ownerId, deviceId }: DeviceOfOwner
) =>
  db
    .select({ deviceId: devices.deviceId })
    .from(devices)
    .where(and(eq(devices.deviceId, deviceId), eq(devices.ownerId, ownerId)))
    .pipe(
      Effect.map((rows) => rows.length > 0),
      Effect.mapError(unavailable)
    );

const deleteDeviceOfOwner = (
  db: DirectoryDatabase,
  { ownerId, deviceId }: DeviceOfOwner,
  unlessProofUsed: string | null
) => {
  const proofIsFree =
    unlessProofUsed === null
      ? undefined
      : notExists(
          db
            .select({ proofHash: usedOwnerProofs.proofHash })
            .from(usedOwnerProofs)
            .where(eq(usedOwnerProofs.proofHash, unlessProofUsed))
        );
  return [
    db
      .delete(channelIdentities)
      .where(
        and(
          eq(channelIdentities.channelIdentity, deviceIdentityOf(deviceId)),
          eq(channelIdentities.ownerId, ownerId),
          proofIsFree
        )
      ),
    db
      .delete(devices)
      .where(
        and(
          eq(devices.deviceId, deviceId),
          eq(devices.ownerId, ownerId),
          proofIsFree
        )
      ),
  ];
};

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

  const addPairingCodeForProof = Effect.fnUntraced(
    function* addPairingCodeForProof({
      ownerId,
      codeHash,
      now,
      expiresAt,
      proofHash,
      proofExpiresAt,
    }: ProvenPairingCode) {
      const db = yield* openDatabase(database.withSession("first-primary"));
      const insertCode = db.insert(pairingCodes).select(
        db
          .select({
            codeHash: sql<string>`${codeHash}`.as("code_hash"),
            ownerId: sql<OwnerId>`${ownerId}`.as("owner_id"),
            expiresAt: sql<string>`${expiresAt}`.as("expires_at"),
          })
          .from(owners)
          .where(
            and(
              eq(owners.ownerId, ownerId),
              eq(owners.status, "active"),
              notExists(
                db
                  .select({ proofHash: usedOwnerProofs.proofHash })
                  .from(usedOwnerProofs)
                  .where(eq(usedOwnerProofs.proofHash, proofHash))
              )
            )
          )
      );
      yield* runBatch(db, [
        db.delete(usedOwnerProofs).where(lte(usedOwnerProofs.expiresAt, now)),
        db.delete(pairingCodes).where(lte(pairingCodes.expiresAt, now)),
        insertCode,
        db
          .insert(usedOwnerProofs)
          .values({ proofHash, ownerId, expiresAt: proofExpiresAt })
          .onConflictDoNothing(),
      ]).pipe(Effect.mapError(unavailable));
      const added = yield* db
        .select({ codeHash: pairingCodes.codeHash })
        .from(pairingCodes)
        .where(eq(pairingCodes.codeHash, codeHash))
        .pipe(Effect.mapError(unavailable));
      return added.length > 0;
    }
  );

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
        .innerJoin(owners, eq(owners.ownerId, pairingCodes.ownerId))
        .where(
          and(
            eq(pairingCodes.codeHash, codeHash),
            gt(pairingCodes.expiresAt, now),
            eq(owners.status, "active")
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
    const db = yield* openDatabase(database.withSession("first-primary"));
    const rows: readonly DeviceRecord[] = yield* db
      .select({
        ownerId: devices.ownerId,
        secretHash: devices.secretHash,
        status: owners.status,
      })
      .from(devices)
      .innerJoin(owners, eq(owners.ownerId, devices.ownerId))
      .where(eq(devices.deviceId, deviceId))
      .pipe(Effect.mapError(unavailable));
    return Option.fromNullishOr(rows.at(0));
  });

  const listDevices = Effect.fnUntraced(function* listDevices(
    ownerId: OwnerId
  ) {
    const db = yield* openDatabase(database.withSession("first-primary"));
    const rows: readonly PairedDeviceRow[] = yield* db
      .select({
        deviceId: devices.deviceId,
        deviceName: devices.deviceName,
        pairedAt: devices.pairedAt,
      })
      .from(devices)
      .where(eq(devices.ownerId, ownerId))
      .orderBy(asc(devices.pairedAt), asc(devices.deviceId))
      .pipe(Effect.mapError(unavailable));
    return rows;
  });

  const revokeDevice = Effect.fnUntraced(function* revokeDevice(
    device: DeviceOfOwner
  ) {
    const db = yield* openDatabase(database.withSession("first-primary"));
    if (!(yield* deviceOfOwnerExists(db, device))) {
      return "NoSuchDevice" satisfies DeviceRevoke;
    }
    yield* runBatch(db, deleteDeviceOfOwner(db, device, null)).pipe(
      Effect.mapError(unavailable)
    );
    return "Revoked" satisfies DeviceRevoke;
  });

  const revokeDeviceForProof = Effect.fnUntraced(function* revokeDeviceForProof(
    device: DeviceOfOwner,
    proof: UsedOwnerProof
  ) {
    const db = yield* openDatabase(database.withSession("first-primary"));
    if (!(yield* deviceOfOwnerExists(db, device))) {
      return "NoSuchDevice" satisfies ProvenDeviceRevoke;
    }
    yield* runBatch(db, [
      db
        .delete(usedOwnerProofs)
        .where(lte(usedOwnerProofs.expiresAt, proof.now)),
      ...deleteDeviceOfOwner(db, device, proof.proofHash),
      db
        .insert(usedOwnerProofs)
        .values({
          proofHash: proof.proofHash,
          ownerId: device.ownerId,
          expiresAt: proof.expiresAt,
        })
        .onConflictDoNothing(),
    ]).pipe(Effect.mapError(unavailable));
    return (yield* deviceOfOwnerExists(db, device))
      ? ("ProofUsed" satisfies ProvenDeviceRevoke)
      : ("Revoked" satisfies ProvenDeviceRevoke);
  });

  const forgetDevices = Effect.fnUntraced(function* forgetDevices(
    ownerId: OwnerId
  ) {
    const db = yield* openDatabase(database.withSession("first-primary"));
    yield* runBatch(db, [
      db
        .delete(channelIdentities)
        .where(
          and(
            eq(channelIdentities.ownerId, ownerId),
            like(channelIdentities.channelIdentity, `${deviceIdentityPrefix}%`)
          )
        ),
      db.delete(devices).where(eq(devices.ownerId, ownerId)),
      db.delete(pairingCodes).where(eq(pairingCodes.ownerId, ownerId)),
      db.delete(usedOwnerProofs).where(eq(usedOwnerProofs.ownerId, ownerId)),
    ]).pipe(Effect.mapError(unavailable));
  });

  return {
    addPairingCode,
    addPairingCodeForProof,
    pairDevice,
    findDevice,
    listDevices,
    revokeDevice,
    revokeDeviceForProof,
    forgetDevices,
  };
};
