import { operationKeyOf, operationText } from "../run-tools/operation-names.ts";

export const workLogToolName = "work_log";

export const workLogOps = ["list", "correct", "delete", "read", "add"] as const;

export type WorkLogOp = (typeof workLogOps)[number];

export const workLogWith = (op: WorkLogOp) =>
  operationText(workLogToolName, op);

export const workLogOperationKey = <Op extends WorkLogOp>(op: Op) =>
  operationKeyOf(workLogToolName, op);
