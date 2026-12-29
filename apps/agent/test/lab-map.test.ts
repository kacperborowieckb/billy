import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { pageLookTools } from "../src/billy-page/look-at-page.ts";
import {
  browserMoveTools,
  formMoveTools,
} from "../src/browser-task/browser-moves.ts";
import { loadToolsToolName } from "../src/deferred-tools/load-tools-names.ts";
import { labMapOf, mapCoverageProblemsOf } from "../src/lab/lab-map.ts";
import type { ModelCallKind } from "../src/model-calls/model-call-kind.ts";
import { modelCalls } from "../src/model-calls/model-calls.ts";
import {
  agentTool,
  effectInputSchema,
} from "../src/model-gateway/agent-tool.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { abilitiesInText } from "../src/personal-agent/abilities-list.ts";
import { modelTasks } from "../src/personal-agent/storage-values.ts";
import { runFacts } from "../src/run-tools/run-facts.ts";
import type { ToolDeclaration } from "../src/run-tools/tool-declaration.ts";
import { everyTool } from "../src/run-tools/tools-of-run.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import { shippedMapState } from "./shipped-map-state.ts";

const joinedToolNames = [
  "background_jobs",
  "changes",
  "connections",
  "devices",
  "files",
  "goals",
  "grants",
  "notes",
  "routines",
  "schedules",
  "work_log",
];

const otherToolNames = [
  "billy_pages",
  "call_mcp_tool",
  "complete_form_details",
  "contact_details",
  "end_onboarding",
  "find_mcp_tools",
  "finish_job",
  "finish_part",
  "forget_preview",
  "keep_working",
  "learn_style",
  "load_tools",
  "make_proposal",
  "offer_form",
  "offer_voices",
  "react",
  "read_approved_result",
  "read_page",
  "run_browser_task",
  "run_script",
  "search_web",
  "send_pictures",
  "settings",
  "start_background_job",
  "start_part",
  "stay_silent",
  "stored_scripts",
  "triggers",
  "update_profile",
  "wait_until",
  "withdraw_proposal",
];

const coreToolNames = [
  "call_mcp_tool",
  "find_mcp_tools",
  "learn_style",
  "make_proposal",
  "notes",
  "react",
  "schedules",
  "search_web",
  "start_background_job",
  "stay_silent",
];

const uncountedToolNames = new Set([
  ...Object.keys(browserMoveTools),
  ...Object.keys(formMoveTools),
  ...Object.keys(pageLookTools),
]);

const jobTurnWithLeftOutResult: ModelCallKind = {
  name: "Job Turn with a result that does not fit",
  startedBy: "A test.",
  run: { kind: "job", facts: { ...runFacts.job, leavesOutResults: true } },
  systemOf: () => "",
};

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

  it("shows 42 tools over all kinds of runs, and exactly the 11 joined tools have Operations", async () => {
    const tasks = await labMapOf(shippedMapState, {
      calls: {
        ...modelCalls,
        task_of_a_test: [jobTurnWithLeftOutResult],
      },
    });
    const counted = tasks
      .flatMap(({ calls }) => calls)
      .flatMap(({ tools }) => tools)
      .filter(({ definition }) => !uncountedToolNames.has(definition.name));
    const namesOf = (tools: typeof counted) =>
      [...new Set(tools.map(({ definition }) => definition.name))].toSorted();

    expect(namesOf(counted)).toEqual(
      [...joinedToolNames, ...otherToolNames].toSorted()
    );
    expect(namesOf(counted)).toHaveLength(42);
    expect(
      namesOf(counted.filter(({ operations }) => operations.length > 0))
    ).toEqual(joinedToolNames);
  });

  it("shows the 10 Core tools and load_tools as the only tools that a chat reply always loads, under 10,000 estimated tokens", async () => {
    const { tools } = await callNamed("Chat reply", shippedMapState);
    const alwaysLoaded = tools.filter(
      ({ definition }) => definition.deferred !== true
    );

    expect(
      alwaysLoaded.map(({ definition }) => definition.name).toSorted()
    ).toEqual([...coreToolNames, loadToolsToolName].toSorted());
    expect(
      alwaysLoaded.reduce(
        (total, { estimatedTokens }) => total + estimatedTokens,
        0
      )
    ).toBeLessThan(10_000);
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

    expect(abilities.get("routines")?.group).toBe("Routines");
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
