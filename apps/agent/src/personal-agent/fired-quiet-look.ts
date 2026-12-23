import { Cause, DateTime, Effect, Option } from "effect";

import { BackgroundJobs } from "../background-job/background-jobs.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { failGoalJob } from "../goal-job/goal-job-end.ts";
import { goalJobsNotBegun, insertGoalJob } from "../goal-job/goal-job-rows.ts";
import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import { GoalPlans } from "../goal-plan/goal-plans.ts";
import { mayUseWebSearch } from "../goal-plan/goal-web-search.ts";
import { trustLevelOfParts } from "../notes/note.ts";
import { isRunHeld } from "../own-work/own-work-state.ts";
import type { OwnerId } from "../owner-id.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { decideCheckIn, quietHoursEnd } from "../proactive/proactive-gate.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { isOwnMessage } from "../quiet-look/goal-help.ts";
import type { GoalHelp, NewGoalHelp } from "../quiet-look/goal-help.ts";
import { GoalHelps } from "../quiet-look/goal-helps.ts";
import type { QuietLookRun } from "../quiet-look/look-model.ts";
import type { FinishedLook, LookOutcome } from "../quiet-look/look-outcome.ts";
import {
  recordEarlyLookEnd,
  recordLookOutcome,
} from "../quiet-look/look-reasons.ts";
import type { EarlyLookEnd } from "../quiet-look/look-reasons.ts";
import { lookForHelp, subjectsSeen } from "../quiet-look/look-work.ts";
import { quietLookSlots } from "../quiet-look/quiet-look-values.ts";
import { QuietLooks } from "../quiet-look/quiet-looks.ts";
import { settleGoalHelps } from "../quiet-look/settle-goal-helps.ts";
import { factsOfScheduleAction } from "../run-tools/facts-of-run.ts";
import { runFacts } from "../run-tools/run-facts.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { Schedules } from "../schedule/schedules.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { startOfLocalDay } from "../time/start-of-local-day.ts";
import { goalSubjectOf } from "../wake-reason/wake-reason-values.ts";
import type { WakeReason } from "../wake-reason/wake-reason-values.ts";
import { WakeReasons } from "../wake-reason/wake-reasons.ts";
import { AgentStorage } from "./agent-storage.ts";
import { deliveryStateOf, mayHaveReachedOwner, send } from "./delivery.ts";
import { recordProactiveMessageSent } from "./fired-proactive.ts";
import { Inbox } from "./inbox.ts";
import type { ScheduleFiredEvent } from "./inbox.ts";
import { recordDeliveredProactiveMessage } from "./proactive-delivery.ts";
import { sideSessionToolsOf } from "./side-session-tools.ts";
import { replied } from "./stored-turn.ts";
import { TurnProgress } from "./turn-progress.ts";
import { sideSession } from "./turn-session.ts";
import { writeBackMarkerOf } from "./write-back.ts";

interface FiredQuietLook {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly event: ScheduleFiredEvent;
}

const isLastOfLateLooks = Effect.fnUntraced(function* isLastOfLateLooks({
  event,
}: FiredQuietLook) {
  const now = yield* DateTime.now;
  const dueAt = DateTime.makeUnsafe(event.dueAt);
  const active = yield* (yield* Schedules).listActive;
  return !active.some(
    ({ scheduleId, action, nextDueAt }) =>
      action._tag === "QuietLook" &&
      scheduleId !== event.scheduleId &&
      DateTime.isGreaterThan(nextDueAt, dueAt) &&
      !DateTime.isGreaterThan(nextDueAt, now)
  );
});

const reasonForNoLook = Effect.fnUntraced(function* reasonForNoLook(
  fired: FiredQuietLook,
  timeZone: DateTime.TimeZone
): Effect.fn.Return<
  Option.Option<WakeReason>,
  unknown,
  | Effect.Services<ReturnType<typeof isLastOfLateLooks>>
  | Effect.Services<ReturnType<typeof quietHoursEnd>>
  | QuietLooks
> {
  const dayStart = startOfLocalDay(yield* DateTime.now, timeZone);
  if (DateTime.isLessThan(DateTime.makeUnsafe(fired.event.dueAt), dayStart)) {
    return Option.some("too_late");
  }
  const looksToday = yield* (yield* QuietLooks).countSince(dayStart);
  if (looksToday >= quietLookSlots.length) {
    return Option.some("daily_limit");
  }
  if (Option.isSome(yield* quietHoursEnd(fired.behavior))) {
    return Option.some("quiet_hours");
  }
  return (yield* isLastOfLateLooks(fired))
    ? Option.none()
    : Option.some("too_late");
});

