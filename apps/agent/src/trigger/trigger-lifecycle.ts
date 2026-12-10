import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import { leastTrusted } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { insertFireKeys } from "./trigger-drafts.ts";
import { decodeMatches } from "./trigger-matches.ts";
import {
  decodeTriggerRead,
  encodeTriggerRead,
  isPageWatchRead,
  serviceReadOf,
} from "./trigger-read.ts";
import type { TriggerRead } from "./trigger-read.ts";
import { triggerNotices, triggers, triggerVersions } from "./trigger-schema.ts";
import { decodeTriggerSources, watchedColumnsOf } from "./trigger-sources.ts";
import {
  pageWatchPauseAfterHours,
  recordRetrySeconds,
  triggerDays,
  uncheckedNoticeAfterHours,
} from "./trigger-values.ts";
import type {
  TriggerNoticeKind,
  TriggerPauseReason,
  TriggerState,
} from "./trigger-values.ts";

type Database = AgentStorage["Service"]["database"];

export interface CheckedVersion {
  readonly triggerId: string;
  readonly version: number;
  readonly read?: TriggerRead | undefined;
}

const checkSoon = sql`${triggers.checkedSequence} + 1`;

const instantNow = DateTime.now.pipe(
  Effect.map((now) => ({
    now: DateTime.formatIso(now),
    nextEnd: DateTime.formatIso(DateTime.add(now, { days: triggerDays })),
  }))
);

const noFailure = {
  pausedFor: null,
  failingSince: null,
  toldUnchecked: false,
} as const;

const gaveUpOnPage = (
  read: TriggerRead | undefined,
  failingSince: string,
  now: DateTime.Utc
) =>
  read !== undefined &&
  isPageWatchRead(read) &&
  failingSince <=
    DateTime.formatIso(
      DateTime.subtract(now, { hours: pageWatchPauseAfterHours })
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

  const pause = (triggerId: string) =>
    database
      .update(triggers)
      .set({ ...noFailure, state: "paused" })
      .where(inStates(triggerId, ["active"]))
      .returning({ triggerId: triggers.triggerId })
      .pipe(Effect.map((rows) => rows.length > 0));

  const addNotice = (
    noticeId: string,
    triggerId: string,
    kind: TriggerNoticeKind
  ) =>
    instantNow.pipe(
      Effect.flatMap(({ now }) =>
        database
          .insert(triggerNotices)
          .values({
            noticeId,
            triggerId,
            kind,
            state: "waiting",
            sendAt: now,
          })
          .onConflictDoNothing()
      )
    );

  const pauseForFailure = Effect.fnUntraced(function* pauseForFailure(
    triggerId: string,
    reason: TriggerPauseReason,
    checkCount: number
  ) {
    yield* database
      .update(triggers)
      .set({ ...noFailure, state: "paused", pausedFor: reason })
      .where(eq(triggers.triggerId, triggerId));
    yield* dropNotices(triggerId);
    yield* addNotice(
      `trigger-failed:${triggerId}:${checkCount}`,
      triggerId,
      reason
    );
  });

  const settlePermanentFailure = (
    { triggerId, version }: CheckedVersion,
    reason: TriggerPauseReason,
    checkCount: number
  ) =>
    database.transaction(() =>
      Effect.gen(function* settlePermanentFailureEffect() {
        const current = yield* currentOf(triggerId);
        if (current?.state !== "active" || current.version !== version) {
          return;
        }
        yield* pauseForFailure(triggerId, reason, checkCount);
      })
    );

  const settleTemporaryFailure = (
    { triggerId, version, read }: CheckedVersion,
    checkCount: number
  ) =>
    database.transaction(() =>
      Effect.gen(function* settleTemporaryFailureEffect() {
        const current = yield* currentOf(triggerId);
        if (current?.state !== "active" || current.version !== version) {
          return;
        }
        const now = yield* DateTime.now;
        const failingSince = current.failingSince ?? DateTime.formatIso(now);
        if (gaveUpOnPage(read, failingSince, now)) {
          yield* pauseForFailure(triggerId, "broken_check", checkCount);
          return;
        }
        const dayAgo = DateTime.formatIso(
          DateTime.subtract(now, { hours: uncheckedNoticeAfterHours })
        );
        const tellsNow = !current.toldUnchecked && failingSince <= dayAgo;
        yield* database
          .update(triggers)
          .set({
            failingSince,
            toldUnchecked: current.toldUnchecked || tellsNow,
            ...(read === undefined
              ? {
                  nextPollAt: DateTime.formatIso(
                    DateTime.add(now, { seconds: recordRetrySeconds })
                  ),
                }
              : {}),
          })
          .where(eq(triggers.triggerId, triggerId));
        if (tellsNow) {
          yield* addNotice(
            `trigger-unchecked:${triggerId}:${checkCount}`,
            triggerId,
            "unchecked"
          );
        }
      })
    );

  const acknowledgePause = (triggerId: string) =>
    database
      .update(triggers)
      .set({ pausedFor: null })
      .where(inStates(triggerId, ["paused"]))
      .pipe(Effect.asVoid);

  const stop = (triggerId: string) =>
    database.transaction(() =>
      move(triggerId, ["active", "paused", "ended"], "stopped").pipe(
        Effect.tap(() => dropNotices(triggerId))
      )
    );

  const approveSignIn = Effect.fnUntraced(function* approveSignIn(
    triggerId: string,
    version: number,
    signInId: string | undefined
  ) {
    const [stored] = yield* database
      .select({ read: triggerVersions.read })
      .from(triggerVersions)
      .where(versionOf(triggerId, version));
    if (stored === undefined || stored.read === null) {
      return;
    }
    const read = serviceReadOf(decodeTriggerRead(stored.read));
    if (read === undefined) {
      return;
    }
    const { signInId: _, ...approved } = read;
    yield* database
      .update(triggerVersions)
      .set({
        read: encodeTriggerRead(
          signInId === undefined ? approved : { ...approved, signInId }
        ),
      })
      .where(versionOf(triggerId, version));
  });

  const watchAgain = (
    triggerId: string,
    from: readonly TriggerState[],
    approved?: { readonly signInId: string | undefined }
  ) =>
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
        if (approved !== undefined) {
          yield* approveSignIn(triggerId, current.version, approved.signInId);
        }
        yield* database
          .update(triggers)
          .set({
            ...noFailure,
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
          next.awaitsLook ||
          next.endsAt <= now
        ) {
          return false;
        }
        yield* database
          .update(triggers)
          .set({
            ...noFailure,
            state: "active",
            version,
            trustLevel: leastTrusted([current.trustLevel, trustLevel]),
            wakeSequence: checkSoon,
            nextPollAt: next.read === null ? null : now,
            ...watchedColumnsOf(decodeTriggerSources(next.sources)),
            ...(current.state === "ended" ? { watchedSince: now } : {}),
          })
          .where(eq(triggers.triggerId, triggerId));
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
        yield* dropNotices(triggerId);
        yield* addNotice(
          `trigger-ended:${triggerId}:${endsAt}`,
          triggerId,
          "ended"
        );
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
    resume: (triggerId: string, signInId: string | undefined) =>
      watchAgain(triggerId, ["paused", "ended"], { signInId }),
    settlePermanentFailure,
    settleTemporaryFailure,
    acknowledgePause,
    keepWatching: (triggerId: string) => watchAgain(triggerId, ["ended"]),
    applyVersion,
    endDue,
    dueNotices,
    claimNotice,
    sendNoticeAt,
    dropNotice,
  };
};
