import { operationKeyOf, operationText } from "../run-tools/operation-names.ts";

export const goalsToolName = "goals";

export const noPlannedJobText = "none";

export const goalPlanChangeOps = [
  "start",
  "change",
  "pause",
  "continue",
  "end",
] as const;

export const plannedJobOps = ["plan_job", "change_job", "stop_job"] as const;

export const goalOps = [
  "list",
  ...goalPlanChangeOps,
  ...plannedJobOps,
] as const;

export type GoalPlanChangeOp = (typeof goalPlanChangeOps)[number];

export type PlannedJobOp = (typeof plannedJobOps)[number];

export type GoalOp = (typeof goalOps)[number];

export const goalsWith = (op: GoalOp) => operationText(goalsToolName, op);

export const goalsOperationKey = <Op extends GoalOp>(op: Op) =>
  operationKeyOf(goalsToolName, op);
