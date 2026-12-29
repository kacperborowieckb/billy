import { operationKeyOf, operationText } from "../run-tools/operation-names.ts";

export const backgroundJobsToolName = "background_jobs";

export const backgroundJobOps = [
  "list",
  "message",
  "stop",
  "show_screen",
] as const;

export type BackgroundJobOp = (typeof backgroundJobOps)[number];

export const backgroundJobsWith = (op: BackgroundJobOp) =>
  operationText(backgroundJobsToolName, op);

export const backgroundJobsOperationKey = <Op extends BackgroundJobOp>(
  op: Op
) => operationKeyOf(backgroundJobsToolName, op);
