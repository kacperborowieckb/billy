import { DateTime, Effect, Option } from "effect";

import type { GoalPlans } from "../goal-plan/goal-plans.ts";
import type { GoalHelps } from "../quiet-look/goal-helps.ts";
import type { SelfStartedKind } from "./goal-lesson-values.ts";
import { isStopped, lessonOfKind } from "./goal-lesson.ts";

interface LessonServices {
  readonly goalPlans: Pick<GoalPlans["Service"], "byId">;
  readonly goalHelps: Pick<GoalHelps["Service"], "all">;
}

export const lessonNowOf = Effect.fnUntraced(function* lessonNowOf(
  { goalPlans, goalHelps }: LessonServices,
  goalPlanId: string,
  kind: SelfStartedKind
) {
  const plan = yield* goalPlans.byId(goalPlanId);
  const helps = yield* goalHelps.all;
  const now = yield* DateTime.now;
  return Option.map(plan, (found) => lessonOfKind(found, kind, { helps, now }));
});

export const isKindOpen = (
  services: LessonServices,
  goalPlanId: string,
  kind: SelfStartedKind
) =>
  lessonNowOf(services, goalPlanId, kind).pipe(
    Effect.map(Option.exists((lesson) => !isStopped(lesson)))
  );
