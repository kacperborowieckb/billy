import { Option, Schema } from "effect";

import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import { targetTitle } from "../receipt/target-label.ts";
import { changeResultOfRun } from "../receipt/tool-change.ts";
import type { ChangeResult, SavedItem } from "../receipt/tool-change.ts";
import type { GoalPlanChange } from "./goal-plan-values.ts";
import type { GoalPlan } from "./goal-plan.ts";

const SavedOutput = Schema.Struct({
  saved: Schema.Struct({ ownerLine: Schema.String, savedAs: Schema.String }),
});

const decodeSavedOutput = Schema.decodeUnknownOption(SavedOutput);

export const savedItemsOf = (output: unknown): readonly SavedItem[] =>
  Option.toArray(decodeSavedOutput(output)).map(({ saved }) => saved);

export const changeResultOf = (output: unknown): ChangeResult =>
  Option.isSome(decodeSavedOutput(output))
    ? "listed_as_saved"
    : changeResultOfRun(output);

const changeWords = {
  started: "Goal Plan started",
  changed: "Goal Plan changed",
  paused: "Goal Plan paused",
  continued: "Goal Plan continued",
  reached: "Goal reached, plan ended",
  stopped: "Goal Plan ended",
  put_back: "Goal Plan put back",
  noted: "Goal Plan updated",
} as const satisfies Record<GoalPlanChange | "started", string>;

export const planSavedOf = (
  { ownerApproval }: Pick<WorkCall, "ownerApproval">,
  { goalPlanId, goal }: GoalPlan,
  change: keyof typeof changeWords
) =>
  ownerApproval === undefined
    ? {
        saved: {
          ownerLine: `${changeWords[change]}: ${targetTitle(goal)}`,
          savedAs: `Goal Plan ${goalPlanId}`,
        },
      }
    : {};
