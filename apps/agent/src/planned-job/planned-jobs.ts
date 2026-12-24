import { and, desc, eq, inArray, or } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { Schedules } from "../schedule/schedules.ts";
import { trustColumnsOf } from "../work-log/work-log-entries.ts";
import { plannedJobs } from "./planned-job-schema.ts";
import type { PlannedJobEnd, PlannedJobState } from "./planned-job-values.ts";
import { plannedJobOf } from "./planned-job.ts";
import type { PlannedJob, PlannedWork } from "./planned-job.ts";

export interface NewPlannedJob extends PlannedWork {
  readonly goalPlanId: string;
  readonly eventId: string;
}

export interface PlannedJobChange {
  readonly goalPlanId: string;
  readonly openedId?: string;
  readonly closedId?: string;
}

const nowIso = DateTime.now.pipe(Effect.map(DateTime.formatIso));

const makePlannedJobs = Effect.gen(function* makePlannedJobsEffect() {
  const { database } = yield* AgentStorage;
  const schedules = yield* Schedules;

  const byId = (plannedJobId: string) =>
    database
      .select()
      .from(plannedJobs)
      .where(eq(plannedJobs.plannedJobId, plannedJobId))
      .pipe(
        Effect.map(([row]) =>
          Option.map(Option.fromUndefinedOr(row), plannedJobOf)
        )
      );

  const newestOf = (
    goalPlanId: string,
    states: readonly PlannedJobState[],
    limit: number
  ) =>
    database
      .select()
      .from(plannedJobs)
      .where(
        and(
          eq(plannedJobs.goalPlanId, goalPlanId),
          inArray(plannedJobs.state, [...states])
        )
      )
      .orderBy(desc(plannedJobs.changedAt), desc(plannedJobs.plannedAt))
      .limit(limit)
      .pipe(Effect.map((rows) => rows.map(plannedJobOf)));

  const openOf = (goalPlanId: string) =>
    newestOf(goalPlanId, ["open"], 1).pipe(
      Effect.map(([open]) => Option.fromUndefinedOr(open))
    );

  const openOrWithTask = (goalPlanId: string, task: string) =>
    database
      .select()
      .from(plannedJobs)
      .where(
        and(
          eq(plannedJobs.goalPlanId, goalPlanId),
          or(eq(plannedJobs.state, "open"), eq(plannedJobs.task, task))
        )
      )
      .pipe(Effect.map((rows) => rows.map(plannedJobOf)));

  const setSchedule = (plannedJobId: string, dueAt: string, eventId: string) =>
    schedules
      .set({
        action: { _tag: "PlannedJob", plannedJobId },
        dueAt: DateTime.makeUnsafe(dueAt),
        setBy: "owner",
        sourceEventId: eventId,
      })
      .pipe(Effect.map(({ schedule }) => schedule.scheduleId));

  const end = Effect.fnUntraced(function* end(
    { plannedJobId, scheduleId }: PlannedJob,
    state: PlannedJobEnd,
    eventId: string
  ) {
    yield* database
      .update(plannedJobs)
      .set({ state, changedAt: yield* nowIso })
      .where(eq(plannedJobs.plannedJobId, plannedJobId));
    yield* schedules.cancel({ scheduleId, eventId });
  });

  const markStarted = (plannedJobId: string, startEventId: string) =>
    nowIso.pipe(
      Effect.flatMap((changedAt) =>
        database
          .update(plannedJobs)
          .set({ state: "started", startEventId, changedAt })
          .where(eq(plannedJobs.plannedJobId, plannedJobId))
      ),
      Effect.asVoid
    );

  const markMissed = (plannedJobId: string) =>
    nowIso.pipe(
      Effect.flatMap((changedAt) =>
        database
          .update(plannedJobs)
          .set({ state: "missed", changedAt })
          .where(
            and(
              eq(plannedJobs.plannedJobId, plannedJobId),
              eq(plannedJobs.state, "open")
            )
          )
      ),
      Effect.asVoid
    );

  const plan = ({ eventId, goalPlanId, trust, ...work }: NewPlannedJob) =>
    database.transaction(() =>
      Effect.gen(function* planEffect() {
        const earlier = yield* openOf(goalPlanId);
        if (Option.isSome(earlier)) {
          yield* end(earlier.value, "replaced", eventId);
        }
        const plannedJobId = crypto.randomUUID();
        const now = yield* nowIso;
        const row = {
          ...work,
          ...trustColumnsOf(trust),
          plannedJobId,
          goalPlanId,
          scheduleId: yield* setSchedule(plannedJobId, work.dueAt, eventId),
          state: "open" as const,
          plannedInEventId: eventId,
          startEventId: null,
          watchSuggestedAt: null,
          plannedAt: now,
          changedAt: now,
        };
        yield* database.insert(plannedJobs).values(row);
        return {
          planned: plannedJobOf(row),
          change: {
            goalPlanId,
            openedId: plannedJobId,
            ...Option.match(earlier, {
              onNone: () => ({}),
              onSome: ({ plannedJobId: closedId }) => ({ closedId }),
            }),
          } satisfies PlannedJobChange,
        };
      })
    );

  const stop = (open: PlannedJob, eventId: string) =>
    database
      .transaction(() => end(open, "stopped", eventId))
      .pipe(
        Effect.as<PlannedJobChange>({
          goalPlanId: open.goalPlanId,
          closedId: open.plannedJobId,
        })
      );

  const move = (
    { plannedJobId, scheduleId }: PlannedJob,
    dueAt: DateTime.Utc,
    eventId: string
  ) =>
    database.transaction(() =>
      Effect.gen(function* moveEffect() {
        yield* database
          .update(plannedJobs)
          .set({ dueAt: DateTime.formatIso(dueAt), changedAt: yield* nowIso })
          .where(eq(plannedJobs.plannedJobId, plannedJobId));
        yield* schedules.change({ scheduleId, dueAt, eventId });
      })
    );

  const reopen = Effect.fnUntraced(function* reopen(
    { plannedJobId, dueAt }: PlannedJob,
    eventId: string
  ) {
    yield* database
      .update(plannedJobs)
      .set({
        state: "open",
        scheduleId: yield* setSchedule(plannedJobId, dueAt, eventId),
        changedAt: yield* nowIso,
      })
      .where(eq(plannedJobs.plannedJobId, plannedJobId));
  });

  const rowsToPutBack = Effect.fnUntraced(function* rowsToPutBack({
    goalPlanId,
    openedId,
    closedId,
  }: PlannedJobChange) {
    const open = Option.getOrUndefined(yield* openOf(goalPlanId));
    if (open?.plannedJobId !== openedId) {
      return Option.none<{
        readonly opened: PlannedJob | undefined;
        readonly closed: PlannedJob | undefined;
      }>();
    }
    if (closedId === undefined) {
      return Option.some({ opened: open, closed: undefined });
    }
    const closed = Option.getOrUndefined(yield* byId(closedId));
    const canOpenAgain =
      closed?.state === (openedId === undefined ? "stopped" : "replaced") &&
      DateTime.isGreaterThan(
        DateTime.makeUnsafe(closed.dueAt),
        yield* DateTime.now
      );
    return canOpenAgain ? Option.some({ opened: open, closed }) : Option.none();
  });

  const isUnchangedSince = (change: PlannedJobChange) =>
    rowsToPutBack(change).pipe(Effect.map(Option.isSome));

  const putBackIfUnchanged = (change: PlannedJobChange, eventId: string) =>
    database.transaction(() =>
      Effect.gen(function* putBackIfUnchangedEffect() {
        const rows = yield* rowsToPutBack(change);
        if (Option.isNone(rows)) {
          return false;
        }
        const { opened, closed } = rows.value;
        if (opened !== undefined) {
          yield* end(opened, "closed", eventId);
        }
        if (closed !== undefined) {
          yield* reopen(closed, eventId);
        }
        return true;
      })
    );

  return {
    byId,
    openOf,
    newestOf,
    openOrWithTask,
    plan,
    stop,
    move,
    end,
    markStarted,
    markMissed,
    isUnchangedSince,
    putBackIfUnchanged,
  };
});

export class PlannedJobs extends Context.Service<
  PlannedJobs,
  Effect.Success<typeof makePlannedJobs>
>()("PlannedJobs") {
  static readonly layer = Layer.effect(PlannedJobs, makePlannedJobs);
}
