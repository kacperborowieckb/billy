import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import { Journal } from "../journal/journal.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { decodeGrantBounds, encodeGrantBounds } from "./grant-bound.ts";
import { calledToolOfGrantKind } from "./grant.ts";
import type { CallGrant, GrantOffer } from "./grant.ts";
import { grants } from "./grants-schema.ts";

export interface NewGrant {
  readonly eventId: string;
  readonly pendingApprovalId: string;
  readonly offer: GrantOffer;
  readonly catalogId: string;
  readonly tool: string;
}

interface RevokedGrant {
  readonly target: string;
}

export interface CoveringGrant {
  readonly grantId: string;
  readonly words: string;
}

const makeGrants = Effect.gen(function* makeGrantsEffect() {
  const { database } = yield* AgentStorage;
  const journal = yield* Journal;

  const liveOfKind = (kind: string) =>
    database
      .select({
        grantId: grants.createdFrom,
        words: grants.target,
        bounds: grants.bounds,
      })
      .from(grants)
      .where(and(eq(grants.kind, kind), isNull(grants.revokedAt)))
      .orderBy(asc(grants.createdAt), asc(grants.createdFrom))
      .pipe(Effect.orDie);

  const covering = Effect.fnUntraced(function* covering(grant: CallGrant) {
    for (const row of yield* liveOfKind(grant.kind)) {
      const bounds = decodeGrantBounds(row.bounds);
      if (Option.isSome(bounds) && (yield* grant.isCoveredBy(bounds.value))) {
        return Option.some<CoveringGrant>({
          grantId: row.grantId,
          words: row.words,
        });
      }
    }
    return Option.none<CoveringGrant>();
  });

  const isLiveId = (grantId: string) =>
    database
      .select({ createdFrom: grants.createdFrom })
      .from(grants)
      .where(and(eq(grants.createdFrom, grantId), isNull(grants.revokedAt)))
      .pipe(
        Effect.map((rows) => rows.length > 0),
        Effect.orDie
      );

  const store = Effect.fnUntraced(function* store({
    eventId,
    pendingApprovalId,
    offer,
    catalogId,
    tool,
  }: NewGrant) {
    const bounds = encodeGrantBounds(offer.bounds);
    const [stored] = yield* database
      .insert(grants)
      .values({
        createdFrom: pendingApprovalId,
        kind: offer.kind,
        target: offer.words,
        bounds,
        createdAt: DateTime.formatIso(yield* DateTime.now),
      })
      .onConflictDoNothing()
      .returning({ createdFrom: grants.createdFrom });
    if (stored === undefined) {
      return;
    }
    yield* journal.append({
      _tag: "GrantStored",
      eventId,
      pendingApprovalId,
      catalogId,
      tool,
    });
  }, Effect.orDie);

  const countUse = Effect.fnUntraced(function* countUse(grantId: string) {
    yield* database
      .update(grants)
      .set({
        uses: sql`${grants.uses} + 1`,
        lastUsedAt: DateTime.formatIso(yield* DateTime.now),
      })
      .where(and(eq(grants.createdFrom, grantId), isNull(grants.revokedAt)));
  }, Effect.orDie);

  const listLive = database
    .select({
      grantId: grants.createdFrom,
      kind: grants.kind,
      target: grants.target,
      uses: grants.uses,
      lastUsedAt: grants.lastUsedAt,
    })
    .from(grants)
    .where(isNull(grants.revokedAt))
    .orderBy(asc(grants.createdAt), asc(grants.createdFrom))
    .pipe(Effect.orDie);

  const revoke = (grantId: string) =>
    database
      .transaction(() =>
        Effect.gen(function* revokeEffect() {
          const [revoked] = yield* database
            .update(grants)
            .set({ revokedAt: DateTime.formatIso(yield* DateTime.now) })
            .where(
              and(eq(grants.createdFrom, grantId), isNull(grants.revokedAt))
            )
            .returning({ kind: grants.kind, target: grants.target });
          if (revoked === undefined) {
            return Option.none<RevokedGrant>();
          }
          yield* journal.append({
            _tag: "GrantRevoked",
            eventId: grantId,
            pendingApprovalId: grantId,
            ...calledToolOfGrantKind(revoked.kind),
          });
          return Option.some<RevokedGrant>({ target: revoked.target });
        })
      )
      .pipe(Effect.orDie);

  return { covering, isLiveId, store, countUse, listLive, revoke };
});

export class Grants extends Context.Service<
  Grants,
  Effect.Success<typeof makeGrants>
>()("Grants") {
  static readonly layer = Layer.effect(Grants, makeGrants);
}
