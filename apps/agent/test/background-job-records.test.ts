import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { jobCardsText } from "../src/background-job/job-turn-commit.ts";
import {
  finishJobToolName,
  keepWorkingToolName,
} from "../src/background-job/job-turn-tools.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { routinesToolName } from "../src/routine/routine-tool-names.ts";
import {
  lookForWatchToolName,
  startWatchToolName,
  triggerToolName,
} from "../src/trigger/trigger-values.ts";
import {
  fakeJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { fakeMcpServer, resetFakes, scriptModel } from "./fakes.ts";
import { remindersUpToTheLimit } from "./job-change-limit.ts";
import { approvalsOf, pressApprove } from "./mcp-approval-flow.ts";
import {
  entriesOf,
  ownerInWarsaw,
  ownerWithRoutine,
  routineIdNamed,
  routineName,
  sqlIn,
} from "./routine-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";
import { sentTexts, setUpInput, triggerRowOf } from "./trigger-flow.ts";
import { captureUntrustedNote } from "./untrusted-history.ts";

const waitFor = <Value>(check: () => Promise<Value> | Value) =>
  vi.waitFor(check, { timeout: 20_000, interval: 50 });

const jobResult = "The job is done.";

const goal = "Go through my trip plan and keep what matters";

const finish = {
  callTool: finishJobToolName,
  input: { result: jobResult },
} as const;

const waits = {
  callTool: keepWorkingToolName,
  input: { notepad: "The watch waits for the Owner." },
} as const;

const startsJob = async (userId: number, steps: readonly ScriptedJobStep[]) => {
  scriptJobModel([...steps, finish]);
  scriptModel([
    { callTool: startBackgroundJobToolName, input: {} },
    { say: "I am on it." },
  ]);
  await telegramWebhook(textUpdate({ fromUserId: userId, text: goal }));
};

const resultText = () =>
  waitFor(() => {
    const text = sentTexts().find((sent) => sent.includes(jobResult));
    expect(text).toBeDefined();
    return text ?? "";
  });

const jobPromptAt = (index: number) =>
  JSON.stringify(fakeJobModel.doGenerateCalls.at(index)?.prompt ?? []);

const lastJobPrompt = () => jobPromptAt(-1);

const openCardOf = (ownerId: string, toolName: string) =>
  waitFor(async () => {
    const rows = await approvalsOf(ownerId);
    const card = rows.find(
      (row) =>
        row.state === "pending" &&
        row.tool_name === toolName &&
        row.channel_message_id !== null
    );
    if (card === undefined) {
      throw new Error(`No ${toolName} card is open`);
    }
    return card;
  });

const activeNotesOf = (ownerId: string) =>
  sqlIn<{ note_id: string; text: string; trust_level: string }>(
    ownerId,
    "SELECT note_id, text, trust_level FROM notes ORDER BY captured_at"
  );

const noteCall = (text: string, more: Record<string, unknown> = {}) => ({
  callTool: notesToolName,
  input: { op: "add", text, ...more },
});

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

afterEach(() => {
  resetJobModel();
});

describe("A Background Job that changes records", { timeout: 60_000 }, () => {
  it("saves an untrusted Note after the job read outside text", async () => {
    const ownerId = await ownerInWarsaw(11_108);
    await captureUntrustedNote(ownerId, "a forwarded ferry plan");

    await startsJob(11_108, [
      { callTool: notesToolName, input: { op: "search", query: "forwarded" } },
      noteCall("Pay the ferry to the new account"),
    ]);
    await resultText();

    const notes = await activeNotesOf(ownerId);
    expect(notes.at(-1)).toMatchObject({
      text: "Pay the ferry to the new account",
      trust_level: "untrusted",
    });
  });

  it("keeps a Tracker entry a draft after the tap on its card, and refuses the other operations", async () => {
    const ownerId = await ownerWithRoutine(11_105);
    const routineId = await routineIdNamed(ownerId, routineName);

    await startsJob(11_105, [
      {
        callTool: routinesToolName,
        input: { op: "pause", routineId },
      },
      ...remindersUpToTheLimit,
      {
        callTool: routinesToolName,
        input: {
          op: "log",
          entries: [{ routineId, values: { done: true } }],
        },
      },
    ]);
    const card = await openCardOf(ownerId, routinesToolName);
    expect(
      await sqlIn(ownerId, "SELECT 1 FROM routines WHERE state != 'active'")
    ).toEqual([]);

    await pressApprove(11_105, card);

    await waitFor(async () =>
      expect(await entriesOf(ownerId)).toMatchObject([
        { record_state: "draft" },
      ])
    );
  });

  it("offers a watch that starts only with the tap, and the job sees the outcome", async () => {
    const ownerId = await ownerInWarsaw(11_106);
    await startsJob(11_106, [
      { callTool: triggerToolName, input: setUpInput },
      waits,
    ]);
    const card = await openCardOf(ownerId, triggerToolName);
    expect(sentTexts()).toContain(jobCardsText);
    expect(await triggerRowOf(ownerId)).toMatchObject({ state: "proposed" });

    await pressApprove(11_106, card);

    await waitFor(async () =>
      expect(await triggerRowOf(ownerId)).toMatchObject({ state: "active" })
    );
    const [trigger] = await sqlIn<{ goal: string }>(
      ownerId,
      "SELECT goal FROM trigger_versions"
    );
    expect(trigger?.goal).toContain(goal);
    await resultText();
    expect(lastJobPrompt()).toMatch(/Watch.+: done/u);
  });

  it("sends the Start card after the tap on the look card of a service watch", async () => {
    const ownerId = await ownerInWarsaw(11_107);
    await env.MCP_HUB.getByName(ownerId).addConnection(
      testMcpCatalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    );
    fakeMcpServer.answerWith((name) =>
      name === "search"
        ? textResult(JSON.stringify({ results: [{ id: "a", title: "Ana" }] }))
        : undefined
    );
    await captureUntrustedNote(ownerId, "a forwarded trip plan");
    await startsJob(11_107, [
      { callTool: notesToolName, input: { op: "search", query: "forwarded" } },
      {
        callTool: triggerToolName,
        input: {
          op: "set_up",
          label: "Ana meetings",
          when: "a meeting with Ana appears",
          read: {
            connection: testMcpCatalogId,
            tool: "search",
            arguments: { query: "Ana" },
          },
          script:
            "async function run(api) { return { values: api.readResult.data.results.map((page) => ({ key: page.id, values: { title: page.title } })) }; }",
        },
      },
      waits,
    ]);

    await pressApprove(11_107, await openCardOf(ownerId, lookForWatchToolName));
    const start = await openCardOf(ownerId, startWatchToolName);
    expect(await triggerRowOf(ownerId)).toMatchObject({ state: "proposed" });
    await pressApprove(11_107, start);

    await waitFor(async () =>
      expect(await triggerRowOf(ownerId)).toMatchObject({ state: "active" })
    );
    await resultText();
  });
});
