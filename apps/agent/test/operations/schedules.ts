import { schedulesToolName } from "../../src/schedule/schedules-tool-names.ts";
import { cellsOf } from "../operation-table.ts";
import type { OperationCall, OperationTable } from "../operation-table.ts";

const dueTime = { localDueTime: "2099-01-01T09:00" };
const sendText = { _tag: "SendText", text: "a" };
const runPrompt = { _tag: "RunPrompt", prompt: "a" };

const undoable = (
  input: OperationCall["input"],
  reversal: NonNullable<OperationCall["reversal"]>,
  decision: ReturnType<Parameters<typeof cellsOf>[0]> = "RunUndoableChange"
): OperationCall => ({
  input,
  callClass: "Undoable",
  reversal,
  gate: cellsOf(() => decision),
});

const everyOp = ["list", "set", "change", "cancel"];

export const operationTable: OperationTable = {
  tool: schedulesToolName,
  goneToolNames: [
    "list_schedules",
    "set_schedule",
    "change_schedule",
    "cancel_schedule",
  ],
  opsOfRuns: {
    ownerMessage: everyOp,
    forwardedMessage: everyOp,
    afterTap: everyOp,
    scheduledTask: ["list"],
    trigger: ["list"],
    followUp: ["list", "set"],
    job: ["set"],
    ownJob: ["set"],
    goalResearch: ["set"],
    goalFormErrand: ["set"],
    goalDraft: ["set"],
  },
  calls: [
    { input: { op: "list" }, callClass: "Read", gate: cellsOf(() => "Run") },
    undoable({ op: "set", action: sendText, ...dueTime }, "CancelSchedule"),
    undoable(
      { op: "set", action: sendText, ...dueTime, openLoopIds: ["a"] },
      "CancelSchedule"
    ),
    undoable(
      { op: "set", action: runPrompt, ...dueTime },
      "CancelSchedule",
      "Deny"
    ),
    undoable(
      { op: "set", action: runPrompt, ...dueTime, openLoopIds: ["a"] },
      "CancelSchedule",
      "RunFollowUp"
    ),
    undoable(
      {
        op: "set",
        action: runPrompt,
        ...dueTime,
        openLoopIds: ["a"],
        focus: "b",
      },
      "CancelSchedule",
      "RunFollowUp"
    ),
    undoable(
      {
        op: "set",
        action: runPrompt,
        ...dueTime,
        openLoopIds: ["a"],
        ownerAskedForSchedule: true,
      },
      "CancelSchedule",
      "Deny"
    ),
    undoable(
      { op: "change", scheduleId: "a", ...dueTime },
      "RestoreScheduleEdit"
    ),
    undoable(
      { op: "change", scheduleId: "a", action: sendText },
      "RestoreScheduleEdit"
    ),
    undoable(
      { op: "change", scheduleId: "a", action: runPrompt },
      "RestoreScheduleEdit",
      "Deny"
    ),
    undoable({ op: "cancel", scheduleId: "a" }, "RestoreSchedule"),
    undoable({ op: "cancel", scheduleIds: ["a"] }, "RestoreSchedule"),
    {
      ...undoable({ op: "cancel", scheduleIds: ["a", "b"] }, "RestoreSchedule"),
      gate: cellsOf((_turn, mode, words) => {
        if (words === "with owner words") {
          return "RunUndoableChange";
        }
        return mode === "Unavailable" ? "Deny" : "AskOwner";
      }),
    },
  ],
};
