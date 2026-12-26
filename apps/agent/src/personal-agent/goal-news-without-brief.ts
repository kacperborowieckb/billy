import { Effect, Option } from "effect";

import {
  goalPlanIdsInMessage,
  hasGoalNews,
  planGoalNews,
  recordGoalsShown,
} from "../goal-plan/brief-goals.ts";
import { Journal } from "../journal/journal.ts";
import { trustLevelOfParts } from "../notes/note.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { GoalHelps } from "../quiet-look/goal-helps.ts";
import { activeBriefScheduleId } from "../schedule/brief.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { Schedules } from "../schedule/schedules.ts";
import { goalSubjectOf } from "../wake-reason/wake-reason-values.ts";
import { WakeReasons } from "../wake-reason/wake-reasons.ts";
import { deliveryStateOf, mayHaveReachedOwner } from "./delivery.ts";
import {
  mayGoalMessageGo,
  rememberGoalMessage,
  sendGoalMessage,
} from "./goal-message.ts";
import type { FiredQuietLook } from "./goal-message.ts";
import { recordDeliveredProactiveMessage } from "./proactive-delivery.ts";

const linesComeFromCode = "";

const settleGoalNews = Effect.fnUntraced(function* settleGoalNews(
  fired: FiredQuietLook,
  schedule: Schedule
) {
  const { eventId } = fired.event;
  const helps = yield* GoalHelps;
  const reasons = yield* WakeReasons;
  if (!mayHaveReachedOwner(yield* deliveryStateOf(eventId))) {
    yield* helps.leaveForBrief(eventId);
    yield* reasons.endUnfinished(eventId, "failed");
    return;
  }
  yield* recordDeliveredProactiveMessage({
    eventId,
    responseWindowMillis: fired.behavior.proactiveResponseWindowMillis,
  });
  yield* recordGoalsShown(eventId);
  yield* rememberGoalMessage(fired, schedule, {
    text: linesComeFromCode,
    trustLevel: trustLevelOfParts(yield* helps.ofMessage(eventId)),
  });
  yield* reasons.end(
    eventId,
    (yield* goalPlanIdsInMessage(eventId)).map(goalSubjectOf),
    "help_ready"
  );
  yield* reasons.endUnfinished(eventId, "other_goal_chosen");
});

export const settleSentGoalNews = Effect.fnUntraced(
  function* settleSentGoalNews(fired: FiredQuietLook, schedule: Schedule) {
    if ((yield* deliveryStateOf(fired.event.eventId))._tag === "Unsent") {
      return false;
    }
    yield* settleGoalNews(fired, schedule);
    return true;
  }
);

const hasActiveBrief = Effect.gen(function* hasActiveBriefEffect() {
  return Option.isSome(
    yield* activeBriefScheduleId({
      schedules: yield* Schedules,
      journal: yield* Journal,
    })
  );
});

export const tellGoalNewsWithoutBrief = Effect.fnUntraced(
  function* tellGoalNewsWithoutBrief(
    fired: FiredQuietLook,
    schedule: Schedule
  ) {
    if ((yield* hasActiveBrief) || !(yield* mayGoalMessageGo(fired.behavior))) {
      return false;
    }
    const { goalPlanIds } = yield* (yield* OwnerPreferences).proactiveMutes;
    const news = yield* planGoalNews(fired.event.eventId, {
      exceptGoalPlanIds: goalPlanIds,
    });
    if (!hasGoalNews(news)) {
      return false;
    }
    yield* sendGoalMessage(fired, linesComeFromCode);
    yield* settleGoalNews(fired, schedule);
    return true;
  }
);
