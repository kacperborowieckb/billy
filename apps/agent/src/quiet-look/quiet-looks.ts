import { and, eq, gte, isNull, sql } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { quietLooks, quietLookSubjects } from "./quiet-look-schema.ts";
import type { QuietLookResult } from "./quiet-look-values.ts";

export interface LookSubject {
  readonly subject: string;
  readonly state: string;
}

export interface SeenSubject extends LookSubject {
  readonly seenAt: string;
}

const makeQuietLooks = Effect.gen(function* makeQuietLooksEffect() {
  const { database } = yield* AgentStorage;

  const byEvent = (eventId: string) =>
    database
      .select()
      .from(quietLooks)
      .where(eq(quietLooks.eventId, eventId))
      .pipe(Effect.map(([row]) => Option.fromUndefinedOr(row)));

  const countSince = (since: DateTime.Utc) =>
    database
      .select({ count: sql<number>`count(*)` })
      .from(quietLooks)
      .where(gte(quietLooks.startedAt, DateTime.formatIso(since)))
      .pipe(Effect.map(([row]) => row?.count ?? 0));

  const startedJobSince = (since: DateTime.Utc) =>
    database
      .select({ eventId: quietLooks.eventId })
      .from(quietLooks)
      .where(
        and(
          eq(quietLooks.result, "job_started"),
          gte(quietLooks.startedAt, DateTime.formatIso(since))
        )
      )
      .limit(1)
      .pipe(Effect.map((rows) => rows.length > 0));

  const start = Effect.fnUntraced(function* start(eventId: string) {
    yield* database
      .insert(quietLooks)
      .values({
        eventId,
        startedAt: DateTime.formatIso(yield* DateTime.now),
        result: null,
      })
      .onConflictDoNothing();
  });

  const finish = (eventId: string, result: QuietLookResult) =>
    database
      .update(quietLooks)
      .set({ result })
      .where(and(eq(quietLooks.eventId, eventId), isNull(quietLooks.result)))
      .pipe(Effect.asVoid);

  const seen = database
    .select()
    .from(quietLookSubjects)
    .pipe(
      Effect.map(
        (rows): ReadonlyMap<string, SeenSubject> =>
          new Map(rows.map((row) => [row.subject, row]))
      )
    );

  const markSeen = Effect.fnUntraced(function* markSeen(
    subjects: readonly LookSubject[]
  ) {
    const seenAt = DateTime.formatIso(yield* DateTime.now);
    for (const { subject, state } of subjects) {
      yield* database
        .insert(quietLookSubjects)
        .values({ subject, state, seenAt })
        .onConflictDoUpdate({
          target: quietLookSubjects.subject,
          set: { state, seenAt },
        });
    }
  });

  return {
    byEvent,
    countSince,
    startedJobSince,
    start,
    finish,
    seen,
    markSeen,
  };
});

export class QuietLooks extends Context.Service<
  QuietLooks,
  Effect.Success<typeof makeQuietLooks>
>()("QuietLooks") {
  static readonly layer = Layer.effect(QuietLooks, makeQuietLooks);
}