const goesNow = Effect.fnUntraced(function* goesNow(
  behavior: BehaviorConfig,
  { goalPlanId, urgent }: NewGoalHelp
) {
  if (!urgent) {
    return false;
  }
  const { goalPlanIds } = yield* (yield* OwnerPreferences).proactiveMutes;
  return (
    !goalPlanIds.includes(goalPlanId) &&
    (yield* decideCheckIn(behavior))._tag === "Send"
  );
});

const planAfterLook = Effect.fnUntraced(function* planAfterLook(
  eventId: string,
  { lookedAt, planUpdate = {} }: LookOutcome
) {
  if (lookedAt === undefined || Object.keys(planUpdate).length === 0) {
    return lookedAt;
  }
  const edited = yield* (yield* GoalPlans).edit({
    goalPlanId: lookedAt.goalPlanId,
    content: planUpdate,
    change: "noted",
    eventId,
  });
  return Option.match(edited, {
    onNone: (): GoalPlan => lookedAt,
    onSome: ({ plan }) => plan,
  });
});

const keepGoalJob = Effect.fnUntraced(function* keepGoalJob(
  ownerId: OwnerId,
  startEventId: string,
  { job, lookedAt }: LookOutcome
) {
  if (job === undefined || lookedAt === undefined) {
    return false;
  }
  const { database } = yield* AgentStorage;
  const plan = yield* (yield* GoalPlans).byId(job.goalPlanId);
  const mayStart = Option.exists(
    plan,
    ({ state, version, webSearch }) =>
      state === "active" &&
      version === lookedAt.version &&
      mayUseWebSearch(webSearch)
  );
  if (mayStart) {
    yield* insertGoalJob(database, { ownerId, startEventId, job });
  }
  return mayStart;
});

const beginGoalJobsOf = Effect.fnUntraced(function* beginGoalJobsOf(
  startEventId: string
) {
  const { database } = yield* AgentStorage;
  const jobs = yield* BackgroundJobs;
  for (const jobId of yield* goalJobsNotBegun(database, startEventId)) {
    yield* jobs
      .beginOnce(jobId)
      .pipe(
        Effect.catchTag("JobWorkflowFailed", ({ cause }) =>
          Effect.logWarning("A goal job did not start", { jobId, cause }).pipe(
            Effect.andThen(failGoalJob(jobId))
          )
        )
      );
  }
});

const keepOutcome = Effect.fnUntraced(function* keepOutcome(
  ownerId: OwnerId,
  { behavior, event }: QuietLookRun,
  look: FinishedLook
) {
  const { database } = yield* AgentStorage;
  const looks = yield* QuietLooks;
  const helps = yield* GoalHelps;
  const { eventId } = event;
  const { outcome } = look;
  const { help } = outcome;
  const sendsNow = help !== undefined && (yield* goesNow(behavior, help));
  yield* database.transaction(() =>
    Effect.gen(function* keepOutcomeEffect() {
      const plan = yield* planAfterLook(eventId, outcome);
      yield* looks.markSeen(subjectsSeen(outcome, plan));
      if (help !== undefined) {
        const { helpId } = yield* helps.add(help);
        if (sendsNow) {
          yield* helps.tellIn(helpId, eventId);
        }
      }
      const started =
        outcome.job !== undefined &&
        (yield* keepGoalJob(ownerId, eventId, outcome));
      yield* looks.finish(
        eventId,
        outcome.job === undefined || started ? outcome.result : "silent"
      );
      yield* recordLookOutcome(eventId, look, started);
    })
  );
});

const lookOnce = Effect.fnUntraced(function* lookOnce(
  ownerId: OwnerId,
  run: QuietLookRun
) {
  const looks = yield* QuietLooks;
  const { eventId } = run.event;
  yield* looks.start(eventId);
  const endWith = (result: EarlyLookEnd) =>
    looks
      .finish(eventId, result)
      .pipe(Effect.andThen(recordEarlyLookEnd(eventId, result)));
  yield* lookForHelp(run).pipe(
    Effect.flatMap((look) => keepOutcome(ownerId, run, look)),
    Effect.catchTag("SelfStartedCallEnded", ({ result }) => endWith(result)),
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.failCause(cause)
        : Effect.logWarning("A Quiet Look failed", cause).pipe(
            Effect.andThen(endWith("failed"))
          )
    )
  );
});

const sendOwnMessage = Effect.fnUntraced(function* sendOwnMessage(
  { ownerId, behavior, event }: FiredQuietLook,
  text: string
) {
  yield* (yield* ProactiveMessages).plan(event.eventId, []);
  const delivery = yield* send(event, text);
  if (delivery._tag === "Confirmed") {
    yield* recordDeliveredProactiveMessage({
      eventId: event.eventId,
      responseWindowMillis: behavior.proactiveResponseWindowMillis,
    });
    yield* recordProactiveMessageSent(ownerId, event.eventId, 0);
  }
});

