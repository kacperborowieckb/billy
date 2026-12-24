import type { JSONValue } from "ai";

import { quoted } from "../approval/approval-summary.ts";
import { helpKindWords } from "../goal-lesson/help-kind-words.ts";
import { helpRuleOf } from "../goal-lesson/help-rule.ts";
import { spokenChange, spokenNameOf } from "../receipt/spoken-change.ts";
import type { SpokenChange } from "../receipt/spoken-change.ts";
import type { TargetLabel } from "../receipt/target-label.ts";
import { sameTarget, targetTitle } from "../receipt/target-label.ts";
import type { GoalPlanTarget } from "./goal-plan-target.ts";
import type { GoalPlanChange } from "./goal-plan-values.ts";
import type { GoalPlanContent } from "./goal-plan.ts";

const summaryWords = {
  changed: "Change",
  paused: "Pause",
  continued: "Continue",
  reached: "End as reached",
  stopped: "End",
  put_back: "Put back",
  noted: "Update",
} as const satisfies Record<GoalPlanChange, string>;

const helpRuleLinesOf = (
  helpRules: GoalPlanContent["helpRules"] = []
): readonly (readonly [string, string])[] =>
  helpRules.map(({ kind, rule }) => [
    helpKindWords[kind],
    rule === "stopped" ? "stopped" : "starts again",
  ]);

const changedLinesOf = ({
  goal,
  why,
  doneWhen,
  nextStep,
  billyCan,
  webSearch,
  helpRules,
}: Partial<GoalPlanContent>) =>
  [
    ["Goal", goal],
    ["Why", why],
    ["Done when", doneWhen],
    ["Next step", nextStep],
    ["Billy can", billyCan],
    ["Web search", webSearch],
    ...helpRuleLinesOf(helpRules),
  ].flatMap(([label, text]) =>
    text === undefined ? [] : [`${label}: ${quoted(text)}`]
  );

const changedHelpRulesOf = ({
  plan,
  content,
}: Extract<GoalPlanTarget, { readonly op: "edit" }>) => ({
  helpRules: (content.helpRules ?? []).filter(
    ({ kind, at }) => helpRuleOf(plan.helpRules, kind)?.at !== at
  ),
});

export const approvalSummaryOf = (target: GoalPlanTarget) => {
  switch (target.op) {
    case "list": {
      return "List the Goal Plans";
    }
    case "start": {
      return [
        "Start a Goal Plan",
        ...changedLinesOf({ goal: target.goal, ...target.notes }),
      ].join("\n");
    }
    case "edit": {
      return [
        `${summaryWords[target.change]} the Goal Plan ${targetTitle(target.plan.goal)}`,
        ...changedLinesOf({
          ...target.content,
          ...changedHelpRulesOf(target),
        }),
      ].join("\n");
    }
    default: {
      return target satisfies never;
    }
  }
};

const spokenVerbs = {
  changed: "change",
  paused: "pause",
  continued: "resume",
  reached: "stop",
  stopped: "stop",
  put_back: "change",
  noted: "change",
} as const satisfies Record<GoalPlanChange, SpokenChange["verb"]>;

export const targetLabelOf = (target: GoalPlanTarget): TargetLabel => {
  if (target.op === "list") {
    return {};
  }
  return target.op === "start"
    ? {
        ran: `Goal Plan ${targetTitle(target.goal)}`,
        notRun: "new Goal Plan",
        spoken: {
          ran: spokenChange(
            "start",
            `a plan for your goal ${targetTitle(target.goal)}`,
            [spokenNameOf(target.goal)]
          ),
        },
      }
    : sameTarget(
        `change to Goal Plan ${targetTitle(target.plan.goal)}`,
        spokenChange(
          spokenVerbs[target.change],
          `the plan for your goal ${targetTitle(target.plan.goal)}`,
          [spokenNameOf(target.plan.goal)]
        )
      );
};

export const targetStateOf = (target: GoalPlanTarget): JSONValue | undefined =>
  target.op === "edit"
    ? { goalPlanId: target.plan.goalPlanId, version: target.plan.version }
    : undefined;
