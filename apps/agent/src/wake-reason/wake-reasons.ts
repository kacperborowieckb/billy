import { and, asc, desc, eq, gte, lt, ne } from "drizzle-orm";
import { Context, DateTime, Effect, Layer } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { wakeReasonRows } from "./wake-reason-schema.ts";
import { reasonAfterRun } from "./wake-reason-values.ts";
import type { WakeReason, WakeSubject } from "./wake-reason-values.ts";

export interface WakePeriod {
  readonly from: DateTime.Utc;
  readonly to: DateTime.Utc;
}

const isRowOf = (eventId: string, { kind, id }: WakeSubject) =>
  and(
    eq(wakeReasonRows.eventId, eventId),
    eq(wakeReasonRows.subjectKind, kind),
    eq(wakeReasonRows.subjectId, id)
  );

const makeWakeReasons = Effect.gen(function* makeWakeReasonsEffect() {
  const { database } = yield* AgentStorage;

  const insertOnce = Effect.fnUntraced(function* insertOnce(
    eventId: string,
    { kind, id }: WakeSubject,
    reason: WakeReason
  ) {
    yield* database
      .insert(wakeReasonRows)
      .values({
        eventId,
        subjectKind: kind,
        subjectId: id,
        reason,
        wokeAt: DateTime.formatIso(yield* DateTime.now),
      })
      .onConflictDoNothing();
  });

  const open = (eventId: string, subjects: readonly WakeSubject[]) =>
    Effect.forEach(
      subjects,
      (subject) => insertOnce(eventId, subject, "unfinished"),
      { discard: true }
    );

  const recordJobStart = Effect.fnUntraced(function* recordJobStart(
    eventId: string,
    subject: WakeSubject,
    reason: WakeReason
  ) {
    yield* insertOnce(eventId, subject, reason);
    yield* database
      .update(wakeReasonRows)
      .set({ reason })
      .where(
        and(isRowOf(eventId, subject), ne(wakeReasonRows.reason, "job_started"))
      );
  });

  const endOne = Effect.fnUntraced(function* endOne(
    eventId: string,
    subject: WakeSubject,
    ending: WakeReason
  ) {
    yield* insertOnce(eventId, subject, ending);
    const [row] = yield* database
      .select({ reason: wakeReasonRows.reason })
      .from(wakeReasonRows)
      .where(isRowOf(eventId, subject));
    yield* database
      .update(wakeReasonRows)
      .set({ reason: reasonAfterRun(row?.reason ?? ending, ending) })
      .where(isRowOf(eventId, subject));
  });

  const end = (
    eventId: string,
    subjects: readonly WakeSubject[],
    ending: WakeReason
  ) =>
    Effect.forEach(subjects, (subject) => endOne(eventId, subject, ending), {
      discard: true,
    });

  const endUnfinished = (eventId: string, ending: WakeReason) =>
    database
      .update(wakeReasonRows)
      .set({ reason: ending })
      .where(
        and(
          eq(wakeReasonRows.eventId, eventId),
          eq(wakeReasonRows.reason, "unfinished")
        )
      )
      .pipe(Effect.asVoid);

  const inPeriod = ({ from, to }: WakePeriod) =>
    database
      .select()
      .from(wakeReasonRows)
      .where(
        and(
          gte(wakeReasonRows.wokeAt, DateTime.formatIso(from)),
          lt(wakeReasonRows.wokeAt, DateTime.formatIso(to))
        )
      )
      .orderBy(
        asc(wakeReasonRows.wokeAt),
        asc(wakeReasonRows.eventId),
        asc(wakeReasonRows.subjectId)
      );

  const newestOf = ({ kind, id }: WakeSubject, limit: number) =>
    database
      .select({
        reason: wakeReasonRows.reason,
        wokeAt: wakeReasonRows.wokeAt,
      })
      .from(wakeReasonRows)
      .where(
        and(
          eq(wakeReasonRows.subjectKind, kind),
          eq(wakeReasonRows.subjectId, id)
        )
      )
      .orderBy(desc(wakeReasonRows.wokeAt))
      .limit(limit);

  return {
    open,
    recordJobStart,
    end,
    endUnfinished,
    inPeriod,
    newestOf,
  };
});

export class WakeReasons extends Context.Service<
  WakeReasons,
  Effect.Success<typeof makeWakeReasons>
>()("WakeReasons") {
  static readonly layer = Layer.effect(WakeReasons, makeWakeReasons);
}
