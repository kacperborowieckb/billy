import { backgroundJobsToolName } from "../../src/background-job/background-jobs-tool-names.ts";
import { cellsOf } from "../operation-table.ts";
import type { OperationCall, OperationTable } from "../operation-table.ts";

const read = (input: OperationCall["input"]): OperationCall => ({
  input,
  callClass: "Read",
  gate: cellsOf(() => "Run"),
});

const stop = (input: OperationCall["input"]): OperationCall => ({
  input,
  callClass: "Lasting",
  ownerTap: "UnlessInOwnerWords",
  gate: cellsOf((turn, mode, words) => {
    if (mode !== "AskOwner" || words === "with no owner words") {
      return "Deny";
    }
    return turn === "owner" ? "RunInOwnerWords" : "AskOwner";
  }),
});

const everyOp = ["list", "message", "stop", "show_screen"];

export const operationTable: OperationTable = {
  tool: backgroundJobsToolName,
  goneToolNames: [
    "list_background_jobs",
    "message_background_job",
    "stop_background_job",
    "show_current_screen",
  ],
  opsOfRuns: {
    ownerMessage: everyOp,
    forwardedMessage: everyOp,
    afterTap: ["stop"],
  },
  calls: [
    read({ op: "list" }),
    read({ op: "message", withMessageBefore: false }),
    stop({ op: "stop" }),
    stop({ op: "stop", jobId: "a" }),
    read({ op: "show_screen" }),
  ],
};
