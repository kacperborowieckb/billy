import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import {
  firstLookFailureText,
  firstLookPromise,
  firstLookUnreadText,
} from "../src/first-look/first-look-text.ts";
import type { Journal } from "../src/journal/journal.ts";
import { McpConnections } from "../src/mcp/mcp-connections.ts";
import {
  secondTestMcpCatalogId,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";
import {
  callMcpToolToolName,
  connectMcpServerToolName,
} from "../src/mcp/mcp-tool-names.ts";
import type { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import type { Schedules } from "../src/schedule/schedules.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import {
  failModel,
  fakeMcpServer,
  fakeModel,
  fakeTelegram,
  holdModel,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  agentOf,
  connectedOwner,
  hubOf,
  journalOf,
  newTelegramUserId,
} from "./mcp-oauth-flow.ts";
import { quietHoursAndBriefFromNow } from "./quiet-hours-setup.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<
    A,
    E,
    Journal | McpConnections | OwnerPreferences | Schedules
  >
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text);

const newOwner = async () => {
  const telegramUserId = newTelegramUserId();
  const ownerId = await addOwner(telegramUserId);
  scriptModel([
    {
      callTool: settingsToolName,
      input: { op: "time_zone", timeZone: "Europe/Warsaw" },
    },
    { say: "Done" },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: telegramUserId, text: "I live in Warsaw" })
  );
  await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1));
  return { ownerId, telegramUserId };
};

const connect = async (
  ownerId: string,
  catalogId: string,
  completionId: string = crypto.randomUUID()
) => {
  await hubOf(ownerId).addConnection(
    catalogId,
    defaultBehaviorConfig.mcpConnectTimeoutMillis
  );
  const tools = await inAgent(
    ownerId,
    McpConnections.pipe(
      Effect.flatMap((connections) => connections.tools(catalogId))
    )
  );
  await runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec(
      "DELETE FROM mcp_connections WHERE catalog_id = ?",
      catalogId
    )
  );
  const agent = await agentOf(ownerId);
  await agent.receiveMcpConnected({
    catalogId,
    tools,
    accountLabel: undefined,
    completionId,
  });
};

const looksOf = (ownerId: string) =>
  rowsOf<{ text: string; state: string }>(
    ownerId,
    "SELECT text, state FROM schedules WHERE action = 'first_look'"
  );

const makeTheLookDue = async (ownerId: string) => {
  await runInDurableObject(await agentOf(ownerId), async (instance, state) => {
    state.storage.sql.exec(
      "UPDATE schedules SET next_due_at = ? WHERE action = 'first_look' AND state = 'active'",
      DateTime.formatIso(
        DateTime.subtract(DateTime.nowUnsafe(), { seconds: 1 })
      )
    );
    await instance.fireDueSchedules();
  });
};

const endedLooksOf = async (ownerId: string) => {
  const records = await journalOf(ownerId);
  return records.filter(({ _tag }) => _tag === "FirstLookEnded");
};

const theLookEnds = async (ownerId: string, times = 1) => {
  await vi.waitFor(
    async () => {
      expect(await endedLooksOf(ownerId)).toHaveLength(times);
      expect(
        await rowsOf(
          ownerId,
          "SELECT event_id FROM inbox_events WHERE state = 'pending'"
        )
      ).toEqual([]);
    },
    { timeout: 10_000 }
  );
};

const callOf = (
  tool: string,
  args: Record<string, unknown> = {},
  connection: string = testMcpCatalogId
) => ({
  callTool: callMcpToolToolName,
  input: { connection, tool, arguments: args },
});

const search = callOf("search", { query: "pages" });

const searchInSecond = callOf(
  "search",
  { query: "pages" },
  secondTestMcpCatalogId
);

const offerThePackingPage = {
  callTool: makeProposalToolName,
  input: {
    choices: [
      {
        name: "Make the packing page",
        actions: [
          {
            tool: callMcpToolToolName,
            input: {
              connection: testMcpCatalogId,
              tool: "create_page",
              arguments: { title: "Packing for Lisbon" },
            },
          },
        ],
      },
    ],
  },
};

const report = "Your Trip plan says Lisbon in May.";

