import { eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import type { JobStartContext } from "../background-job/job-start-context.ts";
import { isStopped, lessonOfKind } from "../goal-lesson/goal-lesson.ts";
import { toGoalPlan } from "../goal-plan/goal-plan-row.ts";
import { goalPlans } from "../goal-plan/goal-plan-schema.ts";
import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import { mayUseWebSearch } from "../goal-plan/goal-web-search.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { goalHelpOfRow } from "../quiet-look/goal-help.ts";
import { goalHelps } from "../quiet-look/quiet-look-schema.ts";

type Database = AgentStorage["Service"]["database"];

export const mayBillyWorkOn = ({
  state,
  webSearch,
}: Pick<GoalPlan, "state" | "webSearch">) =>
  state === "active" && mayUseWebSearch(webSearch);

export const isGoalWorkLive = Effect.fnUntraced(function* isGoalWorkLive(
  database: Database,
  goalPlanId: string,
  startContext: Option.Option<JobStartContext>
) {
  const start = Option.getOrUndefined(startContext);
  const [row] = yield* database
    .select()
    .from(goalPlans)
    .where(eq(goalPlans.goalPlanId, goalPlanId));
  if (start?.goalWork === undefined || row === undefined) {
    return false;
  }
  const { kind, doneWhen } = start.goalWork;
  const plan = toGoalPlan(row);
  if (
    !mayBillyWorkOn(plan) ||
    plan.goal !== start.goal ||
    plan.doneWhen !== doneWhen
  ) {
    return false;
  }
  const helps = yield* database
    .select()
    .from(goalHelps)
    .where(eq(goalHelps.goalPlanId, goalPlanId));
  const now = yield* DateTime.now;
  return !isStopped(
    lessonOfKind(plan, kind, { helps: helps.map(goalHelpOfRow), now })
  );
});
