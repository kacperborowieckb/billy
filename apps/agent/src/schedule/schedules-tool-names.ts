import { operationKeyOf, operationText } from "../run-tools/operation-names.ts";

export const schedulesToolName = "schedules";

export const scheduleOps = ["list", "set", "change", "cancel"] as const;

export type ScheduleOp = (typeof scheduleOps)[number];

export const schedulesWith = (op: ScheduleOp) =>
  operationText(schedulesToolName, op);

export const schedulesOperationKey = <Op extends ScheduleOp>(op: Op) =>
  operationKeyOf(schedulesToolName, op);