const lastPrompt = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);

const trustLevelsOfChat = (ownerId: string) =>
  rowsOf<{ trust_level: string }>(
    ownerId,
    "SELECT DISTINCT trust_level FROM conversation_messages"
  );

beforeEach(() => {
  resetFakes();
});

const manyTurns = { timeout: 30_000 };

describe("the first connect of a service", manyTurns, () => {
  it("gives one report from the read data with no Owner message, and a repeated completion or fire gives no second one", async () => {
    const { ownerId } = await newOwner();
    await connect(ownerId, testMcpCatalogId, "completion-1");
    expect(await looksOf(ownerId)).toEqual([
      { text: testMcpCatalogId, state: "active" },
    ]);
    scriptModel([search, { say: report }]);

    await makeTheLookDue(ownerId);
    await theLookEnds(ownerId);
    expect(lastPrompt()).toContain("The Detail Level of the Owner: ");
    await connect(ownerId, testMcpCatalogId, "completion-1");
    await makeTheLookDue(ownerId);

    expect(sentTexts().slice(1)).toEqual(["Connected Test server", report]);
    expect(await looksOf(ownerId)).toEqual([
      { text: testMcpCatalogId, state: "done" },
    ]);
    expect(await endedLooksOf(ownerId)).toMatchObject([
      { catalogIds: [testMcpCatalogId], outcome: "reported" },
    ]);
  });

  it("starts at the end of a real sign-in", async () => {
    const { ownerId } = await connectedOwner();

    expect(await looksOf(ownerId)).toEqual([
      { text: testMcpCatalogId, state: "active" },
    ]);
  });

  it("is promised under the Connect button, and a Reconnect button promises nothing", async () => {
    const { ownerId, telegramUserId } = await newOwner();
    const askToConnect = async () => {
      const before = fakeTelegram.sent.length;
      scriptModel([
        {
          callTool: connectMcpServerToolName,
          input: { connection: testMcpCatalogId },
        },
        { say: "Here is the button." },
      ]);
      await telegramWebhook(
        textUpdate({ fromUserId: telegramUserId, text: "connect it" })
      );
      await vi.waitFor(() =>
        expect(fakeTelegram.sent.length).toBeGreaterThan(before + 1)
      );
      return sentTexts().at(-1);
    };

    expect(await askToConnect()).toBe(
      `Connect Test server\n${firstLookPromise}`
    );
    await connect(ownerId, testMcpCatalogId);
    const agent = await agentOf(ownerId);
    await agent.receiveMcpConnectionState(testMcpCatalogId, "needs_sign_in");
    expect(await askToConnect()).toBe("Reconnect Test server");
  });

  it("gives no report again after a disconnect and a new connect", async () => {
    const { ownerId } = await newOwner();
    await connect(ownerId, testMcpCatalogId);
    scriptModel([search, { say: report }]);
    await makeTheLookDue(ownerId);
    await theLookEnds(ownerId);

    await connect(ownerId, testMcpCatalogId);

    expect(await looksOf(ownerId)).toEqual([
      { text: testMcpCatalogId, state: "done" },
    ]);
  });
});

describe("two services that connect close together", manyTurns, () => {
  it("give one report", async () => {
    const { ownerId } = await newOwner();
    await connect(ownerId, testMcpCatalogId);
    await connect(ownerId, secondTestMcpCatalogId);
    expect(await looksOf(ownerId)).toEqual([
      {
        text: `${testMcpCatalogId},${secondTestMcpCatalogId}`,
        state: "active",
      },
    ]);
    scriptModel([search, searchInSecond, { say: report }]);

    await makeTheLookDue(ownerId);
    await theLookEnds(ownerId);

    expect(sentTexts().slice(3)).toEqual([report]);
  });

  it("give one report when the second one connects while the first look runs", async () => {
    const { ownerId } = await newOwner();
    await connect(ownerId, testMcpCatalogId);
    scriptModel([search, { say: "Only the first service" }]);
    const release = holdModel(fakeModel.doGenerateCalls.length + 1);
    await makeTheLookDue(ownerId);
    await vi.waitFor(() => expect(fakeMcpServer.calls).toHaveLength(1));

    await connect(ownerId, secondTestMcpCatalogId);
    release();
    await vi.waitFor(async () =>
      expect(
        await rowsOf(
          ownerId,
          "SELECT event_id FROM inbox_events WHERE state = 'pending'"
        )
      ).toEqual([])
    );
    scriptModel([search, searchInSecond, { say: report }]);
    await makeTheLookDue(ownerId);
    await theLookEnds(ownerId);

    expect(sentTexts().slice(1)).toEqual([
      "Connected Test server",
      expect.stringContaining("Connected Second"),
      report,
    ]);
  });
});

