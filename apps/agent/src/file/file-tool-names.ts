import { operationKeyOf, operationText } from "../run-tools/operation-names.ts";

export const filesToolName = "files";

export const fileOps = [
  "find",
  "read",
  "read_pages",
  "save",
  "send_original",
] as const;

export type FileOp = (typeof fileOps)[number];

export const filesWith = (op: FileOp) => operationText(filesToolName, op);

export const filesOperationKey = <Op extends FileOp>(op: Op) =>
  operationKeyOf(filesToolName, op);
