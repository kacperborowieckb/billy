import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { batchToolName } from "../src/approval/pending-approval-journal.ts";
import { runBrowserTaskToolName } from "../src/browser-task/browser-task-names.ts";
import { runScriptToolName } from "../src/code-mode/script-api.ts";
import { loadToolsToolName } from "../src/deferred-tools/load-tools-names.ts";
import { agentTool } from "../src/model-gateway/agent-tool.ts";
import { runFacts } from "../src/run-tools/run-facts.ts";
import type { ChangeArea, RunFacts } from "../src/run-tools/run-facts.ts";
import { waysOf } from "../src/run-tools/tool-declaration.ts";
import type { ToolDeclaration } from "../src/run-tools/tool-declaration.ts";
import { missingReasonOf } from "../src/run-tools/tool-facts.ts";
import type { ToolFacts } from "../src/run-tools/tool-facts.ts";
import { everyTool } from "../src/run-tools/tools-of-run.ts";
import { everyToolSet } from "./every-tool-set.ts";

const sources = import.meta.glob<string>("../src/**/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});

const declaredNames = new Set(everyTool.map(({ name }) => name));

const reasonsOf = (name: string, run: RunFacts) =>
  everyTool
    .filter((declaration) => declaration.name === name)
    .flatMap(waysOf)
    .map(({ facts }) => missingReasonOf(facts, run));

const cellOf = (name: string, run: RunFacts) => {
  const reasons = reasonsOf(name, run);
  return reasons.includes(undefined) ? "yes" : `no: ${reasons.at(-1)}`;
};

const runKinds = Object.entries(runFacts);

const modelRunKinds = runKinds.filter(([kind]) => kind !== "approvedCall");

const testToolName = "test_tool";

const testTool = (facts: ToolFacts): ToolDeclaration => ({
  name: testToolName,
  facts,
  make: () =>
    agentTool({
      description: "A tool of a test.",
      inputSchema: Schema.toStandardSchemaV1(Schema.Struct({})),
      callClass: "Read",
      execute: () => Effect.succeed({}),
    }),
});

const runsWith = async (facts: ToolFacts) => {
  const toolSets = await everyToolSet([...everyTool, testTool(facts)]);
  return Object.entries(toolSets)
    .filter(([, tools]) => testToolName in tools)
    .map(([kind]) => kind);
};

const toolConstructors: ReadonlySet<string> = new Set([
  "recordedTool",
  "agentTool",
  "outcomeTool",
]);

const toolFactoryPattern =
  /export const (?<factory>\w+Tool) =[^;]*?(?:=>|\{)/gu;

const codeThatUsesOneToolItself: ReadonlySet<string> = new Set([
  "../src/deferred-tools/deferred-tools.ts",
  "../src/personal-agent/help-event-card.ts",
  "../src/personal-agent/list-changes-tool-of.ts",
  "../src/personal-agent/run-script-tool-of.ts",
]);

describe("The tools of each run", () => {
  it("come from the declared facts, with a reason for each missing tool", async () => {
    const toolSets = await everyToolSet();
    const table = modelRunKinds.map(([kind, facts]) => ({
      kind,
      cells: [...declaredNames].map((name) => ({
        name,
        cell: cellOf(name, facts),
      })),
    }));

    for (const { kind, cells } of table) {
      const permitted = cells.filter(({ cell }) => cell === "yes");
      expect(Object.keys(toolSets[kind] ?? {}).toSorted(), kind).toEqual(
        permitted.map(({ name }) => name).toSorted()
      );
      for (const { name, cell } of cells) {
        expect(cell, `${name} in ${kind}`).toMatch(/^(?:yes|no: \S.+)$/u);
      }
      console.log(
        [
          `## ${kind}`,
          ...cells.map(({ name, cell }) => `${name}: ${cell}`),
        ].join("\n")
      );
    }
  });

  it("take in a tool with one declaration where the facts of the run permit it", async () => {
    expect(await runsWith({ reads: ["Notes"], changes: [] })).toEqual([
      "ownerMessage",
      "afterTap",
      "scheduledTask",
      "trigger",
      "followUp",
      "quietLook",
      "quietLookWithoutWeb",
      "job",
      "ownJob",
      "goalResearch",
      "goalFormErrand",
      "goalDraft",
      "forwardedMessage",
    ]);
    expect(await runsWith({ reads: [], changes: ["new Notes"] })).toEqual([
      "ownerMessage",
      "afterTap",
      "job",
      "ownJob",
      "goalResearch",
      "goalFormErrand",
      "goalDraft",
      "forwardedMessage",
    ]);
    expect(
      await runsWith({ reads: [], changes: [], takesMinutes: true })
    ).toEqual([
      "job",
      "ownJob",
      "part",
      "goalResearch",
      "goalFormErrand",
      "goalDraft",
    ]);
  });

  it("have the Script in each run that reads record queries, and the browser only in a job", async () => {
    const toolSets = await everyToolSet();
    const runsThatHave = (toolName: string) =>
      Object.entries(toolSets)
        .filter(([, tools]) => toolName in tools)
        .map(([kind]) => kind);

    expect(runsThatHave(runScriptToolName)).toEqual([
      "ownerMessage",
      "afterTap",
      "scheduledTask",
      "trigger",
      "followUp",
      "quietLook",
      "quietLookWithoutWeb",
      "job",
      "ownJob",
      "goalResearch",
      "goalFormErrand",
      "goalDraft",
      "forwardedMessage",
    ]);
    expect(runsThatHave(runBrowserTaskToolName)).toEqual([
      "job",
      "ownJob",
      "part",
      "goalResearch",
      "goalFormErrand",
    ]);
  });

  it("give a job no Forget, no change of a connection, and no change of a Standing Instruction", async () => {
    const neverInAJob: readonly ChangeArea[] = [
      "stored records for good",
      "connections and devices",
      "kept Schedules",
      "Routines",
      "kept watches",
      "Stored Scripts",
      "settings",
      "profile and style",
      "Grants",
    ];
    const jobChanges: readonly ChangeArea[] = runFacts.job.changes;
    const { job = {} } = await everyToolSet();

    expect(jobChanges.filter((area) => neverInAJob.includes(area))).toEqual([]);
    for (const name of [
      "forget_preview",
      "forget_execute",
      "connect_mcp_server",
      "disconnect_mcp_connection",
      "change_schedule",
      "cancel_schedule",
      "settings",
      "update_profile",
    ]) {
      expect(declaredNames).toContain(name);
      expect(job).not.toHaveProperty(name);
    }
  });
});

describe("A tool", () => {
  it("has a declaration", () => {
    const named = Object.values(sources).flatMap((source) =>
      [
        ...source.matchAll(
          /export const \w+ToolName\s*=\s*"(?<name>[a-z_]+)"/gu
        ),
      ].flatMap(({ groups }) => groups?.["name"] ?? [])
    );

    expect(named.length).toBeGreaterThan(50);
    expect(named.filter((name) => !declaredNames.has(name)).toSorted()).toEqual(
      [batchToolName, loadToolsToolName]
    );
  });

  it("is put in a run only by its declaration", () => {
    const factories = Object.values(sources).flatMap((source) =>
      /\b(?:recordedTool|agentTool|outcomeTool)[<(]/u.test(source)
        ? [...source.matchAll(toolFactoryPattern)].flatMap(
            ({ groups }) => groups?.["factory"] ?? []
          )
        : []
    );
    const madeElsewhere = Object.entries(sources)
      .filter(([path]) => !path.startsWith("../src/run-tools/"))
      .filter(([, source]) =>
        factories.some(
          (factory) =>
            !toolConstructors.has(factory) &&
            source.includes(`${factory}(`) &&
            !source.includes(`export const ${factory} =`)
        )
      )
      .map(([path]) => path);

    expect(factories.length).toBeGreaterThan(50);
    expect(
      madeElsewhere.filter((path) => !codeThatUsesOneToolItself.has(path))
    ).toEqual([]);
  });
});
