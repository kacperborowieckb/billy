import { and, eq } from "drizzle-orm";
import { Effect, Option } from "effect";

import { lessonNowOf } from "../goal-lesson/open-help-kind.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import { inboxEvents } from "../personal-agent/storage-schema.ts";
import type { NewGoalHelp } from "../quiet-look/goal-help.ts";
import type { GoalHelps } from "../quiet-look/goal-helps.ts";

type LessonServices = Pick<
  OwnerMessageToolServices,
  "goalHelps" | "goalPlans" | "preferences"
>;

const mayGoNow = Effect.fnUntraced(function* mayGoNow(
  services: LessonServices,
  { goalPlanId, selfStartedKind, urgent }: NewGoalHelp
) {
  if (!urgent || selfStartedKind === undefined) {
    return false;
  }
  const { goalPlanIds } = yield* services.preferences.proactiveMutes;
  return (
    !goalPlanIds.includes(goalPlanId) &&
    Option.exists(
      yield* lessonNowOf(services, goalPlanId, selfStartedKind),
      ({ _tag }) => _tag === "OwnMessage"
    )
  );
});

export const ownMessageOfJob = Effect.fnUntraced(function* ownMessageOfJob(
  services: LessonServices,
  helps: readonly NewGoalHelp[]
) {
  for (const help of helps) {
    if (yield* mayGoNow(services, help)) {
      return Option.some(help);
    }
  }
  return Option.none<NewGoalHelp>();
});

const reopenLookEvent = (
  database: AgentStorage["Service"]["database"],
  lookEventId: string
) =>
  database
    .update(inboxEvents)
    .set({ state: "pending" })
    .where(
      and(eq(inboxEvents.eventId, lookEventId), eq(inboxEvents.state, "done"))
    )
    .returning({ eventId: inboxEvents.eventId })
    .pipe(Effect.map((rows) => rows.length > 0));

export const tellAfterLook = Effect.fnUntraced(function* tellAfterLook(
  database: AgentStorage["Service"]["database"],
  helps: Pick<GoalHelps["Service"], "tellIn">,
  { helpId, lookEventId }: { helpId: string; lookEventId: string }
) {
  if (yield* reopenLookEvent(database, lookEventId)) {
    yield* helps.tellIn(helpId, lookEventId);
  }
});
