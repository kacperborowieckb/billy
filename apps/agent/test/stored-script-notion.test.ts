import { runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import type { FakeMcpTool } from "../control/fake-mcp-tools.ts";
import { fakeNotionTools } from "../control/mcp-flow/fake-notion-tools.ts";
import { notionCatalogEntry } from "../control/mcp-flow/notion-profile-entry.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { storedScriptToolName } from "../src/stored-script/stored-script-values.ts";
import { rowsOf } from "./device-client.ts";
import {
  fakeMcpServer,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  agentOf,
  approvalsOf,
  mcpCallOf,
  ownerWithConnection,
  press,
  pressApprove,
} from "./mcp-approval-flow.ts";
import type { ApprovalRow } from "./mcp-approval-flow.ts";
import { quietHoursLaterToday } from "./quiet-hours-setup.ts";
import { withTold } from "./receipt-lines.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";
import { seedUntrustedHistory } from "./untrusted-history.ts";

const notion = notionCatalogEntry.catalogId;
const pageId = "3f20509d-d76d-81a9-8a48-ebb7c86a786e";
const tasksSource = "collection://69a11776-0c3b-4f2e-9d6a-5b1c2e3f4a5b";

const reviewedAnnotations: Readonly<Record<string, Record<string, boolean>>> = {
  "notion-update-page": { readOnlyHint: false, destructiveHint: true },
};

const withDataSourceArgument = (tool: FakeMcpTool): FakeMcpTool =>
  tool.name === "notion-search"
    ? {
        ...tool,
        inputSchema: {
          ...tool.inputSchema,
          properties: {
            ...(tool.inputSchema["properties"] as Record<string, unknown>),
            data_source_url: { type: "string" },
          },
        },
      }
    : tool;

const reviewedNotionTools: readonly FakeMcpTool[] = fakeNotionTools.map(
  (tool) => {
    if (tool.name === "notion-search") {
      return withDataSourceArgument(tool);
    }
    const listed = notionCatalogEntry.tools.find(
      ({ name }) => name === tool.name
    );
    const annotations = reviewedAnnotations[tool.name];
    return listed?.pinnedDefinition === undefined || annotations === undefined
      ? tool
      : { name: tool.name, ...listed.pinnedDefinition, annotations };
  }
);

const fetchedTask = JSON.stringify({
  metadata: { type: "page" },
  title: "Pay rent",
  url: `https://www.notion.so/${pageId.replaceAll("-", "")}`,
  text: [
    `<page url="https://app.notion.com/p/${pageId}">`,
    "<ancestor-path>",
    `<parent-data-source url="${tasksSource}" name="Tasks"/>`,
    "</ancestor-path>",
    "<properties>",
    '{"Name":"Pay rent","Status":"Todo","date:Due:start":"2026-12-13","date:Due:is_datetime":0}',
    "</properties>",
    "<content>Call the landlord.</content>",
    "</page>",
  ].join("\n"),
});

const searchedTasks = JSON.stringify({
  results: [{ id: pageId, title: "Pay rent", type: "page" }],
});

const notionAnswers: Readonly<Record<string, string>> = {
  "notion-update-page": JSON.stringify({ page_id: pageId }),
  "notion-fetch": fetchedTask,
  "notion-search": searchedTasks,
};

const answerAsNotion = (tool: string) => {
  const answer = notionAnswers[tool];
  return answer === undefined ? undefined : textResult(answer);
};

const moveScript = `
async function run(api) {
  const { data } = api.readResult;
  if (!data || !Array.isArray(data.results)) { throw new Error("unexpected shape"); }
  return {
    values: [],
    intents: data.results.map((task) => ({
      tool: "call_mcp_tool",
      input: {
        connection: "${notion}",
        tool: "notion-update-page",
        arguments: {
          page_id: task.id,
          command: "update_properties",
          properties: { "date:Due:start": "2026-12-20" },
        },
      },
    })),
  };
}`;

const markStatusDone = mcpCallOf(notion, "notion-update-page", {
  page_id: pageId,
  command: "update_properties",
  properties: { Status: "Done" },
});

const sayAndWait = async (userId: number, text: string, reply: string) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await vi.waitFor(
    () => expect(fakeTelegram.sent.at(-1)?.body.text).toContain(reply),
    { timeout: 20_000 }
  );
};

