import { DateTime, Effect, Layer, Option, Context } from "effect";

import { outboxAlarmAt } from "../approval/outbox-alarm.ts";
import { InstanceDeleteRetry } from "../background-job/instance-delete-retry.ts";
import { backgroundJobAlarmAt } from "../background-job/job-alarm.ts";
import { defaultBehaviorConfig } from "../behavior/behavior-config.ts";
import { forgetStepsAlarmAt } from "../forget/forget-steps.ts";
import { Journal } from "../journal/journal.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  burstWaitOf,
  makeBurstWaitQueries,
} from "../personal-agent/burst-wait.ts";
import type { BurstWait } from "../personal-agent/burst-wait.ts";
import { reminderCheckAlarmAt } from "../reminder-check/reminders-to-check.ts";
import { nextOccurrence } from "../time/next-occurrence.ts";
import { traceRetentionAlarmAt } from "../tracing/trace-retention.ts";
import type { TraceRetention } from "../tracing/trace-retention.ts";
import { triggerAlarmAt } from "../trigger/trigger-alarm.ts";
import { earliestOf } from "./outcome-alarm-queries.ts";
import { promptOriginOf } from "./prompt-origin.ts";
import { actionColumnOfTag, columnsOfAction } from "./schedule-action.ts";
import { makeScheduleEdits } from "./schedule-edits.ts";
import { makeScheduleMoves } from "./schedule-moves.ts";
import { makeScheduleQueries } from "./schedule-queries.ts";
import type { ScheduleRow } from "./schedule-queries.ts";
import { makeWriteSchedule } from "./schedule-writer.ts";
import { recurrenceValuesOf, requestKeyOf, toSchedule } from "./schedule.ts";
import type {
  Schedule,
  ScheduleCancelRequest,
  ScheduleChangeRequest,
  ScheduleStartAgainRequest,
  SetScheduleRequest,
} from "./schedule.ts";

export type {
  Schedule,
  ScheduleCancelRequest,
  ScheduleChangeRequest,
  ScheduleSet,
  SetScheduleRequest,
} from "./schedule.ts";

export interface ScheduleUndoRequest {
  readonly scheduleId: string;
  readonly changedAt: string;
  readonly eventId: string;
}

export interface ScheduleRestoreRequest {
  readonly scheduleId: string;
  readonly cancelledAt: string;
  readonly eventId: string;
  readonly activeScheduledTaskLimit?: number | undefined;
  readonly activeAgentScheduleLimit?: number | undefined;
}

export interface AlarmClock {
  readonly setAt: (dueAt: Option.Option<DateTime.Utc>) => Promise<void>;
}

export interface AlarmLimits {
  readonly burstWait: () => BurstWait;
  readonly traceRetention: () => TraceRetention;
  readonly endedJobDeleteDelayMillis: () => number;
  readonly reminderCheckLeadMillis: () => number;
}

const defaultAlarmLimits: AlarmLimits = {
  burstWait: () => burstWaitOf(defaultBehaviorConfig),
  traceRetention: () => ({
    days: defaultBehaviorConfig.traceRetentionDays,
    retryNotBefore: Option.none(),
  }),
  endedJobDeleteDelayMillis: () =>
    defaultBehaviorConfig.endedJobInstanceDeleteDelayMillis,
  reminderCheckLeadMillis: () => defaultBehaviorConfig.reminderCheckLeadMillis,
};

