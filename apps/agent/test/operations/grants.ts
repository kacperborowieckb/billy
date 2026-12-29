import { grantsToolName } from "../../src/approval/grants-tool-names.ts";
import { cellsOf } from "../operation-table.ts";
import type { OperationTable } from "../operation-table.ts";

const everyOp = ["list", "ask"];

export const operationTable: OperationTable = {
  tool: grantsToolName,
  goneToolNames: ["list_grants", "ask_for_grant"],
  opsOfRuns: {
    ownerMessage: everyOp,
    forwardedMessage: everyOp,
    afterTap: everyOp,
  },
  calls: [
    { input: { op: "list" }, callClass: "Read", gate: cellsOf(() => "Run") },
    {
      input: { op: "ask", connection: "a", tool: "b", bounds: {} },
      callClass: "AlwaysAsk",
      ownerTap: "BeforeEveryRun",
      gate: cellsOf(() => "AskOwner"),
    },
  ],
};
