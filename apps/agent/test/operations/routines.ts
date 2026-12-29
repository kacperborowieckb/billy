import {
  routineChangeOps,
  routineOps,
  routineReadOps,
  routinesToolName,
} from "../../src/routine/routine-tool-names.ts";
import type {
  RoutineChangeOp,
  RoutineReadOp,
} from "../../src/routine/routine-tool-names.ts";
import { cellsOf, checksOwnerWords } from "../operation-table.ts";
import type { OperationCall, OperationTable } from "../operation-table.ts";

const read = (op: RoutineReadOp): OperationCall => ({
  input: { op },
  callClass: "Read",
  gate: cellsOf(() => "Run"),
});

const entriesOf = (count: number) =>
  Array.from({ length: count }, () => ({ routineId: "a", values: {} }));

const log = (entries: number): OperationCall => ({
  input: { op: "log", entries: entriesOf(entries) },
  callClass: "Undoable",
  reversal: "RestoreEntries",
  gate: cellsOf(() => "RunUndoableChange"),
});

const withOwnerWords = (
  op: RoutineChangeOp,
  reversal: NonNullable<OperationCall["reversal"]>
): OperationCall => ({
  input: { op },
  callClass: "Undoable",
  reversal,
  storesInverseWithoutDeclaringIt: true,
  gate: checksOwnerWords,
});

const withTap = (op: RoutineChangeOp): OperationCall => ({
  input: { op },
  callClass: "Undoable",
  ownerTap: "BeforeEveryRun",
  reversal: "RestoreEntries",
  storesInverseWithoutDeclaringIt: true,
  gate: cellsOf(() => "AskOwner"),
});

const readOps = [...routineReadOps];
const everyOp = [...routineOps];
const draftOps = routineChangeOps.filter((op) => op === "log");

export const operationTable: OperationTable = {
  tool: routinesToolName,
  goneToolNames: ["change_routine"],
  opsOfRuns: {
    ownerMessage: everyOp,
    forwardedMessage: everyOp,
    afterTap: everyOp,
    scheduledTask: readOps,
    trigger: readOps,
    coaching: readOps,
    job: draftOps,
    ownJob: draftOps,
    goalResearch: draftOps,
    goalFormErrand: draftOps,
    goalDraft: draftOps,
  },
  calls: [
    read("list"),
    read("describe"),
    read("entries"),
    read("query"),
    read("cannot_compute"),
    {
      input: { op: "set_up", name: "a" },
      callClass: "Undoable",
      reversal: "DeleteRoutine",
      gate: checksOwnerWords,
    },
    log(1),
    log(2),
    withOwnerWords("correct", "RestoreEntries"),
    withTap("delete_entry"),
    withTap("confirm"),
    withOwnerWords("change", "RestoreRoutine"),
    withOwnerWords("pause", "RestoreRoutine"),
    withOwnerWords("hold", "RestoreRoutine"),
    withOwnerWords("resume", "RestoreRoutine"),
    withOwnerWords("coaching", "RestoreCoaching"),
  ],
};