const makeSchedules = Effect.fnUntraced(function* makeSchedules(
  ownerId: OwnerId,
  clock: AlarmClock,
  {
    burstWait,
    traceRetention,
    endedJobDeleteDelayMillis,
    reminderCheckLeadMillis,
  }: AlarmLimits
) {
  const { database } = yield* AgentStorage;
  const journal = yield* Journal;
  const deleteRetry = yield* InstanceDeleteRetry;
  const queries = yield* makeScheduleQueries(ownerId);
  const { requireRoomForScheduledTask } = queries;
  const writeSchedule = yield* makeWriteSchedule(ownerId, queries);

  const { burstAlarmAt } = makeBurstWaitQueries(database);

  const rearm = Effect.all([
    queries.earliestAlarmAt,
    Effect.suspend(() => burstAlarmAt(burstWait())),
    Effect.suspend(() => traceRetentionAlarmAt(database, traceRetention())),
    Effect.suspend(() => forgetStepsAlarmAt(database)),
    Effect.suspend(() => outboxAlarmAt(database)),
    Effect.suspend(() => triggerAlarmAt(database)),
    Effect.suspend(() =>
      reminderCheckAlarmAt(database, reminderCheckLeadMillis())
    ),
    deleteRetry.retryNotBefore.pipe(
      Effect.flatMap((retryNotBefore) =>
        backgroundJobAlarmAt(
          database,
          endedJobDeleteDelayMillis(),
          retryNotBefore
        )
      )
    ),
  ]).pipe(
    Effect.map(earliestOf),
    Effect.flatMap((dueAt) => Effect.promise(() => clock.setAt(dueAt)))
  );

  const rearmWithoutFailing = rearm.pipe(
    Effect.catchCause((cause) =>
      Effect.logError("The alarm was not moved to the earliest Schedule", cause)
    )
  );

  const rearmedTransaction = <A, E, R>(work: Effect.Effect<A, E, R>) =>
    database.transaction(() =>
      work.pipe(Effect.tap(() => rearmWithoutFailing))
    );

  const set = (request: SetScheduleRequest) =>
    rearmedTransaction(writeSchedule(request));

  const withLinks = Effect.fnUntraced(function* withLinks(
    row: Option.Option<ScheduleRow>
  ) {
    if (Option.isNone(row)) {
      return Option.none<Schedule>();
    }
    const [schedule] = yield* queries.withOpenLoops([row.value]);
    return Option.fromNullishOr(schedule);
  });

  const actionValuesOf = Effect.fnUntraced(function* actionValuesOf({
    scheduleId,
    action,
    promptOrigin,
    activeScheduledTaskLimit,
  }: ScheduleChangeRequest) {
    if (action === undefined) {
      return {};
    }
    const current = yield* withLinks(yield* queries.activeRowById(scheduleId));
    if (Option.isNone(current)) {
      return {};
    }
    if (
      action._tag === "RunPrompt" &&
      current.value.action._tag !== "RunPrompt"
    ) {
      yield* requireRoomForScheduledTask(activeScheduledTaskLimit);
    }
    return {
      ...columnsOfAction(action),
      promptOrigin:
        promptOrigin ?? promptOriginOf({ ...current.value, action }),
    };
  });

  const changeActive = Effect.fnUntraced(function* changeActive(
    request: ScheduleChangeRequest
  ) {
    const changed = yield* queries.updateActive(request.scheduleId, {
      changedAt: DateTime.formatIso(yield* DateTime.now),
      ...(yield* actionValuesOf(request)),
      ...(request.dueAt === undefined
        ? {}
        : {
            nextDueAt: DateTime.formatIso(request.dueAt),
            ...recurrenceValuesOf(request.repeat),
          }),
    });
    if (Option.isSome(changed)) {
      yield* journal.append({
        _tag: "ScheduleChanged",
        eventId: request.eventId,
        scheduleId: request.scheduleId,
        ...(request.action === undefined ? {} : { changesText: true }),
      });
    }
    return yield* withLinks(changed);
  });

  const isAlreadySet = (request: SetScheduleRequest) =>
    queries
      .findByRequest(request.sourceEventId, requestKeyOf(request))
      .pipe(Effect.map(Option.isSome));

  const change = (request: ScheduleChangeRequest) =>
    rearmedTransaction(changeActive(request));

  const cancelActive = Effect.fnUntraced(function* cancelActive(
    request: ScheduleCancelRequest
  ) {
    const cancelled = yield* queries.updateActive(request.scheduleId, {
      state: "cancelled",
      changedAt: DateTime.formatIso(yield* DateTime.now),
    });
    if (Option.isSome(cancelled)) {
      yield* journal.append({
        _tag: "ScheduleCancelled",
        eventId: request.eventId,
        scheduleId: request.scheduleId,
      });
    }
    return yield* withLinks(cancelled);
  });

  const cancel = (request: ScheduleCancelRequest) =>
    rearmedTransaction(cancelActive(request));

  const isUnchangedSinceSet = Effect.fnUntraced(function* isUnchangedSinceSet({
    scheduleId,
    changedAt,
  }: Pick<ScheduleUndoRequest, "scheduleId" | "changedAt">) {
    const active = yield* queries.activeRowById(scheduleId);
    const now = yield* DateTime.now;
    return (
      Option.isSome(active) &&
      active.value.changedAt === changedAt &&
      DateTime.isGreaterThan(DateTime.makeUnsafe(active.value.nextDueAt), now)
    );
  });

  const cancelUnchanged = Effect.fnUntraced(function* cancelUnchanged(
    request: ScheduleUndoRequest
  ) {
    return (yield* isUnchangedSinceSet(request))
      ? yield* cancelActive(request)
      : Option.none<Schedule>();
  });

  const cancelIfUnchanged = (request: ScheduleUndoRequest) =>
    rearmedTransaction(cancelUnchanged(request));

  const isUnchangedSinceCancel = Effect.fnUntraced(
    function* isUnchangedSinceCancel({
      scheduleId,
      cancelledAt,
    }: Pick<ScheduleRestoreRequest, "scheduleId" | "cancelledAt">) {
      const cancelled = yield* queries.cancelledRowById(scheduleId);
      const now = yield* DateTime.now;
      return (
        Option.isSome(cancelled) &&
        cancelled.value.changedAt === cancelledAt &&
        DateTime.isGreaterThan(
          DateTime.makeUnsafe(cancelled.value.nextDueAt),
          now
        )
      );
    }
  );

  const restoreCancelled = Effect.fnUntraced(function* restoreCancelled(
    request: ScheduleRestoreRequest
  ) {
    const cancelled = yield* queries.cancelledRowById(request.scheduleId);
    if (Option.isNone(cancelled) || !(yield* isUnchangedSinceCancel(request))) {
      return Option.none<Schedule>();
    }
    if (cancelled.value.setBy === "agent") {
      yield* queries.requireRoomForAgentSchedule(
        request.activeAgentScheduleLimit
      );
    } else if (cancelled.value.action === actionColumnOfTag("RunPrompt")) {
      yield* requireRoomForScheduledTask(request.activeScheduledTaskLimit);
    }
    const restored = yield* queries.updateCancelled(request.scheduleId, {
      state: "active",
      changedAt: DateTime.formatIso(yield* DateTime.now),
    });
    if (Option.isSome(restored)) {
      yield* journal.append({
        _tag: "ScheduleChanged",
        eventId: request.eventId,
        scheduleId: request.scheduleId,
      });
    }
    return yield* withLinks(restored);
  });

  const restoreIfUnchanged = (request: ScheduleRestoreRequest) =>
    rearmedTransaction(restoreCancelled(request));

  const startInactiveAgain = Effect.fnUntraced(function* startInactiveAgain({
    scheduleId,
    dueAt,
    repeat,
    eventId,
  }: ScheduleStartAgainRequest) {
    const started = yield* queries.updateInactive(scheduleId, {
      state: "active",
      nextDueAt: DateTime.formatIso(dueAt),
      ...recurrenceValuesOf(repeat),
      changedAt: DateTime.formatIso(yield* DateTime.now),
    });
    if (Option.isSome(started)) {
      yield* journal.append({ _tag: "ScheduleChanged", eventId, scheduleId });
    }
    return yield* withLinks(started);
  });

  const startAgain = (request: ScheduleStartAgainRequest) =>
    rearmedTransaction(startInactiveAgain(request));

  const completeDue = Effect.fnUntraced(function* completeDue(
    scheduleId: string,
    dueAt: string,
    eventId: string
  ) {
    const now = yield* DateTime.now;
    const due = yield* queries.dueRowById(scheduleId, dueAt);
    if (Option.isNone(due)) {
      return;
    }
    const { repeat } = toSchedule(due.value);
    if (repeat === undefined) {
      yield* queries.updateDue(scheduleId, dueAt, {
        state: "done",
        changedAt: DateTime.formatIso(now),
      });
      yield* journal.append({ _tag: "ScheduleCompleted", eventId, scheduleId });
      return;
    }
    const nextDueAt = DateTime.formatIso(
      nextOccurrence(
        repeat.rule,
        DateTime.max(DateTime.makeUnsafe(dueAt), now),
        repeat.timeZone
      )
    );
    yield* queries.updateDue(scheduleId, dueAt, {
      nextDueAt,
      changedAt: DateTime.formatIso(now),
    });
    yield* journal.append({
      _tag: "ScheduleRescheduled",
      eventId,
      scheduleId,
      nextDueAt,
    });
  });

  const complete = (scheduleId: string, dueAt: string, eventId: string) =>
    rearmedTransaction(completeDue(scheduleId, dueAt, eventId));

  const { hold, moveRepeatingToTimeZone, moveBackToTimeZones } =
    makeScheduleMoves(queries, journal, rearmedTransaction);

  const fireDue = <E, R>(
    handOff: (due: readonly Schedule[]) => Effect.Effect<void, E, R>
  ) =>
    Effect.gen(function* fireDueEffect() {
      const due = yield* queries.unfiredDueBy(yield* DateTime.now);
      yield* handOff(due);
      yield* rearm;
    });

  return {
    rearm,
    rearmWithoutFailing,
    listActive: queries.listActive,
    byId: queries.byId,
    sourceEventIdOf: queries.sourceEventIdOf,
    activeAgentDueBy: queries.activeAgentDueBy,
    activeCheckInsDueBy: queries.activeCheckInsDueBy,
    requireRoomForScheduledTask,
    requireRoomForAgentSchedule: queries.requireRoomForAgentSchedule,
    isAlreadySet,
    set,
    change,
    cancel,
    cancelIfUnchanged,
    isUnchangedSinceSet,
    isUnchangedSinceCancel,
    restoreIfUnchanged,
    startAgain,
    complete,
    hold,
    moveRepeatingToTimeZone,
    moveBackToTimeZones,
    ...makeScheduleEdits(queries, journal, rearmedTransaction),
    fireDue,
  };
});

export class Schedules extends Context.Service<
  Schedules,
  Effect.Success<ReturnType<typeof makeSchedules>>
>()("Schedules") {
  static readonly layer = (
    ownerId: OwnerId,
    clock: AlarmClock,
    alarmLimits: AlarmLimits = defaultAlarmLimits
  ) => Layer.effect(Schedules, makeSchedules(ownerId, clock, alarmLimits));
}

export const thenRearm = <A, E, R>(work: Effect.Effect<A, E, R>) =>
  work.pipe(
    Effect.tap(() =>
      Schedules.pipe(
        Effect.flatMap((schedules) => schedules.rearmWithoutFailing)
      )
    )
  );
