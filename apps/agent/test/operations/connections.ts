import { connectionsToolName } from "../../src/mcp/connections-tool-names.ts";
import { cellsOf } from "../operation-table.ts";
import type { OperationTable } from "../operation-table.ts";

const everyOp = ["connect", "disconnect"];

export const operationTable: OperationTable = {
  tool: connectionsToolName,
  goneToolNames: ["connect_mcp_server", "disconnect_mcp_connection"],
  opsOfRuns: {
    ownerMessage: everyOp,
    forwardedMessage: everyOp,
    afterTap: everyOp,
  },
  calls: [
    {
      input: { op: "connect", connection: "a" },
      callClass: "AlwaysAsk",
      ownerTap: "InTheRun",
      gate: cellsOf(() => "Run"),
    },
    {
      input: { op: "disconnect", connection: "a" },
      callClass: "AlwaysAsk",
      ownerTap: "BeforeEveryRun",
      gate: cellsOf(() => "AskOwner"),
    },
  ],
};
