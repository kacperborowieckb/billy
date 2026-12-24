import { Effect, Option } from "effect";

import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import { decodeTopicAnswer } from "./look-answer.ts";
import { topicInstructions } from "./look-instructions.ts";
import { askWithoutTools } from "./look-model.ts";
import type { QuietLookRun } from "./look-model.ts";

export const webSearchRuleOf = Effect.fnUntraced(function* webSearchRuleOf(
  run: QuietLookRun,
  { goalPlans }: Pick<OwnerMessageToolServices, "goalPlans">,
  plan: GoalPlan
) {
  if (plan.webSearch !== undefined) {
    return plan.webSearch;
  }
  const answer = yield* askWithoutTools(run, topicInstructions, plan.goal).pipe(
    Effect.flatMap((text) => Effect.option(decodeTopicAnswer(text)))
  );
  if (Option.isNone(answer)) {
    return;
  }
  const rule = answer.value.topic === "other" ? "open" : "ask_first";
  yield* goalPlans.recordWebSearchRule(plan, rule);
  return rule;
});
