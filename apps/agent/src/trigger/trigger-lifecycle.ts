import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import { leastTrusted } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { insertFireKeys } from "./trigger-drafts.ts";
import { decodeMatches } from "./trigger-matches.ts";
import {
  triggerFireKeys,
  triggerNotices,
  triggers,
  triggerVersions,
} from "./trigger-schema.ts";
import { decodeTriggerSources, watchedColumnsOf } from "./trigger-sources.ts";
import { triggerDays } from "./trigger-values.ts";
import type { TriggerState } from "./trigger-values.ts";

type Database = AgentStorage["Service"]["database"];

const checkSoon = sql`${triggers.checkedSequence} + 1`;

const instantNow = DateTime.now.pipe(
  Effect.map((now) => ({
    now: DateTime.formatIso(now),
    nextEnd: DateTime.formatIso(DateTime.add(now, { days: triggerDays })),
  }))
);

const inStates = (triggerId: string, states: readonly TriggerState[]) =>
  and(eq(triggers.triggerId, triggerId), inArray(triggers.state, [...states]));

const versionOf = (triggerId: string, version: number) =>
  and(
    eq(triggerVersions.triggerId, triggerId),
    eq(triggerVersions.version, version)
  );

export const makeTriggerLifecycle = (database: Database) => {
  const move = (
    triggerId: string,
    from: readonly TriggerState[],
    to: TriggerState
  ) =>
    database
      .update(triggers)
      .set({ state: to })
      .where(inStates(triggerId, from))
      .returning({ triggerId: triggers.triggerId })
      .pipe(Effect.map((rows) => rows.length > 0));

  const dropNotices = (triggerId: string) =>
    database
      .delete(triggerNotices)
      .where(eq(triggerNotices.triggerId, triggerId));

  const currentOf = (triggerId: string) =>
    database
      .select()
      .from(triggers)
      .where(eq(triggers.triggerId, triggerId))
      .pipe(Effect.map((rows) => rows[0]));

  const pause = (triggerId: string) => move(triggerId, ["active"], "paused");

  const stop = (triggerId: string) =>
    database.transaction(() =>
      move(triggerId, ["active", "paused", "ended"], "stopped").pipe(
        Effect.tap(() => dropNotices(triggerId))
      )
    );

  const watchAgain = (triggerId: string, from: readonly TriggerState[]) =>
    database.transaction(() =>
      Effect.gen(function* watchAgainEffect() {
        const current = yield* currentOf(triggerId);
        if (current === undefined || !from.includes(current.state)) {
          return false;
        }
        const { now, nextEnd } = yield* instantNow;
        const [version] = yield* database
          .select({ endsAt: triggerVersions.endsAt })
          .from(triggerVersions)
          .where(versionOf(triggerId, current.version));
        const hasEnded =
          current.state === "ended" || (version?.endsAt ?? now) <= now;
        if (hasEnded) {
          yield* database
            .update(triggerVersions)
            .set({ endsAt: nextEnd })
            .where(versionOf(triggerId, current.version));
        }
        yield* database
          .update(triggers)
          .set({
            state: "active",
            wakeSequence: checkSoon,
            ...(hasEnded ? { watchedSince: now } : {}),
          })
          .where(eq(triggers.triggerId, triggerId));
        yield* dropNotices(triggerId);
        return true;
      })
    );

  const applyVersion = (
    triggerId: string,
    version: number,
    trustLevel: TrustLevel
  ) =>
    database.transaction(() =>
      Effect.gen(function* applyVersionEffect() {
        const current = yield* currentOf(triggerId);
        const [next] = yield* database
          .select()
          .from(triggerVersions)
          .where(versionOf(triggerId, version));
        const { now } = yield* instantNow;
        if (
          current === undefined ||
          next === undefined ||
          current.state === "proposed" ||
          current.state === "stopped" ||
          next.version <= current.version ||
          next.endsAt <= now
        ) {
          return false;
        }
        yield* database
          .update(triggers)
          .set({
            state: "active",
            version,
            trustLevel: leastTrusted([current.trustLevel, trustLevel]),
            wakeSequence: checkSoon,
            ...watchedColumnsOf(decodeTriggerSources(next.sources)),
            ...(current.state === "ended" ? { watchedSince: now } : {}),
          })
          .where(eq(triggers.triggerId, triggerId));
        yield* database
          .delete(triggerFireKeys)
          .where(eq(triggerFireKeys.triggerId, triggerId));
        yield* insertFireKeys(
          database,
          triggerId,
          decodeMatches(next.dryRunMatches).map(({ key }) => key)
        );
        yield* dropNotices(triggerId);
        return true;
      })
    );

  const endDue = database.transaction(() =>
    Effect.gen(function* endDueEffect() {
      const { now } = yield* instantNow;
      const due = yield* database
        .select({
          triggerId: triggers.triggerId,
          endsAt: triggerVersions.endsAt,
        })
        .from(triggers)
        .innerJoin(
          triggerVersions,
          and(
            eq(triggerVersions.triggerId, triggers.triggerId),
            eq(triggerVersions.version, triggers.version)
          )
        )
        .where(
          and(
            inArray(triggers.state, ["active", "paused"]),
            lte(triggerVersions.endsAt, now)
          )
        );
      for (const { triggerId, endsAt } of due) {
        yield* move(triggerId, ["active", "paused"], "ended");
        yield* database
          .insert(triggerNotices)
          .values({
            noticeId: `trigger-ended:${triggerId}:${endsAt}`,
            triggerId,
            kind: "ended",
            state: "waiting",
            sendAt: now,
          })
          .onConflictDoNothing();
      }
    })
  );

  const dueNotices = Effect.gen(function* dueNoticesEffect() {
    const { now } = yield* instantNow;
    return yield* database
      .select()
      .from(triggerNotices)
      .where(
        and(
          eq(triggerNotices.state, "waiting"),
          lte(triggerNotices.sendAt, now)
        )
      )
      .orderBy(asc(triggerNotices.sendAt), asc(triggerNotices.noticeId));
  });

  const claimNotice = (noticeId: string) =>
    database
      .update(triggerNotices)
      .set({ state: "sending" })
      .where(
        and(
          eq(triggerNotices.noticeId, noticeId),
          eq(triggerNotices.state, "waiting")
        )
      )
      .returning({ noticeId: triggerNotices.noticeId })
      .pipe(Effect.map((rows) => rows.length > 0));

  const sendNoticeAt = (noticeId: string, sendAt: DateTime.Utc) =>
    database
      .update(triggerNotices)
      .set({ state: "waiting", sendAt: DateTime.formatIso(sendAt) })
      .where(eq(triggerNotices.noticeId, noticeId))
      .pipe(Effect.asVoid);

  const dropNotice = (noticeId: string) =>
    database
      .delete(triggerNotices)
      .where(eq(triggerNotices.noticeId, noticeId))
      .pipe(Effect.asVoid);

  return {
    pause,
    stop,
    resume: (triggerId: string) => watchAgain(triggerId, ["paused", "ended"]),
    keepWatching: (triggerId: string) => watchAgain(triggerId, ["ended"]),
    applyVersion,
    endDue,
    dueNotices,
    claimNotice,
    sendNoticeAt,
    dropNotice,
  };
};
