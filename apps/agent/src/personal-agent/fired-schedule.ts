import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { recordGoalsShown } from "../goal-plan/brief-goals.ts";
import { recordClosesShown } from "../night-review/brief-closes.ts";
import { runNightReview } from "../night-review/night-review.ts";
import { ProfileQuestions } from "../night-review/profile-questions.ts";
import {
  briefFollowUpTopicFor,
  recordBriefFollowUpAsked,
} from "../onboarding/onboarding-follow-up.ts";
import { holdFiredSchedule } from "../own-work/hold-fired-run.ts";
import type { OwnerId } from "../owner-id.ts";
import {
  decideCheckIn,
  decideProactiveMessage,
} from "../proactive/proactive-gate.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { recordSkippedRemindersShown } from "../reminder-check/brief-skipped-reminders.ts";
import { trustLevelOfPrompts } from "../schedule/prompt-origin.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { Schedules } from "../schedule/schedules.ts";
import { runStoredScriptOfSchedule } from "../stored-script/stored-script-start.ts";
import { agentToolServices } from "./agent-tool-services.ts";
import { inPrimaryChannel } from "./channel-of-event.ts";
import { deliveryStateOf, failureNoticeText } from "./delivery.ts";
import type { DeliveryState } from "./delivery.ts";
import { deliverCheckIn } from "./fired-check-in.ts";
import { runCoaching } from "./fired-coaching.ts";
import { foldProactiveMessage } from "./fired-fold.ts";
import { holdProactiveMessage } from "./fired-hold.ts";
import { completeMergedSchedules } from "./fired-merge.ts";
import {
  recordProactiveMessageSent,
  runProactiveMessage,
} from "./fired-proactive.ts";
import { deliverMessageAfterLook, runQuietLook } from "./fired-quiet-look.ts";
import { deliverReminder, recoverReminderOutcome } from "./fired-reminder.ts";
import { resumeSkippedScheduledTask } from "./fired-scheduled-task-skip.ts";
import {
  runScheduledTask,
  scheduledTaskFailureText,
} from "./fired-scheduled-task.ts";
import { Inbox } from "./inbox.ts";
import type { ScheduleFiredEvent } from "./inbox.ts";
import {
  reachedCostLimit,
  skipProactiveRunAtCostLimit,
} from "./owner-cost-limit-gate.ts";
import { proactiveTools } from "./proactive-tools.ts";
import { readRoutineTools } from "./read-routine-tools.ts";
import { scheduledTaskTools } from "./scheduled-task-tools.ts";
import {
  noSideSessionTools,
  sideSessionToolsOf,
} from "./side-session-tools.ts";
import type { SideSessionToolSet } from "./side-session-tools.ts";
import type { FailedTurnKind, FailureKind } from "./storage-values.ts";
import { TurnProgress } from "./turn-progress.ts";
import { settleFromJournal } from "./turn-recovery.ts";
import { sideSession } from "./turn-session.ts";
import type { TurnSession } from "./turn-session.ts";
import { writeBackMarkerOf } from "./write-back.ts";

const hasEndedSending = (state: DeliveryState) =>
  state._tag === "Sent" ||
  state._tag === "SendFailed" ||
  state._tag === "Unconfirmed" ||
  state._tag === "FailedNoticePending" ||
  state._tag === "SendFailureRecorded" ||
  state._tag === "FailedNoticeRefused" ||
  state._tag === "FailedNoticeUnconfirmed";

const sendsProactiveMessage = ({ setBy, action }: Schedule) =>
  setBy === "agent" || action._tag === "CheckIn" || action._tag === "Coach";

const isStillDue = (schedule: Schedule, event: ScheduleFiredEvent) =>
  schedule.state === "active" &&
  DateTime.formatIso(schedule.nextDueAt) === event.dueAt;

interface Recovery {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly event: ScheduleFiredEvent;
  readonly schedule: Option.Option<Schedule>;
}

