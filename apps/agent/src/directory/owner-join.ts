import { and, eq, exists, notExists, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { Effect } from "effect";

import { OwnerIdSchema } from "../owner-id.ts";
import type { OwnerId } from "../owner-id.ts";
import type { ChannelIdentity } from "./channel-identity.ts";
import { channelIdentities, owners } from "./directory-schema.ts";
import { runBatch, unavailable } from "./directory-session.ts";
import type { BatchQuery, DirectoryDatabase } from "./directory-session.ts";

export interface OwnerJoin {
  readonly codeHash: string;
  readonly channelIdentity: ChannelIdentity;
  readonly now: string;
}

export type OwnerJoinOutcome =
  | { readonly _tag: "Joined"; readonly ownerId: OwnerId }
  | { readonly _tag: "AlreadyOwner" }
  | { readonly _tag: "NotUsable" };

interface JoinLink {
  readonly table: SQLiteTable;
  readonly isUsable: SQL | undefined;
  readonly useFor: (newOwnerId: OwnerId, wasAdded: SQL) => BatchQuery;
  readonly isUsedBy: (ownerId: OwnerId) => SQL | undefined;
}

export const joinAsOwner = Effect.fnUntraced(function* joinAsOwner(
  db: DirectoryDatabase,
  link: JoinLink,
  { channelIdentity, now }: OwnerJoin
) {
  const newOwnerId = OwnerIdSchema.make(crypto.randomUUID());
  const isKnownPerson = eq(channelIdentities.channelIdentity, channelIdentity);
  const insertOwner = db.insert(owners).select(
    db
      .select({
        ownerId: sql<OwnerId>`${newOwnerId}`.as("owner_id"),
        status: sql<"active">`'active'`.as("status"),
        createdAt: sql<string>`${now}`.as("created_at"),
      })
      .from(link.table)
      .where(
        and(
          link.isUsable,
          notExists(
            db
              .select({ ownerId: channelIdentities.ownerId })
              .from(channelIdentities)
              .where(isKnownPerson)
          )
        )
      )
  );
  const newOwner = db
    .select({ ownerId: owners.ownerId })
    .from(owners)
    .where(eq(owners.ownerId, newOwnerId));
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
  yield* runBatch(db, [
    insertOwner,
    insertIdentity,
    link.useFor(newOwnerId, exists(newOwner)),
  ]).pipe(Effect.mapError(unavailable));
  const [person] = yield* db
    .select({ ownerId: channelIdentities.ownerId })
    .from(channelIdentities)
    .where(isKnownPerson)
    .pipe(Effect.mapError(unavailable));
  if (person === undefined) {
    return { _tag: "NotUsable" } satisfies OwnerJoinOutcome;
  }
  const uses = yield* db
    .select({ used: sql<number>`1` })
    .from(link.table)
    .where(link.isUsedBy(person.ownerId))
    .pipe(Effect.mapError(unavailable));
  return uses.length === 0
    ? ({ _tag: "AlreadyOwner" } satisfies OwnerJoinOutcome)
    : ({
        _tag: "Joined",
        ownerId: person.ownerId,
      } satisfies OwnerJoinOutcome);
});
