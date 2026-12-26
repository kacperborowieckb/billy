import { DateTime, Effect, Option } from "effect";

import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import { jobsByGoalIn } from "../goal-work/goal-jobs.ts";
import { runsInALook } from "../goal-work/goal-runs.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { mcpToolServicesOf } from "../personal-agent/mcp-tool-services-of.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import { openLoopsInFold } from "../proactive/proactive-gate.ts";
import { isMuted } from "../proactive/proactive-mutes.ts";
import { goalSubjectOf } from "../wake-reason/wake-reason-values.ts";
import type { WakeReason } from "../wake-reason/wake-reason-values.ts";
import { WakeReasons } from "../wake-reason/wake-reasons.ts";
import { comingCalendarEvents } from "./calendar-events.ts";
import { goalBackOffOf, isInQuietWeek } from "./goal-back-off.ts";
import { waitsForOwner } from "./goal-help.ts";
import type { GoalHelp } from "./goal-help.ts";
import { GoalHelps } from "./goal-helps.ts";
import type { LookSources } from "./look-news.ts";
import { QuietLooks } from "./quiet-looks.ts";

export const helpsOfGoal = (
  helps: readonly GoalHelp[],
  { goalPlanId }: Pick<GoalPlan, "goalPlanId">
) => helps.filter((help) => help.goalPlanId === goalPlanId);

const reasonForNoHelp = (
  plan: GoalPlan,
  helps: readonly GoalHelp[],
  now: DateTime.Utc
): Option.Option<WakeReason> => {
  const ofGoal = helpsOfGoal(helps, plan);
  const backOff = goalBackOffOf(ofGoal);
  if (backOff._tag === "IgnoredAgain" || isInQuietWeek(backOff, now)) {
    return Option.some("quiet_week");
  }
  return ofGoal.some(waitsForOwner)
    ? Option.some("waits_for_owner")
    : Option.none();
};

export const lookSourcesOf = Effect.fnUntraced(function* lookSourcesOf(
  services: OwnerMessageToolServices,
  eventId: string,
  timeZone: DateTime.TimeZone.Named
) {
  const now = yield* DateTime.now;
  const helps = yield* (yield* GoalHelps).all;
  const activePlans = (yield* services.goalPlans.list).filter(
    ({ state, waitsForFirstBrief }) => state === "active" && !waitsForFirstBrief
  );
  const reasons = yield* WakeReasons;
  const plans: GoalPlan[] = [];
  for (const plan of activePlans) {
    const reason = reasonForNoHelp(plan, helps, now);
    if (Option.isNone(reason)) {
      plans.push(plan);
    } else {
      yield* reasons.end(
        eventId,
        [goalSubjectOf(plan.goalPlanId)],
        reason.value
      );
    }
  }
  const mutes = yield* services.preferences.proactiveMutes;
  const openLoops = yield* services.notes.listOpenLoops({
    offset: 0,
    limit: openLoopsInFold,
  });
  return {
    plans,
    helps,
    jobsByGoal: yield* jobsByGoalIn((yield* AgentStorage).database),
    runs: (yield* Effect.forEach(plans, ({ goalPlanId }) =>
      services.workLog.newestEndsOf(goalPlanId, runsInALook)
    )).flat(),
    openLoops: openLoops.notes.filter((note) => !isMuted(mutes, note)),
    events:
      plans.length === 0
        ? []
        : yield* comingCalendarEvents({
            services: mcpToolServicesOf(services),
            behavior: services.behavior,
            eventId,
            timeZone,
          }),
    seen: yield* (yield* QuietLooks).seen,
    now,
    timeZone,
    webSearchIsOn: services.webSearch.isOn,
  } satisfies LookSources;
});