const recover = Effect.fnUntraced(function* recover({
  ownerId,
  behavior,
  event,
  schedule,
}: Recovery) {
  const schedules = yield* Schedules;
  const state = yield* deliveryStateOf(event.eventId);
  if (Option.isNone(schedule)) {
    return;
  }
  if (sendsProactiveMessage(schedule.value) && state._tag === "Sent") {
    const proactiveMessages = yield* ProactiveMessages;
    yield* proactiveMessages.recordSent(
      event.eventId,
      state.channelMessageId,
      behavior.proactiveResponseWindowMillis
    );
    yield* recordProactiveMessageSent(ownerId, event.eventId, 0);
  }
  if (schedule.value.setBy === "agent" && state._tag === "Sent") {
    const { journal, preferences } = yield* agentToolServices;
    yield* recordBriefFollowUpAsked(journal, {
      eventId: event.eventId,
      topic: yield* briefFollowUpTopicFor(
        {
          journal,
          preferences,
          schedules,
          defaultQuietHours: behavior.quietHours,
        },
        event.scheduleId
      ),
    });
    const questions = yield* ProfileQuestions;
    yield* questions.recordAsked(event.eventId);
    yield* recordClosesShown(event.eventId);
    yield* recordGoalsShown(event.eventId);
    yield* recordSkippedRemindersShown(event.eventId);
  }
  if (hasEndedSending(state)) {
    if (sendsProactiveMessage(schedule.value)) {
      yield* completeMergedSchedules(event.eventId);
    }
    yield* schedules.complete(event.scheduleId, event.dueAt, event.eventId);
  }
  if (schedule.value.action._tag === "SendText") {
    yield* recoverReminderOutcome(ownerId, event, state);
  }
});

const turnKindOf = (schedule: Option.Option<Schedule>): FailedTurnKind => {
  if (Option.isNone(schedule)) {
    return "scheduled_task";
  }
  if (schedule.value.action._tag === "SendText") {
    return "reminder";
  }
  return sendsProactiveMessage(schedule.value) ? "proactive" : "scheduled_task";
};

const toolSetOf = (schedule: Option.Option<Schedule>): SideSessionToolSet => {
  if (Option.isNone(schedule)) {
    return noSideSessionTools;
  }
  const { action, setBy } = schedule.value;
  if (action._tag === "Coach") {
    return readRoutineTools;
  }
  if (action._tag !== "RunPrompt") {
    return noSideSessionTools;
  }
  return setBy === "agent" ? proactiveTools : scheduledTaskTools;
};

const failureNoticeTextOf =
  (schedule: Option.Option<Schedule>) => (kind: FailureKind | undefined) => {
    if (
      Option.isSome(schedule) &&
      (schedule.value.action._tag === "CheckIn" ||
        schedule.value.action._tag === "Coach")
    ) {
      return Effect.succeed<string | undefined>(undefined);
    }
    if (Option.isNone(schedule) || schedule.value.action._tag !== "RunPrompt") {
      return Effect.succeed<string | undefined>(failureNoticeText(kind));
    }
    return schedule.value.setBy === "agent"
      ? Effect.succeed<string | undefined>(undefined)
      : scheduledTaskFailureText(schedule.value.action.prompt, kind);
  };

interface UnsentRun {
  readonly ownerId: OwnerId;
  readonly event: ScheduleFiredEvent;
  readonly schedule: Option.Option<Schedule>;
  readonly session: TurnSession;
}

const resumeUnsentFor = ({ ownerId, event, schedule, session }: UnsentRun) =>
  Effect.fnUntraced(function* resumeSkipped(
    skipped:
      | { readonly dailyCostBudgetUsd?: number; readonly costSpentUsd?: number }
      | undefined
  ) {
    if (skipped === undefined) {
      return "unanswered" as const;
    }
    if (Option.isSome(schedule) && schedule.value.action._tag === "RunPrompt") {
      yield* resumeSkippedScheduledTask(
        { ownerId, event, action: schedule.value.action, session },
        skipped
      );
    }
    return "settled" as const;
  });

interface FiredSchedule {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly event: ScheduleFiredEvent;
}

const handleFiredNightReview = Effect.fnUntraced(
  function* handleFiredNightReview(fired: FiredSchedule, schedule: Schedule) {
    const inbox = yield* Inbox;
    if (!isStillDue(schedule, fired.event)) {
      yield* inbox.markDone([fired.event]);
      return;
    }
    yield* runNightReview({ ...fired, schedule });
  }
);

const isNightReview = ({ action }: Schedule) => action._tag === "NightReview";

const handleFiredQuietLook = Effect.fnUntraced(function* handleFiredQuietLook(
  fired: FiredSchedule,
  schedule: Schedule
) {
  if (isStillDue(schedule, fired.event)) {
    yield* runQuietLook(fired, schedule);
    return;
  }
  yield* deliverMessageAfterLook(fired, schedule);
});

const isQuietLook = ({ action }: Schedule) => action._tag === "QuietLook";

