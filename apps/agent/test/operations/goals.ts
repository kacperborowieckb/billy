import {
  goalOps,
  goalsToolName,
} from "../../src/goal-plan/goals-tool-names.ts";
import type { GoalPlanChangeOp } from "../../src/goal-plan/goals-tool-names.ts";
import { cellsOf, checksOwnerWords } from "../operation-table.ts";
import type { OperationCall, OperationTable } from "../operation-table.ts";

const planChange = (op: GoalPlanChangeOp): OperationCall => ({
  input: { op, goalPlanId: "a" },
  callClass: "Undoable",
  reversal: "RestoreGoalPlan",
  gate: checksOwnerWords,
});

const jobChange = (input: OperationCall["input"]): OperationCall => ({
  input,
  callClass: "Undoable",
  reversal: "RestorePlannedJob",
  gate: cellsOf(() => "RunUndoableChange"),
});

const jobTextChange = (input: OperationCall["input"]): OperationCall => ({
  ...jobChange(input),
  gate: cellsOf((turn, mode, words) => {
    if (turn === "owner") {
      return "RunUndoableChange";
    }
    return checksOwnerWords[`${turn} ${mode} ${words}`];
  }),
});

const everyOp = [...goalOps];

export const operationTable: OperationTable = {
  tool: goalsToolName,
  goneToolNames: ["goal_plan", "planned_jobs"],
  opsOfRuns: {
    ownerMessage: everyOp,
    forwardedMessage: everyOp,
    afterTap: everyOp,
  },
  calls: [
    { input: { op: "list" }, callClass: "Read", gate: cellsOf(() => "Run") },
    { ...planChange("start"), input: { op: "start", goal: "a" } },
    planChange("change"),
    planChange("pause"),
    planChange("continue"),
    planChange("end"),
    jobTextChange({
      op: "plan_job",
      goalPlanId: "a",
      task: "b",
      help: "research",
      localDueTime: "2026-01-01T09:00",
      reason: "c",
      privateWords: [],
    }),
    jobTextChange({ op: "change_job", goalPlanId: "a", task: "b" }),
    jobChange({ op: "change_job", goalPlanId: "a" }),
    jobChange({ op: "stop_job", goalPlanId: "a" }),
  ],
};
