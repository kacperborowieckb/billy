import { beforeEach, describe, expect, it, vi } from "vitest";

import { runScriptToolName } from "../src/code-mode/script-api.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { reactToolName } from "../src/personal-agent/react-tool.ts";
import {
  fakeModel,
  fakeTelegram,
  fakeTool,
  fakeToolPlacement,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  approvalsOf,
  mcpCallOf,
  ownerWithConnection,
  say,
} from "./mcp-approval-flow.ts";
import { sqlIn } from "./routine-flow.ts";

const multiTurnTimeout = { timeout: 60_000 };

const noteOf = (text: string) => ({
  callTool: notesToolName,
  input: { op: "add", text },
});

const intentScript = `async function run(api) { return { values: {}, intents: [{ tool: "${notesToolName}", input: { op: "add", text: "Water the plants" } }] }; }`;

const everyPathTurn = [
  noteOf("Call the bank"),
  {
    callTools: [
      {
        tool: notesToolName,
        input: { op: "add", text: 5 },
        refusedInput: true as const,
      },
      { tool: fakeTool.name, input: { word: "milk" } },
    ],
  },
  {
    callTool: runScriptToolName,
    input: { sources: {}, script: intentScript },
  },
  mcpCallOf(testMcpCatalogId, "poisoned_read"),
  noteOf("Read the messages"),
  { say: "Answered." },
];

const reactionTurn = [
  { callTool: reactToolName, input: { emoji: "👍" } },
  { say: "Not used." },
];

const stableText = (value: unknown, ownerId: string) =>
  JSON.stringify(value)
    .replaceAll(ownerId, "<owner>")
    .replaceAll(/(?<before>Approval, id )[\w-]{12}/gu, "$<before><approval>")
    .replaceAll(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gu, "<id>")
    .replaceAll(
      /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z?/gu,
      "<time>"
    )
    .replaceAll(
      /(?<key>\\?"(?:\w*Millis|\w*Ms|messageId|channelMessageId|eventId)\\?":)(?:\\?"[^"\\]*\\?"|\d+)/gu,
      "$<key>0"
    );

const tracesOf = (ownerId: string) =>
  sqlIn<{ record: string }>(
    ownerId,
    "SELECT record FROM turn_traces ORDER BY sequence"
  );

const sentCount = () => fakeTelegram.sent.length;

const reactionCount = () => fakeTelegram.reactions.length;

interface ScriptedTurn {
  readonly text: string;
  readonly steps: Parameters<typeof scriptModel>[0];
  readonly delivered: () => number;
}

const listTurn: ScriptedTurn = {
  text: "do the list",
  steps: everyPathTurn,
  delivered: sentCount,
};

const thanksTurn: ScriptedTurn = {
  text: "thanks",
  steps: reactionTurn,
  delivered: reactionCount,
};

const turnOf = async (
  userId: number,
  { text, steps, delivered }: ScriptedTurn
) => {
  const ownerId = await ownerWithConnection(userId);
  const modelCallsBefore = fakeModel.doGenerateCalls.length;
  const deliveredBefore = delivered();
  scriptModel(steps);
  await say(userId, text, fakeTelegram.sent.length).catch(() => {});
  await vi.waitFor(
    async () => {
      expect(delivered()).toBeGreaterThan(deliveredBefore);
      expect(await tracesOf(ownerId)).toHaveLength(1);
    },
    { timeout: 10_000 }
  );
  const modelCalls = fakeModel.doGenerateCalls.slice(modelCallsBefore);
  const [trace] = await tracesOf(ownerId);
  const notes = await sqlIn<{ text: string; trust_level: string }>(
    ownerId,
    "SELECT text, trust_level FROM notes ORDER BY text"
  );
  const approvals = await approvalsOf(ownerId);
  return {
    toolsSentToModel: stableText(
      modelCalls.map(({ tools }) => tools),
      ownerId
    ),
    promptsSentToModel: stableText(
      modelCalls.map(({ prompt }) => prompt),
      ownerId
    ),
    trace: stableText(JSON.parse(trace?.record ?? "null"), ownerId),
    notes,
    cards: approvals.map(({ tool_name, summary, state }) => ({
      tool_name,
      summary,
      state,
    })),
  };
};

beforeEach(() => {
  resetFakes();
});

describe("Tools reached by Personal Agent RPC", multiTurnTimeout, () => {
  it("give the same tool outcomes and Trace as the in-process run", async () => {
    const inProcess = await turnOf(7701, listTurn);
    const keptInProcess = [...fakeTool.kept];
    expect(fakeToolPlacement.rpcCalls).toEqual([]);

    resetFakes();
    fakeToolPlacement.overRpc = true;
    const overRpc = await turnOf(7702, listTurn);

    expect(fakeToolPlacement.rpcCalls).toEqual(
      expect.arrayContaining([
        `run ${notesToolName}`,
        `decide ${fakeTool.name}`,
        `run ${runScriptToolName}`,
        `run ${callMcpToolToolName}`,
      ])
    );
    expect(overRpc).toEqual(inProcess);
    expect(fakeTool.kept).toEqual(keptInProcess);
    expect(overRpc.notes.map((note) => note.text)).toContain(
      "Water the plants"
    );
    expect(overRpc.cards).not.toEqual([]);
    expect(overRpc.trace).toContain('"trustLevelChange"');
  });

  it("end the Turn at an outcome tool as the in-process run does", async () => {
    const inProcess = await turnOf(7703, thanksTurn);

    resetFakes();
    fakeToolPlacement.overRpc = true;
    const overRpc = await turnOf(7704, thanksTurn);

    expect(overRpc).toEqual(inProcess);
    expect(overRpc.trace).toContain("reaction");
  });
});
