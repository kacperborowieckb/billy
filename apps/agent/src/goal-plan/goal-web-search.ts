import { goalWebSearchAnswers } from "./goal-plan-values.ts";
import type { GoalWebSearchRule } from "./goal-plan-values.ts";
import type { GoalPlanContent } from "./goal-plan.ts";

const isAnswer = (rule: GoalWebSearchRule | undefined) =>
  goalWebSearchAnswers.some((answer) => answer === rule);

export const mayBeAskedForWebSearch = (rule: GoalWebSearchRule | undefined) =>
  rule === undefined || rule === "ask_first";

export const mayUseWebSearch = (rule: GoalWebSearchRule | undefined) =>
  rule === "open" || rule === "allowed";

export const mayNotUseWebSearch = (rule: GoalWebSearchRule | undefined) =>
  rule !== undefined && !mayUseWebSearch(rule);

export const webSearchAfterEdit = (
  before: GoalPlanContent,
  content: Partial<GoalPlanContent>
): GoalWebSearchRule | undefined => {
  const goalChanged =
    content.goal !== undefined && content.goal !== before.goal;
  return goalChanged
    ? content.webSearch
    : (content.webSearch ?? before.webSearch);
};

export const webSearchAfterPutBack = (
  before: GoalPlanContent,
  earlier: GoalPlanContent
): GoalWebSearchRule | undefined => {
  if (before.goal !== earlier.goal) {
    return earlier.webSearch;
  }
  if (!isAnswer(before.webSearch)) {
    return before.webSearch;
  }
  return mayBeAskedForWebSearch(earlier.webSearch)
    ? "asked"
    : earlier.webSearch;
};
