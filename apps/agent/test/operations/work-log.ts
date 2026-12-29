import { workLogToolName } from "../../src/work-log/work-log-tool-names.ts";
import { cellsOf } from "../operation-table.ts";
import type { OperationCall, OperationTable } from "../operation-table.ts";

const read = (input: OperationCall["input"]): OperationCall => ({
  input,
  callClass: "Read",
  gate: cellsOf(() => "Run"),
});

const change = (input: OperationCall["input"]): OperationCall => ({
  input,
  callClass: "Undoable",
  reversal: "RestoreWorkLogEntries",
  gate: cellsOf(() => "RunUndoableChange"),
});

const opsOfTheChat = ["list", "correct", "delete"];
const opsOfARunWithAWorkLog = ["read", "add"];

export const operationTable: OperationTable = {
  tool: workLogToolName,
  goneToolNames: ["read_work_log", "log_work"],
  opsOfRuns: {
    ownerMessage: opsOfTheChat,
    forwardedMessage: opsOfTheChat,
    scheduledTask: opsOfARunWithAWorkLog,
    trigger: opsOfARunWithAWorkLog,
    ownJob: opsOfARunWithAWorkLog,
    goalResearch: opsOfARunWithAWorkLog,
    goalFormErrand: opsOfARunWithAWorkLog,
    goalDraft: opsOfARunWithAWorkLog,
  },
  calls: [
    read({ op: "list" }),
    change({ op: "correct", entryId: "a", text: "b" }),
    change({ op: "delete", entryIds: ["a"] }),
    change({ op: "delete", entryIds: ["a", "a"] }),
    {
      ...change({ op: "delete", entryIds: ["a", "b"] }),
      gate: cellsOf((_turn, mode, words) => {
        if (words === "with owner words") {
          return "RunUndoableChange";
        }
        return mode === "Unavailable" ? "Deny" : "AskOwner";
      }),
    },
    read({ op: "read" }),
    read({ op: "add", entries: [{ kind: "done", text: "a" }] }),
  ],
};