const handleFiredMessage = Effect.fnUntraced(function* handleFiredMessage(
  { ownerId, behavior, event }: FiredSchedule,
  schedule: Option.Option<Schedule>
) {
  const inbox = yield* Inbox;
  const progress = yield* TurnProgress;
  const session = sideSession({
    toolsFor: sideSessionToolsOf(behavior, toolSetOf(schedule)),
    marker: yield* progress.keepWriteBackMarker(
      event.eventId,
      yield* writeBackMarkerOf(behavior, event, schedule)
    ),
    promptTrustLevel: trustLevelOfPrompts(Option.toArray(schedule)),
  });

  yield* recover({ ownerId, behavior, event, schedule });
  const outcome = yield* settleFromJournal(event, {
    turnKind: turnKindOf(schedule),
    resumeUnsent: resumeUnsentFor({ ownerId, event, schedule, session }),
    failureNoticeText: failureNoticeTextOf(schedule),
    session,
    trustLevel: "owner",
  });
  if (outcome === "settled") {
    return;
  }
  if (Option.isNone(schedule) || !isStillDue(schedule.value, event)) {
    yield* inbox.markDone([event]);
    return;
  }
  const { action } = schedule.value;
  if (action._tag === "CheckIn") {
    const decision = yield* decideCheckIn(behavior);
    if (decision._tag === "FoldIntoBrief") {
      return yield* foldProactiveMessage({ ownerId, event, ...decision });
    }
    if (decision._tag === "Hold") {
      return yield* holdProactiveMessage({ event, ...decision });
    }
    return yield* deliverCheckIn({
      ownerId,
      behavior,
      event,
      action,
      schedule: schedule.value,
      session,
    });
  }
  if (action._tag === "Coach") {
    return yield* runCoaching({
      ownerId,
      behavior,
      event,
      schedule: schedule.value,
      session,
      progress,
    });
  }
  if (schedule.value.setBy === "agent") {
    const decision = yield* decideProactiveMessage(behavior, schedule.value);
    if (decision._tag === "FoldIntoBrief") {
      return yield* foldProactiveMessage({ ownerId, event, ...decision });
    }
    if (decision._tag === "Hold") {
      return yield* holdProactiveMessage({ event, ...decision });
    }
    if (
      schedule.value.action._tag === "RunPrompt" &&
      (yield* (yield* TurnProgress).usedStepCount(event.eventId)) === 0
    ) {
      const reached = yield* reachedCostLimit(behavior);
      if (reached !== undefined) {
        return yield* skipProactiveRunAtCostLimit({
          ownerId,
          event,
          status: reached,
        });
      }
    }
  }
  switch (action._tag) {
    case "SendText": {
      return yield* deliverReminder({
        ownerId,
        behavior,
        event,
        schedule: schedule.value,
        action,
        session,
      });
    }
    case "RunPrompt": {
      if (schedule.value.setBy === "agent") {
        return yield* runProactiveMessage({
          ownerId,
          behavior,
          event,
          action,
          schedule: schedule.value,
          session,
        });
      }
      return yield* runScheduledTask({
        ownerId,
        behavior,
        event,
        schedule: schedule.value,
        action,
        session,
      });
    }
    case "RunStoredScript": {
      return yield* runStoredScriptOfSchedule(
        { ownerId, behavior, event, session },
        action
      );
    }
    case "NightReview":
    case "QuietLook": {
      return;
    }
    default: {
      return action satisfies never;
    }
  }
});

export const handleFiredSchedule = Effect.fnUntraced(
  function* handleFiredSchedule(
    ownerId: OwnerId,
    behavior: BehaviorConfig,
    event: ScheduleFiredEvent
  ) {
    const schedules = yield* Schedules;
    const schedule = yield* schedules.byId(event.scheduleId);
    const fired = { ownerId, behavior, event };
    if (Option.isSome(schedule)) {
      const hold = yield* holdFiredSchedule(
        event,
        schedule.value,
        isStillDue(schedule.value, event)
      );
      if (hold !== "Runs") {
        return;
      }
    }
    if (Option.exists(schedule, isNightReview)) {
      yield* handleFiredNightReview(fired, Option.getOrThrow(schedule));
    } else if (Option.exists(schedule, isQuietLook)) {
      yield* handleFiredQuietLook(fired, Option.getOrThrow(schedule));
    } else {
      yield* handleFiredMessage(fired, schedule);
    }
  },
  inPrimaryChannel
);
