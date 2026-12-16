import {
  and,
  asc,
  eq,
  isNotNull,
  isNull,
  lte,
  notExists,
  sql,
} from "drizzle-orm";
import { Effect } from "effect";

import type { OwnerId } from "../owner-id.ts";
import type { DeletionStep } from "./deletion-steps.ts";
import {
  channelIdentities,
  invites,
  ownerRemovals,
  owners,
} from "./directory-schema.ts";
import { openDatabase, runBatch, unavailable } from "./directory-session.ts";

export interface FriendRemovalRequest {
  readonly inviteId: string;
  readonly now: string;
  readonly deleteAt: string;
}

export interface JoinedFriend {
  readonly ownerId: OwnerId;
  readonly friendLabel: string;
  readonly inviterName: string;
}

export interface NotAFriend {
  readonly _tag: "NoSuchInvite" | "NotJoined";
}

export type FriendRemoval =
  | NotAFriend
  | { readonly _tag: "DeletionStarted" }
  | {
      readonly _tag: "Removed";
      readonly friend: JoinedFriend;
      readonly deleteAt: string;
    };

export type RemovalUndo =
  | NotAFriend
  | { readonly _tag: "DeletionStarted" }
  | { readonly _tag: "Undone"; readonly friend: JoinedFriend };

export interface FailedDeletion {
  readonly ownerId: OwnerId;
  readonly step: DeletionStep;
  readonly now: string;
}

type DirectoryDatabase = Effect.Success<ReturnType<typeof openDatabase>>;

const joinedFriendOf = Effect.fnUntraced(function* joinedFriendOf(
  db: DirectoryDatabase,
  inviteId: string
) {
  const [invite] = yield* db
    .select({
      ownerId: invites.ownerId,
      friendLabel: invites.friendLabel,
      inviterName: invites.inviterName,
    })
    .from(invites)
    .where(eq(invites.inviteId, inviteId))
    .pipe(Effect.mapError(unavailable));
  if (invite === undefined) {
    return { _tag: "NoSuchInvite" } satisfies NotAFriend;
  }
  const { ownerId, ...names } = invite;
  return ownerId === null
    ? ({ _tag: "NotJoined" } satisfies NotAFriend)
    : { _tag: "Joined" as const, friend: { ownerId, ...names } };
});

const removalOf = (db: DirectoryDatabase, ownerId: OwnerId) =>
  db
    .select()
    .from(ownerRemovals)
    .where(eq(ownerRemovals.ownerId, ownerId))
    .pipe(
      Effect.map((rows) => rows.at(0)),
      Effect.mapError(unavailable)
    );

