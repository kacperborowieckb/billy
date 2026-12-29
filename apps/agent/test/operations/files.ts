import { filesToolName } from "../../src/file/file-tool-names.ts";
import { cellsOf } from "../operation-table.ts";
import type { OperationCall, OperationTable } from "../operation-table.ts";

const read = (input: OperationCall["input"]): OperationCall => ({
  input,
  callClass: "Read",
  gate: cellsOf(() => "Run"),
});

const reads = ["find", "read"];
const everyOp = [...reads, "read_pages", "save"];

export const operationTable: OperationTable = {
  tool: filesToolName,
  goneToolNames: [
    "find_files",
    "read_file",
    "read_file_pages",
    "save_job_file",
  ],
  opsOfRuns: {
    ownerMessage: reads,
    forwardedMessage: reads,
    afterTap: reads,
    scheduledTask: reads,
    trigger: reads,
    followUp: reads,
    job: everyOp,
    ownJob: everyOp,
    goalResearch: everyOp,
    goalFormErrand: everyOp,
    goalDraft: everyOp,
  },
  calls: [
    read({ op: "find" }),
    read({ op: "read", fileId: "a" }),
    read({ op: "read_pages", fileId: "a", firstPage: 1, lastPage: 2 }),
    read({ op: "save", text: "a" }),
  ],
};
