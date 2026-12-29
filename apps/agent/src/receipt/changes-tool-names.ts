import { operationKeyOf, operationText } from "../run-tools/operation-names.ts";

export const changesToolName = "changes";

export const changeOps = ["list", "undo"] as const;

export type ChangeOp = (typeof changeOps)[number];

export const changesWith = (op: ChangeOp) => operationText(changesToolName, op);

export const changesOperationKey = <Op extends ChangeOp>(op: Op) =>
  operationKeyOf(changesToolName, op);
