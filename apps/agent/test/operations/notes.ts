import { notesToolName } from "../../src/notes/notes-tool-names.ts";
import { cellsOf } from "../operation-table.ts";
import type { OperationCall, OperationTable } from "../operation-table.ts";

const read = (input: OperationCall["input"]): OperationCall => ({
  input,
  callClass: "Read",
  gate: cellsOf(() => "Run"),
});

const change = (
  input: OperationCall["input"],
  reversal: NonNullable<OperationCall["reversal"]>
): OperationCall => ({
  input,
  callClass: "Undoable",
  reversal,
  gate: cellsOf(() => "RunUndoableChange"),
});

const everyOp = [
  "search",
  "open_loops",
  "linked",
  "add",
  "change",
  "close_loop",
];
const reads = ["search", "open_loops", "linked"];
const opsOfAJob = [...reads, "add", "close_loop"];

export const operationTable: OperationTable = {
  tool: notesToolName,
  goneToolNames: [
    "search_notes",
    "list_open_loops",
    "list_linked_notes",
    "capture_note",
    "update_note",
    "close_open_loop",
  ],
  opsOfRuns: {
    ownerMessage: everyOp,
    forwardedMessage: everyOp,
    afterTap: everyOp,
    scheduledTask: reads,
    trigger: reads,
    followUp: [...reads, "close_loop"],
    quietLook: reads,
    quietLookWithoutWeb: reads,
    job: opsOfAJob,
    ownJob: opsOfAJob,
    goalResearch: opsOfAJob,
    goalFormErrand: opsOfAJob,
    goalDraft: opsOfAJob,
  },
  calls: [
    read({ op: "search", query: "a" }),
    read({ op: "open_loops" }),
    read({ op: "linked", noteId: "a" }),
    change({ op: "add", text: "a" }, "RemoveNote"),
    change({ op: "add", text: "a", linkedNoteIds: ["b"] }, "RemoveNote"),
    change({ op: "change", noteId: "a", text: "b" }, "RestoreNote"),
    change(
      { op: "close_loop", noteIds: ["a"], reason: "done" },
      "ReopenOpenLoop"
    ),
    {
      ...change(
        { op: "close_loop", noteIds: ["a", "b"], reason: "done" },
        "ReopenOpenLoop"
      ),
      gate: cellsOf((_turn, mode, words) => {
        if (words === "with owner words") {
          return "RunUndoableChange";
        }
        return mode === "Unavailable" ? "Deny" : "AskOwner";
      }),
    },
  ],
};
