import { operationKeyOf, operationText } from "../run-tools/operation-names.ts";

export const notesToolName = "notes";

export const noteOps = [
  "search",
  "open_loops",
  "linked",
  "add",
  "change",
  "close_loop",
] as const;

export type NoteOp = (typeof noteOps)[number];

export const notesWith = (op: NoteOp) => operationText(notesToolName, op);

export const notesOperationKey = <Op extends NoteOp>(op: Op) =>
  operationKeyOf(notesToolName, op);
