import { operationKeyOf, operationText } from "../run-tools/operation-names.ts";

export const connectionsToolName = "connections";

export const connectionOps = ["connect", "disconnect"] as const;

export type ConnectionOp = (typeof connectionOps)[number];

export const connectionsWith = (op: ConnectionOp) =>
  operationText(connectionsToolName, op);

export const connectionsOperationKey = <Op extends ConnectionOp>(op: Op) =>
  operationKeyOf(connectionsToolName, op);
