import { operationKeyOf, operationText } from "../run-tools/operation-names.ts";

export const grantsToolName = "grants";

export const grantOps = ["list", "ask"] as const;

export type GrantOp = (typeof grantOps)[number];

export const grantsWith = (op: GrantOp) => operationText(grantsToolName, op);

export const grantsOperationKey = <Op extends GrantOp>(op: Op) =>
  operationKeyOf(grantsToolName, op);
