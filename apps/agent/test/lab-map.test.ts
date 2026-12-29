import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { labMapOf, mapCoverageProblemsOf } from "../src/lab/lab-map.ts";
import { modelCalls } from "../src/model-calls/model-calls.ts";
import {
  agentTool,
  effectInputSchema,
} from "../src/model-gateway/agent-tool.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { abilitiesInText } from "../src/personal-agent/abilities-list.ts";
import { modelTasks } from "../src/personal-agent/storage-values.ts";
import type { ToolDeclaration } from "../src/run-tools/tool-declaration.ts";
import { everyTool } from "../src/run-tools/tools-of-run.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import { shippedMapState } from "./shipped-map-state.ts";

const newToolName = "tool_of_a_test";

const newTool: ToolDeclaration = {
  name: newToolName,
  facts: { reads: [], changes: ["pages"] },
  make: () =>
    agentTool({
      description: "A tool of a test.",
      inputSchema: effectInputSchema(Schema.Struct({ word: Schema.String })),
      callClass: "Read",
      execute: () => Effect.succeed({}),
    }),
};

const callNamed = async (
  name: string,
  ...options: Parameters<typeof labMapOf>
) => {
  const tasks = await labMapOf(...options);
  const call = tasks
    .flatMap(({ calls }) => calls)
    .find((kind) => kind.name === name);
  if (call === undefined) {
    throw new Error(`The Map has no ${name}`);
  }
  return call;
};

const joinedToolIn = async (name: string, toolName: string) => {
  const { tools } = await callNamed(name, shippedMapState);
  const tool = tools.find(({ definition }) => definition.name === toolName);
  return {
    operations: tool?.operations.map(({ op, callClass }) => [op, callClass]),
    absent: tool?.absentOperations,
  };
};

describe("The Map of Billy Lab", () => {
  it("covers each Model Task and each kind of run", () => {
    expect(mapCoverageProblemsOf({ tasks: modelTasks })).toEqual([]);
  });

  it("reports a Model Task and a kind of run that it does not cover", () => {
    expect(
      mapCoverageProblemsOf({
        tasks: [...modelTasks, "task_of_a_test"],
        runKinds: ["runOfATest"],
      })
    ).toEqual([
      "The Map does not cover the Model Task task_of_a_test",
      "The Map does not cover the kind of run runOfATest",
    ]);
  });

  it("shows a new tool where the facts permit it, and the reason where not", async () => {
    const declarations = [...everyTool, newTool];
    const reply = await callNamed("Chat reply", shippedMapState, {
      declarations,
    });
    const task = await callNamed("Scheduled Task", shippedMapState, {
      declarations,
    });

    expect(
      reply.tools.find(({ definition }) => definition.name === newToolName)
    ).toMatchObject({
      definition: {
        description: "A tool of a test.",
        inputSchema: { properties: { word: { type: "string" } } },
        deferred: true,
      },
      callClass: "Read",
      callClassDependsOnInput: false,
    });
    expect(task.absentTools).toContainEqual({
      name: newToolName,
      reason: "the run does not change pages",
    });
  });

  it("has a system text that names the group of each tool on demand", async () => {
    const { system, tools } = await callNamed("Chat reply", shippedMapState);
    const abilities = abilitiesInText(system);

    expect(abilities.get("change_routine")?.group).toBe("Routines");
    expect(
      tools
        .filter(({ definition }) => definition.deferred === true)
        .map(({ definition }) => definition.name)
        .filter((name) => !abilities.has(name))
    ).toEqual([]);
  });

  it("shows notes with the Operations of a reply and of a Scheduled Task, and says why an Operation is absent", async () => {
    expect(await joinedToolIn("Chat reply", notesToolName)).toEqual({
      operations: [
        ["search", "Read"],
        ["open_loops", "Read"],
        ["linked", "Read"],
        ["add", "Undoable"],
        ["change", "Undoable"],
        ["close_loop", "Undoable"],
      ],
      absent: [],
    });
    expect(await joinedToolIn("Scheduled Task", notesToolName)).toEqual({
      operations: [
        ["search", "Read"],
        ["open_loops", "Read"],
        ["linked", "Read"],
      ],
      absent: [
        { op: "add", reason: "the run does not change new Notes" },
        { op: "change", reason: "it needs the Owner in the chat" },
        { op: "close_loop", reason: "the run does not change Open Loops" },
      ],
    });
  });

  it("shows schedules with only set in a Job Turn, and says why each other Operation is absent", async () => {
    expect(await joinedToolIn("Job Turn", schedulesToolName)).toEqual({
      operations: [["set", "Undoable"]],
      absent: [
        { op: "list", reason: "the run does not read Schedules" },
        { op: "change", reason: "it needs the Owner in the chat" },
        { op: "cancel", reason: "it needs the Owner in the chat" },
      ],
    });
  });

  it("shows a new kind of model call", async () => {
    const call = await callNamed("Call of a test", shippedMapState, {
      calls: {
        ...modelCalls,
        task_of_a_test: [
          {
            name: "Call of a test",
            startedBy: "A test.",
            systemOf: () => "The text of a test.",
          },
        ],
      },
    });

    expect(call).toMatchObject({ system: "The text of a test.", tools: [] });
  });

  it("says why the state leaves out a tool that the facts permit", async () => {
    const reply = await callNamed("Chat reply", {
      ...shippedMapState,
      webSearchIsOn: false,
      channel: { ...shippedMapState.channel, showsOwnerProofLinks: false },
    });

    expect(reply.absentTools).toEqual(
      expect.arrayContaining([
        {
          name: "search_web",
          reason: "code leaves it out when web search is off",
        },
        {
          name: "devices",
          reason:
            "connect: code leaves it out when the Channel cannot show its button; show: code leaves it out when the Channel cannot show its button",
        },
        {
          name: "end_onboarding",
          reason: "code leaves it out when the onboarding is not open",
        },
      ])
    );
    expect(reply.system).toContain("Web search is off here");
  });

  it("names a reason for each absent tool", async () => {
    const tasks = await labMapOf(shippedMapState);
    const reasons = tasks
      .flatMap(({ calls }) => calls)
      .flatMap(({ absentTools }) => absentTools)
      .map(({ reason }) => reason);

    expect(reasons).not.toContain(
      "code leaves it out here and declares no reason"
    );
  });
});
