import { changesToolName } from "../../src/receipt/changes-tool-names.ts";
import { cellsOf } from "../operation-table.ts";
import type { OperationTable } from "../operation-table.ts";

const everyOp = ["list", "undo"];

export const operationTable: OperationTable = {
  tool: changesToolName,
  goneToolNames: ["list_changes", "undo_receipt_item"],
  opsOfRuns: {
    ownerMessage: everyOp,
    forwardedMessage: everyOp,
    afterTap: everyOp,
  },
  calls: [
    { input: { op: "list" }, callClass: "Read", gate: cellsOf(() => "Run") },
    {
      input: { op: "list", offset: 10 },
      callClass: "Read",
      gate: cellsOf(() => "Run"),
    },
    {
      input: { op: "undo", itemId: "u1" },
      callClass: "Lasting",
      ownerTap: "UnlessInOwnerWords",
      gate: cellsOf((turn, mode, words) =>
        turn === "owner" && mode === "AskOwner" && words === "with owner words"
          ? "RunInOwnerWords"
          : "AskOwner"
      ),
    },
  ],
};
