import { DateTime, Effect } from "effect";

import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import { mcpToolServicesOf } from "../personal-agent/mcp-tool-services-of.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import { openLoopsInFold } from "../proactive/proactive-gate.ts";
import { isMuted } from "../proactive/proactive-mutes.ts";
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

const mayGetHelp = (
  plan: GoalPlan,
  helps: readonly GoalHelp[],
  now: DateTime.Utc
) => {
  const ofGoal = helpsOfGoal(helps, plan);
  const backOff = goalBackOffOf(ofGoal);
  return (
    plan.state === "active" &&
    backOff._tag !== "IgnoredAgain" &&
    !isInQuietWeek(backOff, now) &&
    !ofGoal.some(waitsForOwner)
  );
};

export const lookSourcesOf = Effect.fnUntraced(function* lookSourcesOf(
  services: OwnerMessageToolServices,
  eventId: string,
  timeZone: DateTime.TimeZone.Named
) {
  const now = yield* DateTime.now;
  const helps = yield* (yield* GoalHelps).all;
  const plans = (yield* services.goalPlans.list).filter((plan) =>
    mayGetHelp(plan, helps, now)
  );
  const mutes = yield* services.preferences.proactiveMutes;
  const openLoops = yield* services.notes.listOpenLoops({
    offset: 0,
    limit: openLoopsInFold,
  });
  return {
    plans,
    helps,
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
  } satisfies LookSources;
});
