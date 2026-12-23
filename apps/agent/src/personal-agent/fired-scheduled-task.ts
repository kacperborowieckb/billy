import { Clock, DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { OwnerId } from "../owner-id.ts";
import { lateScheduledTaskText } from "../schedule/lateness.ts";
import { trustLevelOfPrompts } from "../schedule/prompt-origin.ts";
import type { RunPrompt } from "../schedule/schedule-action.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { Schedules } from "../schedule/schedules.ts";
import { localTimeOf } from "../time/local-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { Redactor } from "../tracing/redactor.ts";
import {
  fail,
  recordFailure,
  sendFailureNotice,
  withFailureHint,
} from "./delivery.ts";
import { scheduledTaskInputMessage } from "./event-message.ts";
import {
  endsWithStartedJob,
  handOverOf,
  jobRequestOfSchedule,
} from "./fired-job-start.ts";
import { lateNoticeFor } from "./fired-schedule-lateness.ts";
import { nameOfPrompt } from "./fired-scheduled-task-name.ts";
import {
  skipOverBudget,
  skipScheduledTaskAtOwnerCostLimit,
} from "./fired-scheduled-task-skip.ts";
import { Inbox } from "./inbox.ts";
import type { ScheduleFiredEvent } from "./inbox.ts";
import { runModelTurn } from "./model-turn.ts";
import { reachedCostLimit } from "./owner-cost-limit-gate.ts";
import {
  scheduledTaskInstructions,
  scheduledTaskSection,
} from "./scheduled-task-section.ts";
import type { FailureKind } from "./storage-values.ts";
import type { TurnFailure } from "./turn-failure.ts";
import type { TurnPreparation } from "./turn-preparation.ts";
import { TurnProgress } from "./turn-progress.ts";
import { scheduledTaskTraceOf } from "./turn-record.ts";
import type { SideSession, TurnSession } from "./turn-session.ts";
import { wakeReasonOfTurn } from "./wake-reason-of-run.ts";

export const scheduledTaskFailureText = Effect.fnUntraced(
  function* scheduledTaskFailureText(
    prompt: string,
    kind: FailureKind | undefined
  ) {
    const redactor = yield* Redactor;
    return withFailureHint(
      `Your Scheduled Task "${nameOfPrompt(redactor.redact(prompt))}" did not run. I could not finish it this time.`,
      kind
    );
  }
);

interface ScheduledTaskFailure {
  readonly event: ScheduleFiredEvent;
  readonly action: RunPrompt;
  readonly session: TurnSession;
  readonly failure: TurnFailure;
}

const failScheduledTask = Effect.fnUntraced(function* failScheduledTask({
  event,
  action,
  session,
  failure,
}: ScheduledTaskFailure) {
  const schedules = yield* Schedules;

  yield* recordFailure(event, "scheduled_task", failure);
  yield* schedules.complete(event.scheduleId, event.dueAt, event.eventId);
  yield* sendFailureNotice({
    event,
    session,
    text: yield* scheduledTaskFailureText(action.prompt, failure.kind),
  });
});

const scheduledTaskPreparation = Effect.fnUntraced(
  function* scheduledTaskPreparation(
    behavior: BehaviorConfig,
    event: ScheduleFiredEvent,
    schedule: Schedule
  ) {
    const lateNotice = yield* lateNoticeFor(behavior, event);
    const timeZone = yield* ownerTimeZone(behavior);
    const setAtText =
      timeZone._tag === "Some"
        ? `${localTimeOf(schedule.createdAt, timeZone.value)} (${DateTime.zoneToString(timeZone.value)})`
        : DateTime.formatIso(schedule.createdAt);
    return {
      situation: [scheduledTaskSection(setAtText)],
      mayHoldPrivateText: false,
      lateText: (text: string) =>
        Option.isNone(lateNotice)
          ? text
          : lateScheduledTaskText(
              text,
              lateNotice.value.dueAt,
              lateNotice.value.timeZone
            ),
    } satisfies TurnPreparation;
  }
);

interface ScheduledTaskRun {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly event: ScheduleFiredEvent;
  readonly schedule: Schedule;
  readonly action: RunPrompt;
  readonly session: SideSession;
}

export const runScheduledTask = Effect.fnUntraced(function* runScheduledTask({
  ownerId,
  behavior,
  event,
  schedule,
  action,
  session,
}: ScheduledTaskRun) {
  const schedules = yield* Schedules;
  const inbox = yield* Inbox;
  const progress = yield* TurnProgress;
  const endSilently = schedules
    .complete(event.scheduleId, event.dueAt, event.eventId)
    .pipe(Effect.andThen(inbox.markDone([event])));

  if (yield* endsWithStartedJob(event)) {
    yield* endSilently;
    return "job_started" as const;
  }
  if ((yield* progress.usedStepCount(event.eventId)) === 0) {
    const startedAt = yield* Clock.currentTimeMillis;
    const reached = yield* reachedCostLimit(behavior);
    if (reached !== undefined) {
      yield* skipScheduledTaskAtOwnerCostLimit({
        ownerId,
        event,
        action,
        session,
        status: reached,
      });
      return "cost_limit" as const;
    }
    const check = yield* skipOverBudget({
      ownerId,
      behavior,
      event,
      action,
      session,
      startedAt,
    });
    if (check === "Stopped") {
      return "budget" as const;
    }
  }
  const result = yield* runModelTurn({
    ownerId,
    behavior,
    session,
    kind: {
      task: "scheduled_task",
      event,
      inputs: [scheduledTaskInputMessage(action.prompt)],
      instructions: [scheduledTaskInstructions],
      tools: yield* session.toolsFor(event.eventId),
      trustLevel: trustLevelOfPrompts([schedule]),
      approvals: {
        _tag: "Propose",
        origin: { _tag: "SideSessionRun", runEventId: event.eventId },
      },
      runWithoutOwnerWords: true,
      workLogRun: {
        subject: { kind: "schedule", id: schedule.scheduleId },
        runId: event.eventId,
      },
      handOver: yield* handOverOf(
        yield* jobRequestOfSchedule(schedule, event.eventId),
        behavior
      ),
      prepare: scheduledTaskPreparation(behavior, event, schedule),
      traceOf: (model) => scheduledTaskTraceOf({ event, ...model }),
    },
  });
  switch (result._tag) {
    case "Sent": {
      yield* schedules.complete(event.scheduleId, event.dueAt, event.eventId);
      yield* inbox.markDone([event]);
      break;
    }
    case "Silent": {
      yield* endSilently;
      break;
    }
    case "Superseded":
    case "Held": {
      break;
    }
    case "Failed": {
      yield* failScheduledTask({
        event,
        action,
        session,
        failure: result.failure,
      });
      break;
    }
    case "SendFailed": {
      yield* schedules.complete(event.scheduleId, event.dueAt, event.eventId);
      yield* fail(event, "scheduled_task", result.failure);
      break;
    }
    default: {
      return result satisfies never;
    }
  }
  return wakeReasonOfTurn(result);
});
