import { operationKeyOf, operationText } from "../run-tools/operation-names.ts";

export const routinesToolName = "routines";

export const routineReadOps = [
  "list",
  "describe",
  "entries",
  "query",
  "cannot_compute",
] as const;

export const routineChangeOps = [
  "set_up",
  "log",
  "correct",
  "delete_entry",
  "confirm",
  "change",
  "pause",
  "hold",
  "resume",
  "coaching",
] as const;

export const routineOps = [...routineReadOps, ...routineChangeOps] as const;

export type RoutineReadOp = (typeof routineReadOps)[number];

export type RoutineChangeOp = (typeof routineChangeOps)[number];

export type RoutineOp = (typeof routineOps)[number];

export const routinesWith = (op: RoutineOp) =>
  operationText(routinesToolName, op);

export const routinesOperationKey = <Op extends RoutineOp>(op: Op) =>
  operationKeyOf(routinesToolName, op);

export const answerCheckInToolName = "answer_check_in";

export const snoozeCheckInToolName = "snooze_check_in";