export const removalDirectory = (database: D1Database) => {
  const primary = () => openDatabase(database.withSession("first-primary"));

  const removeFriend = Effect.fnUntraced(function* removeFriend({
    inviteId,
    now,
    deleteAt,
  }: FriendRemovalRequest) {
    const db = yield* primary();
    const joined = yield* joinedFriendOf(db, inviteId);
    if (joined._tag !== "Joined") {
      return joined satisfies FriendRemoval;
    }
    const { friend } = joined;
    yield* runBatch(db, [
      db
        .insert(ownerRemovals)
        .values({ ownerId: friend.ownerId, removedAt: now, deleteAt })
        .onConflictDoNothing(),
      db
        .update(owners)
        .set({ status: "suspended" })
        .where(eq(owners.ownerId, friend.ownerId)),
    ]).pipe(Effect.mapError(unavailable));
    const removal = yield* removalOf(db, friend.ownerId);
    return removal === undefined || removal.deletionStartedAt !== null
      ? ({ _tag: "DeletionStarted" } satisfies FriendRemoval)
      : ({
          _tag: "Removed",
          friend,
          deleteAt: removal.deleteAt,
        } satisfies FriendRemoval);
  });

  const claimRemovalText = Effect.fnUntraced(function* claimRemovalText(
    ownerId: OwnerId,
    now: string
  ) {
    const db = yield* primary();
    const claimed = yield* db
      .update(ownerRemovals)
      .set({ toldAt: now })
      .where(
        and(eq(ownerRemovals.ownerId, ownerId), isNull(ownerRemovals.toldAt))
      )
      .returning({ ownerId: ownerRemovals.ownerId })
      .pipe(Effect.mapError(unavailable));
    return claimed.length > 0;
  });

  const channelIdentitiesOf = Effect.fnUntraced(function* channelIdentitiesOf(
    ownerId: OwnerId
  ) {
    const db = yield* primary();
    const rows = yield* db
      .select({ channelIdentity: channelIdentities.channelIdentity })
      .from(channelIdentities)
      .where(eq(channelIdentities.ownerId, ownerId))
      .pipe(Effect.mapError(unavailable));
    return rows.map(({ channelIdentity }) => channelIdentity);
  });

  const undoFriendRemoval = Effect.fnUntraced(function* undoFriendRemoval(
    inviteId: string
  ) {
    const db = yield* primary();
    const joined = yield* joinedFriendOf(db, inviteId);
    if (joined._tag !== "Joined") {
      return joined satisfies RemovalUndo;
    }
    const { friend } = joined;
    const isThisOwner = eq(ownerRemovals.ownerId, friend.ownerId);
    yield* runBatch(db, [
      db
        .delete(ownerRemovals)
        .where(and(isThisOwner, isNull(ownerRemovals.deletionStartedAt))),
      db
        .update(owners)
        .set({ status: "active" })
        .where(
          and(
            eq(owners.ownerId, friend.ownerId),
            notExists(db.select().from(ownerRemovals).where(isThisOwner))
          )
        ),
    ]).pipe(Effect.mapError(unavailable));
    return (yield* removalOf(db, friend.ownerId)) === undefined
      ? ({ _tag: "Undone", friend } satisfies RemovalUndo)
      : ({ _tag: "DeletionStarted" } satisfies RemovalUndo);
  });

  const startDueDeletions = Effect.fnUntraced(function* startDueDeletions(
    now: string
  ) {
    const db = yield* primary();
    yield* db
      .update(ownerRemovals)
      .set({ deletionStartedAt: now })
      .where(
        and(
          lte(ownerRemovals.deleteAt, now),
          isNull(ownerRemovals.deletionStartedAt)
        )
      )
      .pipe(Effect.mapError(unavailable));
    const rows = yield* db
      .select({ ownerId: ownerRemovals.ownerId })
      .from(ownerRemovals)
      .where(isNotNull(ownerRemovals.deletionStartedAt))
      .orderBy(asc(ownerRemovals.deleteAt))
      .pipe(Effect.mapError(unavailable));
    return rows.map(({ ownerId }) => ownerId);
  });

  const recordFailedDeletion = Effect.fnUntraced(
    function* recordFailedDeletion({ ownerId, step, now }: FailedDeletion) {
      const db = yield* primary();
      yield* db
        .update(ownerRemovals)
        .set({
          failedAttempts: sql`${ownerRemovals.failedAttempts} + 1`,
          lastFailedStep: step,
          lastFailedAt: now,
        })
        .where(eq(ownerRemovals.ownerId, ownerId))
        .pipe(Effect.mapError(unavailable));
    }
  );

  const deleteRemovedOwner = Effect.fnUntraced(function* deleteRemovedOwner(
    ownerId: OwnerId
  ) {
    const db = yield* primary();
    yield* runBatch(db, [
      db
        .delete(channelIdentities)
        .where(eq(channelIdentities.ownerId, ownerId)),
      db.delete(invites).where(eq(invites.ownerId, ownerId)),
      db.delete(ownerRemovals).where(eq(ownerRemovals.ownerId, ownerId)),
      db.delete(owners).where(eq(owners.ownerId, ownerId)),
    ]).pipe(Effect.mapError(unavailable));
  });

  return {
    removeFriend,
    claimRemovalText,
    channelIdentitiesOf,
    undoFriendRemoval,
    startDueDeletions,
    recordFailedDeletion,
    deleteRemovedOwner,
  };
};
