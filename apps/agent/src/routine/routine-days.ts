import { and, asc, eq, gte, lte } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { nextOccurrence } from "../time/next-occurrence.ts";
import { isDueOn } from "./check-in-rhythm.ts";
import { decodeDoneValues, decodeManifest } from "./routine-manifest.ts";
import type { RoutineManifest } from "./routine-manifest.ts";
import { addDays, localPeriodOf, periodsFrom } from "./routine-period.ts";
import { routineVersions, trackerEntries } from "./routine-schema.ts";
import { isPausedOn } from "./routine-state.ts";
import type { StoredRoutine } from "./routines.ts";

type Database = AgentStorage["Service"]["database"];

type RoutineById = (
  routineId: string
) => Effect.Effect<Option.Option<StoredRoutine>, unknown>;

export const dayStates = ["done", "skipped", "missing", "paused"] as const;

export type DayStateName = (typeof dayStates)[number];

export interface DayState {
  readonly period: string;
  readonly state: DayStateName;
}

export interface DayRange {
  readonly routineId: string;
  readonly from: string;
  readonly to: string;
  readonly today: string;
  readonly timeZone: DateTime.TimeZone;
}

interface EffectiveVersion {
  readonly fromPeriod: string;
  readonly manifest: RoutineManifest;
}

export const missesBeforeLookBackDays = 60;

const firstCheckInPeriodOf = (
  setUpAt: DateTime.Utc,
  { checkIn }: RoutineManifest,
  timeZone: DateTime.TimeZone
) =>
  localPeriodOf(
    nextOccurrence({ _tag: "Daily", time: checkIn.time }, setUpAt, timeZone),
    timeZone
  );

const fromPeriodOf = (
  {
    version,
    createdAt,
  }: { readonly version: number; readonly createdAt: string },
  manifest: RoutineManifest,
  timeZone: DateTime.TimeZone
) => {
  const at = DateTime.makeUnsafe(createdAt);
  return version === 1
    ? firstCheckInPeriodOf(at, manifest, timeZone)
    : localPeriodOf(at, timeZone);
};

export const startingOnFirstCheckIn = (
  versions: readonly EffectiveVersion[]
): readonly EffectiveVersion[] => {
  const [first] = versions;
  return first === undefined
    ? versions
    : versions.map((version) =>
        version.fromPeriod < first.fromPeriod
          ? { ...version, fromPeriod: first.fromPeriod }
          : version
      );
};

const effectiveOn = (
  versions: readonly EffectiveVersion[],
  period: string
): EffectiveVersion | undefined =>
  versions.findLast(({ fromPeriod }) => fromPeriod <= period);

const answerOf = (done: readonly boolean[]): DayStateName | undefined => {
  if (done.length === 0) {
    return undefined;
  }
  return done.includes(true) ? "done" : "skipped";
};

export interface DayFacts {
  readonly period: string;
  readonly version: EffectiveVersion | undefined;
  readonly done: readonly boolean[];
  readonly today: string;
}

export const dayStateOf = ({
  period,
  version,
  done,
  today,
}: DayFacts): DayStateName | undefined => {
  const answer = answerOf(done);
  if (answer !== undefined) {
    return answer;
  }
  if (version === undefined) {
    return undefined;
  }
  if (isPausedOn(version.manifest.stateOn, period)) {
    return "paused";
  }
  return period < today && isDueOn(version.manifest.checkIn.rhythm, period)
    ? "missing"
    : undefined;
};

export const consecutiveMisses = (days: readonly DayState[]) => {
  const before = days.toReversed();
  const end = before.findIndex(({ state }) => state !== "missing");
  return end === -1 ? before.length : end;
};

export const makeRoutineDays = (database: Database, byId: RoutineById) => {
  const versionsOf = Effect.fnUntraced(function* versionsOf(
    routine: StoredRoutine,
    timeZone: DateTime.TimeZone
  ) {
    const rows = yield* database
      .select({
        version: routineVersions.version,
        manifest: routineVersions.manifest,
        createdAt: routineVersions.createdAt,
      })
      .from(routineVersions)
      .where(eq(routineVersions.routineId, routine.routineId))
      .orderBy(asc(routineVersions.version));
    const versions = rows.map((row): EffectiveVersion => {
      const decoded = decodeManifest(row.manifest);
      return {
        fromPeriod: fromPeriodOf(row, decoded, timeZone),
        manifest:
          row.version === routine.version
            ? { ...decoded, stateOn: routine }
            : decoded,
      };
    });
    return startingOnFirstCheckIn(versions);
  });

  const answersOf = Effect.fnUntraced(function* answersOf({
    routineId,
    from,
    to,
  }: DayRange) {
    const rows = yield* database
      .select({ period: trackerEntries.period, values: trackerEntries.values })
      .from(trackerEntries)
      .where(
        and(
          eq(trackerEntries.routineId, routineId),
          eq(trackerEntries.recordState, "confirmed"),
          gte(trackerEntries.period, from),
          lte(trackerEntries.period, to)
        )
      );
    const answers = new Map<string, boolean[]>();
    for (const { period, values } of rows) {
      const done = decodeDoneValues(values);
      if (Option.isSome(done)) {
        answers.set(period, [...(answers.get(period) ?? []), done.value.done]);
      }
    }
    return answers;
  });

  const dayStatesOf = Effect.fnUntraced(function* dayStatesOf(range: DayRange) {
    const routine = yield* byId(range.routineId);
    if (Option.isNone(routine)) {
      return Option.none<readonly DayState[]>();
    }
    const versions = yield* versionsOf(routine.value, range.timeZone);
    const answers = yield* answersOf(range);
    return Option.some(
      periodsFrom(range.from, range.to).flatMap((period): DayState[] => {
        const state = dayStateOf({
          period,
          version: effectiveOn(versions, period),
          done: answers.get(period) ?? [],
          today: range.today,
        });
        return state === undefined ? [] : [{ period, state }];
      })
    );
  });

  const missesBefore = Effect.fnUntraced(function* missesBefore(
    routineId: string,
    period: string,
    timeZone: DateTime.TimeZone
  ) {
    const days = yield* dayStatesOf({
      routineId,
      from: addDays(period, -missesBeforeLookBackDays),
      to: addDays(period, -1),
      today: period,
      timeZone,
    });
    return Option.match(days, {
      onNone: () => 0,
      onSome: consecutiveMisses,
    });
  });

  const isLoggedOn = Effect.fnUntraced(function* isLoggedOn(
    routineId: string,
    period: string
  ) {
    const [row] = yield* database
      .select({ entryId: trackerEntries.entryId })
      .from(trackerEntries)
      .where(
        and(
          eq(trackerEntries.routineId, routineId),
          eq(trackerEntries.recordState, "confirmed"),
          eq(trackerEntries.period, period)
        )
      )
      .limit(1);
    return row !== undefined;
  });

  return { dayStatesOf, missesBefore, isLoggedOn };
};