const rememberOwnMessage = Effect.fnUntraced(function* rememberOwnMessage(
  { behavior, event }: FiredQuietLook,
  schedule: Schedule,
  help: GoalHelp
) {
  const progress = yield* TurnProgress;
  const session = sideSession({
    toolsFor: sideSessionToolsOf(behavior, runFacts.messageAfterLook),
    marker: yield* progress.keepWriteBackMarker(
      event.eventId,
      yield* writeBackMarkerOf(behavior, event, Option.some(schedule))
    ),
    promptTrustLevel: "owner",
  });
  yield* session.commit({
    eventId: event.eventId,
    inputs: [],
    steps: [],
    ending: replied(help.text),
    trustLevel: trustLevelOfParts([help]),
    ownTrustLevel: trustLevelOfParts([help]),
  });
});

const deliverOwnMessage = Effect.fnUntraced(function* deliverOwnMessage(
  fired: FiredQuietLook,
  schedule: Schedule
) {
  const { eventId } = fired.event;
  const helps = yield* GoalHelps;
  const help = (yield* helps.ofMessage(eventId)).find(isOwnMessage);
  if (help === undefined) {
    return;
  }
  if (
    (yield* deliveryStateOf(eventId))._tag === "Unsent" &&
    (yield* decideCheckIn(fired.behavior))._tag === "Send" &&
    !(yield* isRunHeld(factsOfScheduleAction.QuietLook.startedBy))
  ) {
    yield* sendOwnMessage(fired, help.text);
  }
  if (!mayHaveReachedOwner(yield* deliveryStateOf(eventId))) {
    yield* helps.leaveForBrief(eventId);
    return;
  }
  yield* recordDeliveredProactiveMessage({
    eventId,
    responseWindowMillis: fired.behavior.proactiveResponseWindowMillis,
  });
  yield* helps.recordTold(eventId);
  yield* rememberOwnMessage(fired, schedule, help);
});

const settleLook = Effect.fnUntraced(function* settleLook(
  event: ScheduleFiredEvent
) {
  const { database } = yield* AgentStorage;
  const inbox = yield* Inbox;
  const schedules = yield* Schedules;
  yield* database.transaction(() =>
    schedules
      .complete(event.scheduleId, event.dueAt, event.eventId)
      .pipe(Effect.andThen(inbox.markDone([event])))
  );
  yield* (yield* TurnProgress).forgetSettled([event.eventId]);
});

export const deliverMessageAfterLook = Effect.fnUntraced(
  function* deliverMessageAfterLook(fired: FiredQuietLook, schedule: Schedule) {
    yield* deliverOwnMessage(fired, schedule);
    yield* (yield* Inbox).markDone([fired.event]);
  }
);

const activeGoalSubjects = GoalPlans.pipe(
  Effect.flatMap((goalPlans) => goalPlans.list),
  Effect.map((plans) =>
    plans
      .filter(({ state }) => state === "active")
      .map(({ goalPlanId }) => goalSubjectOf(goalPlanId))
  )
);

export const recordPausedLook = Effect.fnUntraced(function* recordPausedLook(
  eventId: string
) {
  yield* (yield* WakeReasons).end(eventId, yield* activeGoalSubjects, "paused");
});

const lookUnlessBarred = Effect.fnUntraced(function* lookUnlessBarred(
  fired: FiredQuietLook,
  timeZone: DateTime.TimeZone.Named
) {
  const { ownerId, behavior, event } = fired;
  const reasons = yield* WakeReasons;
  yield* settleGoalHelps(behavior, event.eventId);
  yield* reasons.open(event.eventId, yield* activeGoalSubjects);
  const reason = yield* reasonForNoLook(fired, timeZone);
  yield* Option.match(reason, {
    onNone: () => lookOnce(ownerId, { behavior, event, timeZone }),
    onSome: (barred) => reasons.endUnfinished(event.eventId, barred),
  });
});

export const runQuietLook = Effect.fnUntraced(function* runQuietLook(
  fired: FiredQuietLook,
  schedule: Schedule
) {
  const { behavior, event } = fired;
  const looks = yield* QuietLooks;
  const reasons = yield* WakeReasons;
  const earlier = yield* looks.byEvent(event.eventId);
  const timeZone = yield* ownerTimeZone(behavior);
  if (Option.isSome(earlier)) {
    yield* looks.finish(event.eventId, "interrupted");
    yield* reasons.endUnfinished(event.eventId, "interrupted");
  } else if (Option.isSome(timeZone)) {
    yield* lookUnlessBarred(fired, timeZone.value);
  } else {
    yield* reasons.end(
      event.eventId,
      yield* activeGoalSubjects,
      "no_time_zone"
    );
  }
  yield* beginGoalJobsOf(event.eventId);
  yield* deliverOwnMessage(fired, schedule);
  yield* settleLook(event);
});
