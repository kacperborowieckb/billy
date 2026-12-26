import { and, eq, gt, isNull, notExists, sql } from "drizzle-orm";
import { Effect } from "effect";

import type { OwnerId } from "../owner-id.ts";
import { firstOwnerClaim, owners } from "./directory-schema.ts";
import { openDatabase, unavailable } from "./directory-session.ts";
import type { DirectoryDatabase } from "./directory-session.ts";
import { joinAsOwner } from "./owner-join.ts";
import type { OwnerJoin } from "./owner-join.ts";

export interface NewClaim {
  readonly codeHash: string;
  readonly createdAt: string;
  readonly expiresAt: string;
}

export type ClaimStatus =
  | { readonly state: "no_link" }
  | { readonly state: "waiting" | "expired"; readonly expiresAt: string }
  | { readonly state: "claimed"; readonly ownerId: OwnerId }
  | { readonly state: "owned_without_claim" };

const hasNoOwner = (db: DirectoryDatabase) =>
  notExists(db.select({ ownerId: owners.ownerId }).from(owners));

const isUsableClaim = (db: DirectoryDatabase, codeHash: string, now: string) =>
  and(
    eq(firstOwnerClaim.codeHash, codeHash),
    isNull(firstOwnerClaim.ownerId),
    gt(firstOwnerClaim.expiresAt, now),
    hasNoOwner(db)
  );

export const claimDirectory = (database: D1Database) => {
  const primary = () => openDatabase(database.withSession("first-primary"));

  const replaceClaim = Effect.fnUntraced(function* replaceClaim({
    codeHash,
    createdAt,
    expiresAt,
  }: NewClaim) {
    const db = yield* primary();
    const stored = yield* db
      .insert(firstOwnerClaim)
      .select(
        db
          .select({
            singleton: sql<number>`1`.as("singleton"),
            codeHash: sql<string>`${codeHash}`.as("code_hash"),
            createdAt: sql<string>`${createdAt}`.as("created_at"),
            expiresAt: sql<string>`${expiresAt}`.as("expires_at"),
            claimedAt: sql<null>`NULL`.as("claimed_at"),
            ownerId: sql<null>`NULL`.as("owner_id"),
          })
          .from(sql`(SELECT 1)`)
          .where(hasNoOwner(db))
      )
      .onConflictDoUpdate({
        target: firstOwnerClaim.singleton,
        set: { codeHash, createdAt, expiresAt },
      })
      .returning({ singleton: firstOwnerClaim.singleton })
      .pipe(Effect.mapError(unavailable));
    return stored.length > 0;
  });

  const isClaimUsable = Effect.fnUntraced(function* isClaimUsable(
    codeHash: string,
    now: string
  ) {
    const db = yield* primary();
    const rows = yield* db
      .select({ singleton: firstOwnerClaim.singleton })
      .from(firstOwnerClaim)
      .where(isUsableClaim(db, codeHash, now))
      .pipe(Effect.mapError(unavailable));
    return rows.length > 0;
  });

  const joinWithClaim = Effect.fnUntraced(function* joinWithClaim(
    join: OwnerJoin
  ) {
    const { codeHash, now } = join;
    const db = yield* primary();
    const isThisClaim = eq(firstOwnerClaim.codeHash, codeHash);
    return yield* joinAsOwner(
      db,
      {
        table: firstOwnerClaim,
        isUsable: isUsableClaim(db, codeHash, now),
        useFor: (ownerId, wasAdded) =>
          db
            .update(firstOwnerClaim)
            .set({ ownerId, claimedAt: now })
            .where(and(isThisClaim, wasAdded)),
        isUsedBy: (ownerId) =>
          and(isThisClaim, eq(firstOwnerClaim.ownerId, ownerId)),
      },
      join
    );
  });

  const claimStatus = Effect.fnUntraced(function* claimStatus(now: string) {
    const db = yield* primary();
    const ownersBeforeClaimRead = yield* db
      .select({ ownerId: owners.ownerId })
      .from(owners)
      .limit(1)
      .pipe(Effect.mapError(unavailable));
    const [claim] = yield* db
      .select({
        ownerId: firstOwnerClaim.ownerId,
        expiresAt: firstOwnerClaim.expiresAt,
      })
      .from(firstOwnerClaim)
      .pipe(Effect.mapError(unavailable));
    if (claim !== undefined && claim.ownerId !== null) {
      return {
        state: "claimed",
        ownerId: claim.ownerId,
      } satisfies ClaimStatus;
    }
    if (ownersBeforeClaimRead.length > 0) {
      return { state: "owned_without_claim" } satisfies ClaimStatus;
    }
    if (claim === undefined) {
      return { state: "no_link" } satisfies ClaimStatus;
    }
    const { expiresAt } = claim;
    return {
      state: expiresAt > now ? "waiting" : "expired",
      expiresAt,
    } satisfies ClaimStatus;
  });

  return { replaceClaim, isClaimUsable, joinWithClaim, claimStatus };
};
