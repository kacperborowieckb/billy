import { and, eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import type { TrustLevel } from "../notes/note.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { decodeDoneValues, encodeDoneValues } from "./routine-manifest.ts";
import { checkInAnswers, trackerEntries } from "./routine-schema.ts";
import type { StoredRoutine } from "./routines.ts";

type Database = AgentStorage["Service"]["database"];

export interface CheckInAnswerRequest {
  readonly routineId: string;
  readonly routineVersion: number;
  readonly period: string;
  readonly done: boolean;
  readonly trustLevel: TrustLevel;
  readonly sourceEventId: string;
}

export type CheckInAnswer =
  | { readonly _tag: "RoutineGone" }
  | { readonly _tag: "StaleVersion"; readonly currentVersion: number }
  | {
      readonly _tag: "Answered";
      readonly written: boolean;
      readonly routine: StoredRoutine;
    };

type RoutineById = (
  routineId: string
) => Effect.Effect<Option.Option<StoredRoutine>, unknown>;

export const makeCheckInAnswers = (database: Database, byId: RoutineById) => {
  const writeAnswer = Effect.fnUntraced(function* writeAnswer(
    request: CheckInAnswerRequest,
    routine: StoredRoutine
  ) {
    const [tracker] = routine.trackers;
    if (tracker === undefined) {
      return yield* Effect.die("A Routine has no Tracker");
    }
    const entryId = crypto.randomUUID();
    const now = DateTime.formatIso(yield* DateTime.now);
    const answered = yield* database
      .insert(checkInAnswers)
      .values({
        routineId: request.routineId,
        routineVersion: request.routineVersion,
        period: request.period,
        entryId,
        sourceEventId: request.sourceEventId,
        answeredAt: now,
      })
      .onConflictDoNothing()
      .returning({ entryId: checkInAnswers.entryId });
    if (answered.length === 0) {
      return false;
    }
    yield* database.insert(trackerEntries).values({
      entryId,
      routineId: request.routineId,
      trackerId: tracker.trackerId,
      trackerVersion: tracker.version,
      period: request.period,
      values: encodeDoneValues({ done: request.done }),
      origin: "check_in",
      recordState: request.trustLevel === "owner" ? "confirmed" : "draft",
      trustLevel: request.trustLevel,
      sourceEventId: request.sourceEventId,
      createdAt: now,
    });
    return true;
  });

  const answerOnce = Effect.fnUntraced(function* answerOnce(
    request: CheckInAnswerRequest
  ) {
    const routine = yield* byId(request.routineId);
    if (Option.isNone(routine)) {
      return { _tag: "RoutineGone" } satisfies CheckInAnswer;
    }
    if (routine.value.version !== request.routineVersion) {
      return {
        _tag: "StaleVersion",
        currentVersion: routine.value.version,
      } satisfies CheckInAnswer;
    }
    return {
      _tag: "Answered",
      written: yield* writeAnswer(request, routine.value),
      routine: routine.value,
    } satisfies CheckInAnswer;
  });

  const answerCheckIn = (request: CheckInAnswerRequest) =>
    database.transaction(() => answerOnce(request));

  const isAnswered = Effect.fnUntraced(function* isAnswered(
    routineId: string,
    routineVersion: number,
    period: string
  ) {
    const [row] = yield* database
      .select({ entryId: checkInAnswers.entryId })
      .from(checkInAnswers)
      .where(
        and(
          eq(checkInAnswers.routineId, routineId),
          eq(checkInAnswers.routineVersion, routineVersion),
          eq(checkInAnswers.period, period)
        )
      );
    return row !== undefined;
  });

  const answeredEntry = Effect.fnUntraced(function* answeredEntry(
    routineId: string,
    period: string
  ) {
    const [row] = yield* database
      .select({
        entryId: trackerEntries.entryId,
        values: trackerEntries.values,
      })
      .from(checkInAnswers)
      .innerJoin(
        trackerEntries,
        eq(trackerEntries.entryId, checkInAnswers.entryId)
      )
      .where(
        and(
          eq(checkInAnswers.routineId, routineId),
          eq(checkInAnswers.period, period)
        )
      );
    return row === undefined
      ? Option.none<{ readonly done: boolean; readonly entryId: string }>()
      : decodeDoneValues(row.values).pipe(
          Option.map(({ done }) => ({ done, entryId: row.entryId }))
        );
  });

  return { answerCheckIn, isAnswered, answeredEntry };
};
