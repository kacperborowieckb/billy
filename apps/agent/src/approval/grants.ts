import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import { Journal } from "../journal/journal.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { calledToolOfGrantKind } from "./grant.ts";
import type { CallGrant } from "./grant.ts";
import { grants } from "./grants-schema.ts";

export interface NewGrant {
  readonly eventId: string;
  readonly pendingApprovalId: string;
  readonly kind: string;
  readonly target: string;
  readonly catalogId: string;
  readonly tool: string;
}

type GrantedKind = Pick<CallGrant, "kind" | "target">;

const liveRow = ({ kind, target }: GrantedKind) =>
  and(
    eq(grants.kind, kind),
    eq(grants.target, target),
    isNull(grants.revokedAt)
  );

const makeGrants = Effect.gen(function* makeGrantsEffect() {
  const { database } = yield* AgentStorage;
  const journal = yield* Journal;

  const liveIdOf = (granted: GrantedKind) =>
    database
      .select({ createdFrom: grants.createdFrom })
      .from(grants)
      .where(liveRow(granted))
      .pipe(
        Effect.map(([row]) => Option.fromNullishOr(row?.createdFrom)),
        Effect.orDie
      );

  const isLive = (granted: GrantedKind) =>
    liveIdOf(granted).pipe(Effect.map(Option.isSome));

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
    kind,
    target,
    catalogId,
    tool,
  }: NewGrant) {
    if (yield* isLive({ kind, target })) {
      return;
    }
    yield* database.insert(grants).values({
      createdFrom: pendingApprovalId,
      kind,
      target,
      createdAt: DateTime.formatIso(yield* DateTime.now),
    });
    yield* journal.append({
      _tag: "GrantStored",
      eventId,
      pendingApprovalId,
      catalogId,
      tool,
    });
  }, Effect.orDie);

  const countUse = Effect.fnUntraced(function* countUse(granted: GrantedKind) {
    yield* database
      .update(grants)
      .set({
        uses: sql`${grants.uses} + 1`,
        lastUsedAt: DateTime.formatIso(yield* DateTime.now),
      })
      .where(liveRow(granted));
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
            return Option.none<GrantedKind>();
          }
          yield* journal.append({
            _tag: "GrantRevoked",
            eventId: grantId,
            pendingApprovalId: grantId,
            ...calledToolOfGrantKind(revoked.kind),
          });
          return Option.some<GrantedKind>(revoked);
        })
      )
      .pipe(Effect.orDie);

  return { isLive, liveIdOf, isLiveId, store, countUse, listLive, revoke };
});

export class Grants extends Context.Service<
  Grants,
  Effect.Success<typeof makeGrants>
>()("Grants") {
  static readonly layer = Layer.effect(Grants, makeGrants);
}
