import { describe, expect, it } from "vitest";

import { gateDecisionOf } from "../src/approval/tool-gate.ts";
import { labMapOf } from "../src/lab/lab-map.ts";
import type { AgentTool } from "../src/model-gateway/agent-tool.ts";
import {
  absentOperationMessage,
  foreignFieldsMessage,
} from "../src/model-gateway/joined-tool.ts";
import { toolOfInput } from "../src/model-gateway/tool-of-call.ts";
import { opsOfTools } from "../src/run-tools/ops-of-tools.ts";
import { isJoined } from "../src/run-tools/tool-declaration.ts";
import { everyTool } from "../src/run-tools/tools-of-run.ts";
import { everyToolSet } from "./every-tool-set.ts";
import { cellsOf, takesCall } from "./operation-table.ts";
import { operationTables } from "./operation-tables.ts";
import { shippedMapState } from "./shipped-map-state.ts";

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

const unknownWord = "word_of_a_test";

interface WrongCall {
  readonly tool: AgentTool;
  readonly input: Readonly<Record<string, string>>;
  readonly message: string;
}

const absentOpCallsOf = (
  tool: AgentTool,
  everyOp: readonly string[]
): readonly WrongCall[] =>
  [...everyOp, unknownWord]
    .filter((op) => !opsOf(tool).includes(op))
    .map((op) => ({
      tool,
      input: { op },
      message: absentOperationMessage({
        name: tool.joined?.name ?? "",
        operations: tool.joined?.operations ?? {},
      }),
    }));

const foreignFieldCallsOf = async (
  tool: AgentTool
): Promise<readonly WrongCall[]> => {
  const fieldsOfOps = await Promise.all(
    Object.entries(tool.joined?.operations ?? {}).map(
      async ([op, { inputJsonSchema }]) => {
        const { properties = {} } = await inputJsonSchema();
        return {
          op,
          fields: Object.keys(properties).filter((field) => field !== "op"),
        };
      }
    )
  );
  const everyField = [
    ...new Set([...fieldsOfOps.flatMap(({ fields }) => fields), unknownWord]),
  ];
  return fieldsOfOps.flatMap(({ op, fields }) =>
    everyField
      .filter((field) => !fields.includes(field))
      .map((field) => ({
        tool,
        input: { op, [field]: "a" },
        message: foreignFieldsMessage(
          { name: tool.joined?.name ?? "", op },
          [field],
          fields
        ),
      }))
  );
};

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

  it("refuses an Operation that the run does not have and a field of another Operation, and names what is possible", async () => {
    const toolSets = await everyToolSet();
    const everyOp = [...new Set(table.calls.map(({ input }) => input.op))];
    const wrongCalls = await Promise.all(
      Object.values(toolSets).flatMap((tools) => {
        const tool = tools[table.tool];
        return tool === undefined
          ? []
          : [absentOpCallsOf(tool, everyOp), foreignFieldCallsOf(tool)];
      })
    );

    expect(wrongCalls.flat()).not.toEqual([]);
    const refusals = await Promise.all(
      wrongCalls.flat().map(async ({ tool, input, message }) => ({
        message,
        validation: await tool.validateInput(input),
      }))
    );
    for (const { message, validation } of refusals) {
      expect(validation).toMatchObject({ success: false, error: { message } });
    }
  });

  it("names in the line of each Operation the fields that it takes", async () => {
    const { ownerMessage = {} } = await everyToolSet();
    const operations = Object.entries(
      ownerMessage[table.tool]?.joined?.operations ?? {}
    );

    const read = await Promise.all(
      operations.map(async ([op, { description, inputJsonSchema }]) => ({
        op,
        named: /^\{(?<fields>[^}]*)\}: /u.exec(description)?.groups?.["fields"],
        schema: await inputJsonSchema(),
      }))
    );

    expect(read.length).toBeGreaterThan(0);
    for (const { op, named, schema } of read) {
      const { op: _op, ...fields } = schema.properties ?? {};
      expect(
        (named?.match(/\w+\??/gu) ?? [])
          .filter((word) => !["and", "any", "of"].includes(word))
          .map((word) => word.replace("?", ""))
          .toSorted(),
        op
      ).toEqual(Object.keys(fields).toSorted());
      for (const field of (schema.required ?? []).filter(
        (name) => name !== "op"
      )) {
        expect(named, op).not.toContain(`${field}?`);
      }
    }
  });

  it("leaves no name of an old tool in a text that the model reads", async () => {
    const tasks = await labMapOf(shippedMapState);
    const texts = tasks.flatMap(({ calls }) =>
      calls.flatMap(({ system, tools }) => [
        system,
        ...tools.map(({ definition }) => JSON.stringify(definition)),
      ])
    );

    expect(
      table.goneToolNames.filter((name) =>
        texts.some((text) => new RegExp(`\\b${name}\\b`, "u").test(text))
      )
    ).toEqual([]);
  });
});