const pendingOf = async (ownerId: string) => {
  const approvals = await approvalsOf(ownerId);
  return approvals.filter(({ state }) => state === "pending");
};

const updates = () =>
  fakeMcpServer.calls.filter(({ tool }) => tool === "notion-update-page");

beforeEach(() => {
  resetFakes();
  fakeMcpServer.useTools(reviewedNotionTools);
  fakeMcpServer.answerWith(answerAsNotion);
});

describe("the Sunday task move as a Stored Script", { timeout: 90_000 }, () => {
  it("moves a task date that the Script computes under a parent Grant, through the Outbox with no tap and no model call", async () => {
    const ownerId = await ownerWithConnection(100_931, notion);
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        OwnerPreferences.pipe(
          Effect.flatMap((preferences) =>
            preferences.setTimeZone("Europe/Warsaw", "setup")
          ),
          Effect.andThen(quietHoursLaterToday("Europe/Warsaw"))
        )
      )
    );
    scriptModel([
      {
        callTool: storedScriptToolName,
        input: {
          op: "set_up",
          label: "Move tasks",
          rhythm: { _tag: "Weekly", weekdays: ["Sunday"], time: "19:00" },
          read: {
            connection: notion,
            tool: "notion-search",
            arguments: { query: "", data_source_url: tasksSource },
          },
          script: moveScript,
          tools: [{ connection: notion, tool: "notion-update-page" }],
        },
      },
      { say: "Tap Start." },
    ]);
    await sayAndWait(
      100_931,
      "every Sunday at 19:00 move my unfinished tasks to next week",
      "Run a Stored Script"
    );
    const [startCard] = await pendingOf(ownerId);
    await pressApprove(100_931, startCard as ApprovalRow);
    await vi.waitFor(async () => {
      const [row] = await rowsOf<{ state: string }>(
        ownerId,
        "SELECT state FROM stored_scripts"
      );
      expect(row?.state).toBe("active");
    });

    await seedUntrustedHistory(ownerId);
    scriptModel([markStatusDone, { say: "It waits." }]);
    await sayAndWait(100_931, "mark rent done", "waits for your Approval");
    const [card] = await pendingOf(ownerId);
    scriptModel([{ say: "Marked it done." }]);
    await press(
      100_931,
      `always:${(card as ApprovalRow).pending_approval_id}`,
      Number((card as ApprovalRow).channel_message_id)
    );
    await vi.waitFor(() =>
      expect(fakeTelegram.sent.at(-1)?.body.text).toContain("Marked it done.")
    );
    const updatesBefore = updates().length;
    const sentBefore = fakeTelegram.sent.length;

    await rowsOf(
      ownerId,
      "UPDATE schedules SET next_due_at = '2000-01-01T00:00:00.000Z' WHERE action = 'run_stored_script'"
    );
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.fireDueSchedules()
    );

    await vi.waitFor(
      () => expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore),
      { timeout: 20_000 }
    );
    const text = fakeTelegram.sent.at(-1)?.body.text ?? "";
    expect(text).toBe(
      withTold(
        '"Move tasks" ran.',
        'I will change "Pay rent" in Notion in 20 seconds.'
      )
    );
    expect(updates()).toHaveLength(updatesBefore);
    const [send, ...others] = await rowsOf<{ arguments: string }>(
      ownerId,
      "SELECT arguments FROM outbox_sends ORDER BY send_id"
    );
    expect(others).toEqual([]);
    expect(JSON.parse(send?.arguments ?? "{}")).toMatchObject({
      page_id: pageId,
      properties: { "date:Due:start": "2026-12-20" },
    });
    expect(await pendingOf(ownerId)).toEqual([]);
  });
});
