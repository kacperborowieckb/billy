import { and, asc, eq, exists, gt, isNull, notExists, sql } from "drizzle-orm";
import { Effect, Option } from "effect";

import { OwnerIdSchema } from "../owner-id.ts";
import type { OwnerId } from "../owner-id.ts";
import type { ChannelIdentity } from "./channel-identity.ts";
import type { DeletionStep } from "./deletion-steps.ts";
import {
  channelIdentities,
  invites,
  ownerRemovals,
  owners,
} from "./directory-schema.ts";
import { openDatabase, runBatch, unavailable } from "./directory-session.ts";
import { inviteStateAt } from "./invite-state.ts";
import type { InviteState } from "./invite-state.ts";

export interface NewInvite {
  readonly inviteId: string;
  readonly codeHash: string;
  readonly friendLabel: string;
  readonly inviterName: string;
  readonly createdAt: string;
  readonly expiresAt: string;
}

export interface ListedRemoval {
  readonly deleteAt: string;
  readonly deletionStartedAt: string | null;
  readonly failedAttempts: number;
  readonly lastFailedStep: DeletionStep | null;
  readonly lastFailedAt: string | null;
}

export interface ListedInvite {
  readonly inviteId: string;
  readonly friendLabel: string;
  readonly state: InviteState;
  readonly expiresAt: string;
  readonly ownerId: OwnerId | null;
  readonly removal: ListedRemoval | null;
}

export interface InviteJoin {
  readonly codeHash: string;
  readonly channelIdentity: ChannelIdentity;
  readonly now: string;
}

export type InviteJoinOutcome =
  | { readonly _tag: "Joined"; readonly ownerId: OwnerId }
  | { readonly _tag: "AlreadyOwner" }
  | { readonly _tag: "NotUsable" };

export type InviteCancel = "Cancelled" | "AlreadyUsed" | "NoSuchInvite";

const isUsableInvite = (codeHash: string, now: string) =>
  and(
    eq(invites.codeHash, codeHash),
    isNull(invites.ownerId),
    isNull(invites.cancelledAt),
    gt(invites.expiresAt, now)
  );

export const inviteDirectory = (database: D1Database) => {
  const primary = () => openDatabase(database.withSession("first-primary"));

  const addInvite = Effect.fnUntraced(function* addInvite(invite: NewInvite) {
    const db = yield* primary();
    yield* db.insert(invites).values(invite).pipe(Effect.mapError(unavailable));
  });

  const findUsableInvite = Effect.fnUntraced(function* findUsableInvite(
    codeHash: string,
    now: string
  ) {
    const db = yield* primary();
    const rows = yield* db
      .select({ inviterName: invites.inviterName })
      .from(invites)
      .where(isUsableInvite(codeHash, now))
      .pipe(Effect.mapError(unavailable));
    return Option.fromNullishOr(rows.at(0));
  });

  const joinWithInvite = Effect.fnUntraced(function* joinWithInvite({
    codeHash,
    channelIdentity,
    now,
  }: InviteJoin) {
    const db = yield* primary();
    const newOwnerId = OwnerIdSchema.make(crypto.randomUUID());
    const newOwner = db
      .select({ ownerId: owners.ownerId })
      .from(owners)
      .where(eq(owners.ownerId, newOwnerId));
    const insertOwner = db.insert(owners).select(
      db
        .select({
          ownerId: sql<OwnerId>`${newOwnerId}`.as("owner_id"),
          status: sql<"active">`'active'`.as("status"),
          createdAt: sql<string>`${now}`.as("created_at"),
        })
        .from(invites)
        .where(
          and(
            isUsableInvite(codeHash, now),
            notExists(
              db
                .select({ ownerId: channelIdentities.ownerId })
                .from(channelIdentities)
                .where(eq(channelIdentities.channelIdentity, channelIdentity))
            )
          )
        )
    );
    const insertIdentity = db.insert(channelIdentities).select(
      db
        .select({
          channelIdentity: sql<ChannelIdentity>`${channelIdentity}`.as(
            "channel_identity"
          ),
          ownerId: owners.ownerId,
        })
        .from(owners)
        .where(eq(owners.ownerId, newOwnerId))
    );
    const useInvite = db
      .update(invites)
      .set({ ownerId: newOwnerId, joinedAt: now })
      .where(and(eq(invites.codeHash, codeHash), exists(newOwner)));
    yield* runBatch(db, [insertOwner, insertIdentity, useInvite]).pipe(
      Effect.mapError(unavailable)
    );
    const rows = yield* db
      .select({
        ownerId: channelIdentities.ownerId,
        inviteId: invites.inviteId,
      })
      .from(channelIdentities)
      .leftJoin(
        invites,
        and(
          eq(invites.ownerId, channelIdentities.ownerId),
          eq(invites.codeHash, codeHash)
        )
      )
      .where(eq(channelIdentities.channelIdentity, channelIdentity))
      .pipe(Effect.mapError(unavailable));
    const owner = rows.at(0);
    if (owner === undefined) {
      return { _tag: "NotUsable" } satisfies InviteJoinOutcome;
    }
    return owner.inviteId === null
      ? ({ _tag: "AlreadyOwner" } satisfies InviteJoinOutcome)
      : ({
          _tag: "Joined",
          ownerId: owner.ownerId,
        } satisfies InviteJoinOutcome);
  });

  const listInvites = Effect.fnUntraced(function* listInvites(now: string) {
    const db = yield* primary();
    const rows = yield* db
      .select({
        inviteId: invites.inviteId,
        friendLabel: invites.friendLabel,
        expiresAt: invites.expiresAt,
        ownerId: invites.ownerId,
        cancelledAt: invites.cancelledAt,
        removedAt: ownerRemovals.removedAt,
        removal: {
          deleteAt: ownerRemovals.deleteAt,
          deletionStartedAt: ownerRemovals.deletionStartedAt,
          failedAttempts: ownerRemovals.failedAttempts,
          lastFailedStep: ownerRemovals.lastFailedStep,
          lastFailedAt: ownerRemovals.lastFailedAt,
        },
      })
      .from(invites)
      .leftJoin(ownerRemovals, eq(ownerRemovals.ownerId, invites.ownerId))
      .orderBy(asc(invites.createdAt), asc(invites.inviteId))
      .pipe(Effect.mapError(unavailable));
    return rows.map(({ cancelledAt, removedAt, ...invite }): ListedInvite => ({
      ...invite,
      state: inviteStateAt({ ...invite, cancelledAt, removedAt }, now),
    }));
  });

  const cancelInvite = Effect.fnUntraced(function* cancelInvite(
    inviteId: string,
    now: string
  ) {
    const db = yield* primary();
    yield* db
      .update(invites)
      .set({ cancelledAt: now })
      .where(
        and(
          eq(invites.inviteId, inviteId),
          isNull(invites.ownerId),
          isNull(invites.cancelledAt)
        )
      )
      .pipe(Effect.mapError(unavailable));
    const rows = yield* db
      .select({ ownerId: invites.ownerId })
      .from(invites)
      .where(eq(invites.inviteId, inviteId))
      .pipe(Effect.mapError(unavailable));
    const invite = rows.at(0);
    if (invite === undefined) {
      return "NoSuchInvite" satisfies InviteCancel;
    }
    return invite.ownerId === null
      ? ("Cancelled" satisfies InviteCancel)
      : ("AlreadyUsed" satisfies InviteCancel);
  });

  return {
    addInvite,
    findUsableInvite,
    joinWithInvite,
    listInvites,
    cancelInvite,
  };
};
