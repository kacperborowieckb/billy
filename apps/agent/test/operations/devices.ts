import { devicesToolName } from "../../src/pairing/devices-tool-names.ts";
import { cellsOf } from "../operation-table.ts";
import type { OperationTable } from "../operation-table.ts";

const everyOp = ["connect", "show"];

export const operationTable: OperationTable = {
  tool: devicesToolName,
  goneToolNames: ["connect_phone", "show_devices"],
  opsOfRuns: {
    ownerMessage: everyOp,
    forwardedMessage: everyOp,
    afterTap: everyOp,
  },
  calls: everyOp.map((op) => ({
    input: { op },
    callClass: "Read",
    gate: cellsOf(() => "Run"),
  })),
};
