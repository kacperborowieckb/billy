import { Cause, DateTime, Effect, Option } from "effect";

import { BackgroundJobs } from "../background-job/background-jobs.ts";
import { startJob } from "../background-job/start-job.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import { GoalPlans } from "../goal-plan/goal-plans.ts";
import { planJobInLook } from "../planned-job/plan-next-job.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { decideCheckIn, quietHoursEnd } from "../proactive/proactive-gate.ts";
import { isOwnMessage } from "../quiet-look/goal-help.ts";
import type { NewGoalHelp } from "../quiet-look/goal-help.ts";
import { GoalHelps } from "../quiet-look/goal-helps.ts";
import type { QuietLookRun } from "../quiet-look/look-model.ts";
import type {
  FinishedLook,
  LookJob,
  LookOutcome,
} from "../quiet-look/look-outcome.ts";
import {
  recordEarlyLookEnd,
  recordLookOutcome,
} from "../quiet-look/look-reasons.ts";
import type { EarlyLookEnd } from "../quiet-look/look-reasons.ts";
import { lookForHelp, subjectsSeen } from "../quiet-look/look-work.ts";
import { quietLookSlots } from "../quiet-look/quiet-look-values.ts";
import { QuietLooks } from "../quiet-look/quiet-looks.ts";
import { settleGoalHelps } from "../quiet-look/settle-goal-helps.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { Schedules } from "../schedule/schedules.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { startOfLocalDay } from "../time/start-of-local-day.ts";
import { goalSubjectOf } from "../wake-reason/wake-reason-values.ts";
import type { WakeReason } from "../wake-reason/wake-reason-values.ts";
import { WakeReasons } from "../wake-reason/wake-reasons.ts";
import { trustOfOwnerWords } from "../work-log/work-log-entry.ts";
import { AgentStorage } from "./agent-storage.ts";
import { deliveryStateOf, mayHaveReachedOwner } from "./delivery.ts";
import {
  mayGoalMessageGo,
  rememberGoalMessage,
  sendGoalMessage,
} from "./goal-message.ts";
import type { FiredQuietLook } from "./goal-message.ts";
import {
  settleSentGoalNews,
  tellGoalNewsWithoutBrief,
} from "./goal-news-without-brief.ts";
import { Inbox } from "./inbox.ts";
import type { ScheduleFiredEvent } from "./inbox.ts";
import { recordDeliveredProactiveMessage } from "./proactive-delivery.ts";
import { TurnProgress } from "./turn-progress.ts";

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

const isUnchangedPlan = ({ goalPlanId, version }: GoalPlan) =>
  GoalPlans.pipe(
    Effect.flatMap((plans) => plans.isUnchangedSince({ goalPlanId, version }))
  );

const startJobOfLook = Effect.fnUntraced(function* startJobOfLook(
  { behavior, event: { eventId } }: QuietLookRun,
  { plan, work }: LookJob
) {
  const { goalPlanId } = plan;
  if (!(yield* isUnchangedPlan(plan))) {
    yield* (yield* WakeReasons).end(
      eventId,
      [goalSubjectOf(goalPlanId)],
      "subject_changed"
    );
    return false;
  }
  return yield* startJob(
    {
      subject: { origin: "goal_plan", plan },
      startEventId: eventId,
      data: { forwards: [], fileIds: [], goalWork: work },
      trust: trustOfOwnerWords,
      recordIds: [goalPlanId],
    },
    behavior
  ).pipe(
    Effect.as(true),
    Effect.catchTag("JobRefused", () => Effect.succeed(false))
  );
});

const beginJobOfLook = Effect.fnUntraced(function* beginJobOfLook(
  startEventId: string
) {
  const jobs = yield* BackgroundJobs;
  const started = yield* jobs.ofStartEvent(startEventId);
  if (Option.exists(started, ({ status }) => status === "running")) {
    yield* jobs.beginOnce(Option.getOrThrow(started).jobId);
  }
});

const keepOutcomeWithoutJob = Effect.fnUntraced(function* keepOutcomeWithoutJob(
  { behavior, event: { eventId } }: QuietLookRun,
  look: FinishedLook
) {
  const { database } = yield* AgentStorage;
  const looks = yield* QuietLooks;
  const helps = yield* GoalHelps;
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
      yield* looks.finish(eventId, outcome.result);
      yield* recordLookOutcome(eventId, look);
    })
  );
});

const keepOutcomeWithJob = Effect.fnUntraced(function* keepOutcomeWithJob(
  run: QuietLookRun,
  look: FinishedLook,
  job: LookJob
) {
  const { database } = yield* AgentStorage;
  const looks = yield* QuietLooks;
  const { eventId } = run.event;
  const started = yield* startJobOfLook(run, job);
  yield* database.transaction(() =>
    Effect.gen(function* keepOutcomeWithJobEffect() {
      if (started) {
        yield* looks.markSeen(subjectsSeen(look.outcome, job.plan));
      }
      yield* looks.finish(eventId, started ? "job_started" : "silent");
      yield* recordLookOutcome(eventId, look);
    })
  );
});

const keepOutcome = Effect.fnUntraced(function* keepOutcome(
  run: QuietLookRun,
  look: FinishedLook
) {
  const { job } = look.outcome;
  if (job !== undefined) {
    yield* keepOutcomeWithJob(run, look, job);
    return;
  }
  yield* keepOutcomeWithoutJob(run, look);
  yield* planJobInLook(run);
});

const lookOnce = Effect.fnUntraced(function* lookOnce(run: QuietLookRun) {
  const looks = yield* QuietLooks;
  const { eventId } = run.event;
  yield* looks.start(eventId);
  const endWith = (result: EarlyLookEnd) =>
    looks
      .finish(eventId, result)
      .pipe(Effect.andThen(recordEarlyLookEnd(eventId, result)));
  yield* lookForHelp(run).pipe(
    Effect.flatMap((look) => keepOutcome(run, look)),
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
    (yield* mayGoalMessageGo(fired.behavior))
  ) {
    yield* sendGoalMessage(fired, help.text);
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
  yield* rememberGoalMessage(fired, schedule, help);
});

export const settleLook = Effect.fnUntraced(function* settleLook(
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

const tellNewsOrLook = Effect.fnUntraced(function* tellNewsOrLook(
  fired: FiredQuietLook,
  schedule: Schedule,
  timeZone: DateTime.TimeZone.Named
) {
  if (!(yield* tellGoalNewsWithoutBrief(fired, schedule))) {
    yield* lookOnce({ ...fired, timeZone });
  }
});

const lookUnlessBarred = Effect.fnUntraced(function* lookUnlessBarred(
  fired: FiredQuietLook,
  schedule: Schedule,
  timeZone: DateTime.TimeZone.Named
) {
  const { behavior, event } = fired;
  const reasons = yield* WakeReasons;
  yield* settleGoalHelps(behavior, event.eventId);
  yield* reasons.open(event.eventId, yield* activeGoalSubjects);
  if (yield* settleSentGoalNews(fired, schedule)) {
    return;
  }
  const reason = yield* reasonForNoLook(fired, timeZone);
  yield* Option.match(reason, {
    onNone: () => tellNewsOrLook(fired, schedule, timeZone),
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
    yield* beginJobOfLook(event.eventId);
  } else if (Option.isSome(timeZone)) {
    yield* lookUnlessBarred(fired, schedule, timeZone.value);
  } else {
    yield* reasons.end(
      event.eventId,
      yield* activeGoalSubjects,
      "no_time_zone"
    );
  }
  yield* deliverOwnMessage(fired, schedule);
  yield* settleLook(event);
});