describe("outside text in the chat before the connect", manyTurns, () => {
  it("stops no read of the first look, and the look does not get the text", async () => {
    const { ownerId, telegramUserId } = await newOwner();
    scriptModel([{ say: "A forward about a parcel." }]);
    await telegramWebhook(
      textUpdate({
        fromUserId: telegramUserId,
        text: "Parcel 4711 waits",
        forwardOrigin: {
          type: "hidden_user",
          sender_user_name: "Sender 1",
          date: 1,
        },
      })
    );
    await vi.waitFor(() =>
      expect(sentTexts()).toContain("A forward about a parcel.")
    );
    await connect(ownerId, testMcpCatalogId);
    scriptModel([search, { say: report }]);

    await makeTheLookDue(ownerId);
    await theLookEnds(ownerId);

    expect(sentTexts().at(-1)).toBe(report);
    expect(lastPrompt()).toContain("I live in Warsaw");
    expect(lastPrompt()).not.toContain("Parcel 4711");
  });
});

describe("an open Proposal with outside text", manyTurns, () => {
  it("stops no read of the first look, and the look does not get the text", async () => {
    const { ownerId } = await newOwner();
    await connect(ownerId, testMcpCatalogId);
    scriptModel([search, offerThePackingPage, { say: report }]);
    await makeTheLookDue(ownerId);
    await theLookEnds(ownerId);
    await runInDurableObject(await agentOf(ownerId), (_, state) =>
      state.storage.sql.exec(
        "UPDATE pending_approvals SET origin = json_remove(origin, '$.ofFirstLook')"
      )
    );
    expect(
      await rowsOf(ownerId, "SELECT state, trust_level FROM pending_approvals")
    ).toEqual([{ state: "pending", trust_level: "untrusted" }]);
    await connect(ownerId, secondTestMcpCatalogId);
    scriptModel([searchInSecond, { say: "The second one has a Lisbon plan." }]);

    await makeTheLookDue(ownerId);
    await theLookEnds(ownerId, 2);

    expect(sentTexts().at(-1)).toBe("The second one has a Lisbon plan.");
    expect(lastPrompt()).not.toContain("Packing for Lisbon");
  });
});

describe("a read that fails", manyTurns, () => {
  it("is told by code, and the text of the model about it is not sent", async () => {
    const { ownerId } = await newOwner();
    await connect(ownerId, testMcpCatalogId);
    scriptModel([callOf("failing_read"), { say: "All is fine there." }]);

    await makeTheLookDue(ownerId);
    await theLookEnds(ownerId);

    expect(sentTexts().at(-1)).toBe(firstLookUnreadText(["Test server"]));
  });

  it("of one service is told under the report of the other", async () => {
    const { ownerId } = await newOwner();
    await connect(ownerId, testMcpCatalogId);
    await connect(ownerId, secondTestMcpCatalogId);
    scriptModel([search, { say: report }]);

    await makeTheLookDue(ownerId);
    await theLookEnds(ownerId);

    expect(sentTexts().at(-1)).toMatch(
      new RegExp(`^${report}\n\nI could not read Second`, "u")
    );
  });

  it("because the model is down gives one notice, and the look is ended", async () => {
    const { ownerId } = await newOwner();
    await connect(ownerId, testMcpCatalogId);
    failModel(3);

    await makeTheLookDue(ownerId);
    await theLookEnds(ownerId);

    expect(sentTexts().at(-1)).toBe(firstLookFailureText(["Test server"]));
    expect(await endedLooksOf(ownerId)).toMatchObject([{ outcome: "failed" }]);
  });
});

