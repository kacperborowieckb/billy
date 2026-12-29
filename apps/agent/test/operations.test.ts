import { describe, expect, it } from "vitest";

import { gateDecisionOf } from "../src/approval/tool-gate.ts";
import type { AgentTool } from "../src/model-gateway/agent-tool.ts";
import { toolOfInput } from "../src/model-gateway/tool-of-call.ts";
import { opsOfTools } from "../src/run-tools/ops-of-tools.ts";
import { isJoined } from "../src/run-tools/tool-declaration.ts";
import { everyTool } from "../src/run-tools/tools-of-run.ts";
import { everyToolSet } from "./every-tool-set.ts";
import { cellsOf, takesCall } from "./operation-table.ts";
import { operationTables } from "./operation-tables.ts";

const joinedDeclarations = everyTool.flatMap((declared) =>
  isJoined(declared) ? [declared] : []
);

const opsOf = (tool: AgentTool | undefined) =>
  Object.keys(tool?.joined?.operations ?? {});

const gateOf = (tool: AgentTool, input: unknown) =>
  cellsOf(
    (turn, approvalMode, words) =>
      gateDecisionOf({
        tool: toolOfInput(tool, input),
        input,
        readOutsideText: turn === "untrusted",
        readOwnOutsideText: turn === "untrusted",
        sourceConnections: turn === "untrusted" ? ["gmail"] : [],
        ownAccountsRead: [],
        isFoundUrl: () => false,
        approvalMode,
        ownerWords:
          words === "with owner words" ? "the Owner words" : undefined,
      })._tag
  );

describe("Each joined tool", () => {
  it("has a table with a call for each Operation", () => {
    expect(
      Object.fromEntries(
        operationTables.map(({ tool, calls }) => [
          tool,
          [...new Set(calls.map(({ input }) => input.op))].toSorted(),
        ])
      )
    ).toEqual(
      Object.fromEntries(
        joinedDeclarations.map(({ name, operations }) => [
          name,
          [...new Set(operations.map(({ op }) => op))].toSorted(),
        ])
      )
    );
  });

  it("has the names of its declared Operations in the names of stored calls", () => {
    for (const { name, operations } of joinedDeclarations) {
      expect([...(opsOfTools.get(name) ?? [])].toSorted(), name).toEqual(
        [...new Set(operations.map(({ op }) => op))].toSorted()
      );
    }
  });
});

describe.each(operationTables)("The tool $tool", (table) => {
  it("has in each run the Operations whose old tools the run had, and no old tool", async () => {
    const toolSets = await everyToolSet();

    expect(
      Object.fromEntries(
        Object.entries(toolSets).map(([kind, tools]) => [
          kind,
          opsOf(tools[table.tool]).toSorted(),
        ])
      )
    ).toEqual(
      Object.fromEntries(
        Object.keys(toolSets).map((kind) => [
          kind,
          (table.opsOfRuns[kind] ?? []).toSorted(),
        ])
      )
    );
    expect(
      Object.values(toolSets).flatMap((tools) =>
        table.goneToolNames.filter((name) => Object.hasOwn(tools, name))
      )
    ).toEqual([]);
  });

  it("keeps the call class, the Owner tap, and the gate decision of each old tool", async () => {
    for (const [kind, tools] of Object.entries(await everyToolSet())) {
      const tool = tools[table.tool];
      if (tool === undefined) {
        continue;
      }
      for (const {
        input,
        callClass,
        ownerTap,
        reversal,
        storesInverseWithoutDeclaringIt = false,
        gate,
      } of table.calls) {
        if (!takesCall(tool, input)) {
          continue;
        }
        const where = `${JSON.stringify(input)} in ${kind}`;
        expect(tool.callClassOf(input), where).toBe(callClass);
        expect(tool.ownerTapOf(input), where).toBe(ownerTap);
        expect(tool.isUndoable(input), where).toBe(
          reversal !== undefined && !storesInverseWithoutDeclaringIt
        );
        expect(gateOf(tool, input), where).toEqual(gate);
      }
    }
  });
});
