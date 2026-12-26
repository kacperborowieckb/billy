import { asc, eq } from "drizzle-orm";
import { Context, Effect, Layer, Option, Schema } from "effect";

import { OwnerIdSchema } from "../owner-id.ts";
import type { OwnerId } from "../owner-id.ts";
import { ChannelIdentityTaken } from "./channel-identity-taken.ts";
import type { ChannelIdentity } from "./channel-identity.ts";
import { claimDirectory } from "./claim-directory.ts";
import { deviceDirectory } from "./device-directory.ts";
import {
  channelIdentities,
  ownerStatuses,
  owners,
  registration,
  registrationStates,
} from "./directory-schema.ts";
import { openDatabase, runBatch, unavailable } from "./directory-session.ts";
import { DirectoryUnavailable } from "./directory-unavailable.ts";
import { inviteDirectory } from "./invite-directory.ts";
import { removalDirectory } from "./removal-directory.ts";

export const OwnerStatusSchema = Schema.Literals(ownerStatuses);

export type OwnerStatus = typeof OwnerStatusSchema.Type;

export const RegistrationStateSchema = Schema.Literals(registrationStates);

export type RegistrationState = typeof RegistrationStateSchema.Type;

export interface DirectoryOwner {
  readonly ownerId: OwnerId;
  readonly status: OwnerStatus;
}

const takenIdentityMessage =
  "UNIQUE constraint failed: channel_identities.channel_identity";

const isTakenIdentity = (cause: unknown): boolean =>
  cause instanceof Error &&
  (cause.message.includes(takenIdentityMessage) ||
    isTakenIdentity(cause.cause));

const findOwnerIn = (
  session: D1DatabaseSession,
  channelIdentity: ChannelIdentity
) =>
  Effect.gen(function* findOwnerInEffect() {
    const database = yield* openDatabase(session);
    const rows = yield* database
      .select({ ownerId: owners.ownerId, status: owners.status })
      .from(channelIdentities)
      .innerJoin(owners, eq(owners.ownerId, channelIdentities.ownerId))
      .where(eq(channelIdentities.channelIdentity, channelIdentity))
      .pipe(Effect.mapError(unavailable));
    return rows.at(0);
  });

const makeDirectory = (database: D1Database) => {
  const findOwner = (channelIdentity: ChannelIdentity) =>
    Effect.gen(function* findOwnerEffect() {
      const replicaOwner = yield* findOwnerIn(
        database.withSession("first-unconstrained"),
        channelIdentity
      );
      const owner =
        replicaOwner ??
        (yield* findOwnerIn(
          database.withSession("first-primary"),
          channelIdentity
        ));
      return Option.fromNullishOr(owner);
    });

  const findOwnerOnPrimary = (channelIdentity: ChannelIdentity) =>
    findOwnerIn(database.withSession("first-primary"), channelIdentity).pipe(
      Effect.map(Option.fromNullishOr)
    );

  const hasOwner = Effect.fnUntraced(function* hasOwner(ownerId: OwnerId) {
    const db = yield* openDatabase(database.withSession("first-primary"));
    const rows = yield* db
      .select({ ownerId: owners.ownerId })
      .from(owners)
      .where(eq(owners.ownerId, ownerId))
      .pipe(Effect.mapError(unavailable));
    return rows.length > 0;
  });

  const listOwners = Effect.gen(function* listOwnersEffect() {
    const db = yield* openDatabase(database.withSession("first-primary"));
    return yield* db
      .select({ ownerId: owners.ownerId, status: owners.status })
      .from(owners)
      .orderBy(asc(owners.createdAt), asc(owners.ownerId))
      .pipe(Effect.mapError(unavailable));
  });

  const addOwner = (channelIdentity: Option.Option<ChannelIdentity>) =>
    Effect.gen(function* addOwnerEffect() {
      const ownerId = OwnerIdSchema.make(crypto.randomUUID());
      const session = database.withSession("first-primary");
      const db = yield* openDatabase(session);
      const insertOwner = db.insert(owners).values({
        ownerId,
        status: "active",
        createdAt: new Date().toISOString(),
      });
      const inserts = Option.match(channelIdentity, {
        onNone: () => [insertOwner],
        onSome: (identity) => [
          insertOwner,
          db
            .insert(channelIdentities)
            .values({ channelIdentity: identity, ownerId }),
        ],
      });
      yield* runBatch(db, inserts).pipe(
        Effect.mapError((cause) =>
          Option.isSome(channelIdentity) && isTakenIdentity(cause)
            ? new ChannelIdentityTaken({
                channelIdentity: channelIdentity.value,
              })
            : unavailable(cause)
        )
      );
      return ownerId;
    });

  const registrationState = Effect.gen(function* registrationStateEffect() {
    const db = yield* openDatabase(database.withSession("first-primary"));
    const rows = yield* db
      .select({ state: registration.state })
      .from(registration)
      .where(eq(registration.singleton, 1))
      .pipe(Effect.mapError(unavailable));
    const row = rows.at(0);
    if (row === undefined) {
      return yield* new DirectoryUnavailable({
        cause: "The registration row is missing",
      });
    }
    return row.state;
  });

  return {
    findOwner,
    findOwnerOnPrimary,
    hasOwner,
    listOwners,
    addOwner,
    registrationState,
    ...deviceDirectory(database),
    ...inviteDirectory(database),
    ...claimDirectory(database),
    ...removalDirectory(database),
  };
};

export class Directory extends Context.Service<
  Directory,
  ReturnType<typeof makeDirectory>
>()("Directory") {
  static readonly layer = (database: D1Database) =>
    Layer.succeed(Directory, makeDirectory(database));
}