describe("what a first look leaves behind", manyTurns, () => {
  it("is no change in the service, and a main Conversation whose next Turn starts trusted and can read the report", async () => {
    const { ownerId, telegramUserId } = await newOwner();
    await connect(ownerId, testMcpCatalogId);
    scriptModel([
      search,
      callOf("create_page", { title: "Made by the look" }),
      offerThePackingPage,
      { say: report },
    ]);
    await makeTheLookDue(ownerId);
    await theLookEnds(ownerId);

    expect(fakeMcpServer.calls.map(({ tool }) => tool)).toEqual(["search"]);
    expect(
      await rowsOf(ownerId, "SELECT state FROM pending_approvals")
    ).toEqual([{ state: "pending" }]);
    const [writeBack] = await rowsOf<{ trust_level: string; message: string }>(
      ownerId,
      "SELECT trust_level, message FROM conversation_messages WHERE kind = 'write_back'"
    );
    expect(writeBack?.trust_level).toBe("owner");
    expect(writeBack?.message).not.toContain("Lisbon");
    const [file] = await rowsOf<{ extract: string; trust_level: string }>(
      ownerId,
      "SELECT file_id, extract, trust_level FROM files WHERE origin = 'first_look'"
    );
    expect(file).toMatchObject({ extract: report, trust_level: "untrusted" });

    scriptModel([{ say: "Sure" }]);
    const before = fakeTelegram.sent.length;
    await telegramWebhook(
      textUpdate({ fromUserId: telegramUserId, text: "thanks" })
    );
    await vi.waitFor(() =>
      expect(fakeTelegram.sent.length).toBeGreaterThan(before)
    );

    expect(lastPrompt()).toContain("[First look, ");
    expect(lastPrompt()).not.toContain("Lisbon");
    expect(await trustLevelsOfChat(ownerId)).toEqual([
      { trust_level: "owner" },
    ]);
  });
});

describe("the limits of a first look", manyTurns, () => {
  it("do not include Quiet Hours", async () => {
    const { ownerId } = await newOwner();
    await inAgent(
      ownerId,
      quietHoursAndBriefFromNow("Europe/Warsaw", {
        startMinutes: -60,
        endMinutes: 60,
      })
    );
    await connect(ownerId, testMcpCatalogId);
    scriptModel([search, { say: report }]);

    await makeTheLookDue(ownerId);
    await theLookEnds(ownerId);

    expect(sentTexts().at(-1)).toBe(report);
  });

  it("include the Owner Cost Limit, which gives one honest line and no model call", async () => {
    const { ownerId } = await newOwner();
    await connect(ownerId, testMcpCatalogId);
    const agent = await agentOf(ownerId);
    await agent.setCostLimit("daily", 0);
    const callsBefore = fakeModel.doGenerateCalls.length;

    await makeTheLookDue(ownerId);
    await theLookEnds(ownerId);

    expect(sentTexts().at(-1)).toMatch(
      /^I did not take a first look at Test server\. I have reached my daily limit/u
    );
    expect(fakeModel.doGenerateCalls).toHaveLength(callsBefore);
  });
});

describe("a restart in the middle", manyTurns, () => {
  it("after the send ends the look with no second report", async () => {
    const { ownerId } = await newOwner();
    await connect(ownerId, testMcpCatalogId);
    scriptModel([search, { say: report }]);
    await makeTheLookDue(ownerId);
    await theLookEnds(ownerId);
    await runInDurableObject(await agentOf(ownerId), (_, state) => {
      for (const query of [
        "UPDATE schedules SET state = 'active' WHERE action = 'first_look'",
        "UPDATE inbox_events SET state = 'pending' WHERE schedule_id IN (SELECT schedule_id FROM schedules WHERE action = 'first_look')",
      ]) {
        state.storage.sql.exec(query);
      }
    });

    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.fireDueSchedules()
    );
    await vi.waitFor(async () =>
      expect(await looksOf(ownerId)).toEqual([
        { text: testMcpCatalogId, state: "done" },
      ])
    );

    expect(sentTexts().filter((text) => text === report)).toHaveLength(1);
    expect(await endedLooksOf(ownerId)).toHaveLength(1);
  });
});
