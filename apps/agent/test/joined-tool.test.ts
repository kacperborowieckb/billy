import { Effect, Schema } from "effect";
import { describe, expect, it, vi } from "vitest";

import { labMapOf } from "../src/lab/lab-map.ts";
import {
  agentTool,
  effectInputSchema,
} from "../src/model-gateway/agent-tool.ts";
import type { AgentTool } from "../src/model-gateway/agent-tool.ts";
import type { JoinedToolDeclaration } from "../src/run-tools/tool-declaration.ts";
import { everyTool } from "../src/run-tools/tools-of-run.ts";
import { everyToolSet } from "./every-tool-set.ts";
import { shippedMapState } from "./shipped-map-state.ts";

const boxes = "boxes";

const opened = vi.fn<(input: unknown) => void>();

const painted = vi.fn<(input: unknown) => void>();

const boxId = Schema.String.pipe(
  Schema.annotate({ description: "The id of the box." })
);

const boxesOfATest: JoinedToolDeclaration = {
  name: boxes,
  about: "Look at boxes and paint them.",
  ability: { group: "Notes" },
  operations: [
    {
      op: "look",
      hint: "See one box.",
      facts: { reads: ["Notes"], changes: [] },
      make: () =>
        agentTool({
          description: "{boxId, inside?}: see one box.",
          inputSchema: effectInputSchema(
            Schema.Struct({
              op: Schema.Literal("look"),
              boxId,
              inside: Schema.optionalKey(Schema.Boolean),
            })
          ),
          callClass: "Read",
          execute: (input) => Effect.sync(() => opened(input)),
        }),
    },
    {
      op: "paint",
      hint: "Paint one box.",
      facts: { reads: ["Notes"], changes: ["Open Loops"] },
      make: () =>
        agentTool({
          description: "{boxId, color}: paint one box.",
          inputSchema: effectInputSchema(
            Schema.Struct({
              op: Schema.Literal("paint"),
              boxId,
              color: Schema.String,
            })
          ),
          callClass: "Undoable",
          approvalSummary: {
            isInput: (_input): _input is unknown => true,
            of: () => Effect.succeed("Paint a box"),
          },
          decidingValues: () => Effect.succeed([]),
          execute: (input) => Effect.sync(() => painted(input)),
        }),
    },
  ],
};

const declarations = [...everyTool, boxesOfATest];

const boxesIn = async (kind: string): Promise<AgentTool> => {
  const toolSets = await everyToolSet(declarations);
  const tool = toolSets[kind]?.[boxes];
  if (tool === undefined) {
    throw new Error(`${kind} has no ${boxes}`);
  }
  return tool;
};

const refusalOf = async (tool: AgentTool, input: unknown) => {
  const validation = await tool.validateInput(input);
  return validation.success ? undefined : validation.error.message;
};

describe("A joined tool with only its Operations and its text", () => {
  it("gives each run the Operations whose facts the run permits", async () => {
    const toolSets = await everyToolSet(declarations);
    const opsIn = (kind: string) =>
      Object.keys(toolSets[kind]?.[boxes]?.joined?.operations ?? {});

    expect(opsIn("ownerMessage")).toEqual(["look", "paint"]);
    expect(opsIn("scheduledTask")).toEqual(["look"]);
    expect(toolSets["part"]).not.toHaveProperty(boxes);
  });

  it("has one text and one flat input with the Operations of the run", async () => {
    const tool = await boxesIn("ownerMessage");
    const inScheduledTask = await boxesIn("scheduledTask");

    expect(tool.description).toBe(
      "Look at boxes and paint them.\n- look {boxId, inside?}: see one box.\n- paint {boxId, color}: paint one box."
    );
    expect(await tool.inputJsonSchema()).toStrictEqual({
      type: "object",
      properties: {
        op: { type: "string", enum: ["look", "paint"] },
        boxId: { type: "string", description: "The id of the box." },
        inside: { type: "boolean" },
        color: { type: "string" },
      },
      required: ["op"],
      additionalProperties: false,
    });
    expect(tool.ability?.hint).toBe("See one box. Paint one box.");
    expect(inScheduledTask.ability?.hint).toBe("See one box.");
    expect(inScheduledTask.description).not.toContain("paint {");
    expect(await inScheduledTask.inputJsonSchema()).toMatchObject({
      properties: { op: { enum: ["look"] } },
    });
  });

  it("takes the call class from the Operation of the call", async () => {
    const tool = await boxesIn("ownerMessage");

    expect(tool.callClassOf({ op: "look", boxId: "a" })).toBe("Read");
    expect(tool.callClassOf({ op: "paint", boxId: "a", color: "red" })).toBe(
      "Undoable"
    );
    expect(tool.callClassOf({ op: "burn", boxId: "a" })).toBe("Blocked");
    expect(tool.callClassOf({ boxId: "a" })).toBe("Blocked");
  });

  it("refuses a field of another Operation and an absent Operation, and names what is possible", async () => {
    const tool = await boxesIn("ownerMessage");
    const inScheduledTask = await boxesIn("scheduledTask");

    expect(
      await refusalOf(tool, { op: "look", boxId: "a", inside: true })
    ).toBeUndefined();
    expect(
      await refusalOf(tool, { op: "look", boxId: "a", color: "red" })
    ).toBe(
      "boxes with op look does not take color. Nothing was changed. It takes only: boxId, inside."
    );
    expect(
      await refusalOf(inScheduledTask, {
        op: "paint",
        boxId: "a",
        color: "red",
      })
    ).toBe(
      "boxes does not have this op here. Nothing was changed. Give op as one of: look."
    );
    expect(await refusalOf(tool, { boxId: "a" })).toBe(
      "boxes does not have this op here. Nothing was changed. Give op as one of: look, paint."
    );
    expect(opened).not.toHaveBeenCalled();
    expect(painted).not.toHaveBeenCalled();
  });

  it("is on the Map with the Operations of each run and the reason for each absent one", async () => {
    const tasks = await labMapOf(shippedMapState, { declarations });
    const callNamed = (name: string) =>
      tasks.flatMap(({ calls }) => calls).find((call) => call.name === name);
    const inTask = callNamed("Scheduled Task")?.tools.find(
      ({ definition }) => definition.name === boxes
    );

    expect(inTask).toMatchObject({
      operations: [
        { op: "look", callClass: "Read", callClassDependsOnInput: false },
      ],
      absentOperations: [
        { op: "paint", reason: "the run does not change Open Loops" },
      ],
    });
    expect(callNamed("Part")?.absentTools).toContainEqual({
      name: boxes,
      reason:
        "look: the run does not read Notes; paint: the run does not read Notes",
    });
  });
});
