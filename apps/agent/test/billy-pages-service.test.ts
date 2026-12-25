import { beforeEach, describe, expect, it } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { fakeCalendarTools } from "../control/mcp-flow/fake-calendar-tools.ts";
import { forgottenServicesMessageOf } from "../src/billy-page/left-out-services.ts";
import {
  notAPageReadMessage,
  unknownRelativeDateMessage,
} from "../src/billy-page/making-service-reads.ts";
import {
  testMcpCatalogEntry,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import {
  callPages,
  currentSourceOf,
  distanceSource,
  openPage,
  pageCards,
  pageInput,
  usageOf,
} from "./billy-page-flow.ts";
import {
  listCalls,
  ownerWithCalendar,
  pageOfRunsAndCalendar,
  weekArguments,
  weekLayout,
  weekSource,
} from "./billy-page-service-flow.ts";
import { advanceUntil, advanceWhile, useFakeClock } from "./fake-clock.ts";
import { pageLooks, scriptPageLooks } from "./fake-page-look-model.ts";
import { fakePagePictures } from "./fake-page-pictures.ts";
import {
  fakeMcpServer,
  fakeModel,
  fakeTelegram,
  fakeWebSearch,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { agentOf } from "./forget-test-agent.ts";
import { approvalsOf, mcpCallOf, say } from "./mcp-approval-flow.ts";
import { countOf, lastToolResult, sqlIn } from "./routine-flow.ts";
import { seedUntrustedHistory } from "./untrusted-history.ts";

const multiTurnTimeout = { timeout: 60_000 };

const refusalText = () => JSON.stringify(lastToolResult());

const changedDefinition = fakeCalendarTools.map((tool) =>
  tool.name === "list_events"
    ? {
        ...tool,
        inputSchema: {
          type: "object",
          properties: { from: { type: "string" }, to: { type: "string" } },
        },
      }
    : tool
);

const failures = [
  {
    failure: "the service answers with an error",
    fail: () =>
      fakeMcpServer.answerWith(() => textResult("rate limited", true)),
    problem: "Test server did not give an answer now.",
  },
  {
    failure: "the service cannot be reached",
    fail: () => fakeMcpServer.beUnavailable(true),
    problem: "Test server did not give an answer now.",
  },
  {
    failure: "the service needs a sign-in",
    fail: () => fakeMcpServer.refuseAllTokens(true),
    problem: "Test server needs a new sign-in. Ask me for it in the chat.",
  },
  {
    failure: "the service changed the tool",
    fail: () => fakeMcpServer.useTools(changedDefinition),
    problem:
      "Test server changed how it answers this. Ask me to make this page again.",
  },
];

const leavesCalendarOut = async (userId: number) => {
  const { ownerId, runId } = await ownerWithCalendar(userId);
  await callPages(userId, {
    ...pageInput([distanceSource(runId)]),
    servicesLeftOut: [
      {
        connection: testMcpCatalogId,
        because: "holds_nothing_for_this_page",
      },
    ],
  });
  return ownerId;
};

beforeEach(resetFakes);

describe("a page that reads no connected service", multiTurnTimeout, () => {
  it("is refused until Billy says why each connected service is left out", async () => {
    const userId = 1_173_140;
    const { ownerId, runId } = await ownerWithCalendar(userId);
    const page = pageInput([distanceSource(runId)]);

    await callPages(userId, page);

    expect(refusalText()).toContain(
      forgottenServicesMessageOf([testMcpCatalogEntry("")])
    );
    expect(await countOf(ownerId, "billy_pages")).toBe(0);
    expect(fakePagePictures.documents).toHaveLength(0);

    await callPages(userId, {
      ...page,
      servicesLeftOut: [
        {
          connection: testMcpCatalogId,
          because: "holds_nothing_for_this_page",
        },
      ],
    });

    expect(await countOf(ownerId, "billy_pages")).toBe(1);
  });
});

describe("a page that leaves out a connected service", multiTurnTimeout, () => {
  it("tells the look which service is not on the page, what it holds, and the reason that Billy gave", async () => {
    const ownerId = await leavesCalendarOut(1_173_141);

    const { displayName, description } = testMcpCatalogEntry("");
    expect(pageLooks()[0]?.text).toContain(
      `connectedServices: ${JSON.stringify({
        onPage: [],
        notOnPage: [
          {
            service: displayName,
            holds: description,
            because: "holds_nothing_for_this_page",
          },
        ],
      })}`
    );
    expect(await countOf(ownerId, "billy_pages")).toBe(1);
  });

  it("is not stored when the look finds that the reason is false", async () => {
    const missing = "The page has no events of the week. Read the calendar.";
    scriptPageLooks([{ problems: [missing] }]);

    const ownerId = await leavesCalendarOut(1_173_142);

    expect(refusalText()).toContain(missing);
    expect(await countOf(ownerId, "billy_pages")).toBe(0);
  });
});

describe("a page with one failed source", multiTurnTimeout, () => {
  it.each(failures.map((given, index) => ({ ...given, index })))(
    "keeps the last value with its time and the reason when $failure, and the others are current",
    async ({ fail, problem, index }) => {
      const userId = 1_168_100 + index;
      const { ownerId, pageId } = await pageOfRunsAndCalendar(userId);
      const modelCalls = fakeModel.doGenerateCalls.length;
      const sent = fakeTelegram.sent.length;
      fail();

      const { last, current } = await openPage(userId, pageId);

      expect(last["week"]).toMatchObject({ data: { events: ["Dentist"] } });
      expect(current["week"]).toEqual({ ...last["week"], problem });
      expect(current["runs"]).toMatchObject({
        data: { result: { value: 13 } },
      });
      expect(current["runs"]).not.toHaveProperty("problem");
      expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);
      expect(fakeTelegram.sent).toHaveLength(sent);
      expect(await countOf(ownerId, "mcp_connect_requests")).toBe(0);
    }
  );

  it("reads the service again when it answers again, and counts the open in Usage", async () => {
    const userId = 1_168_110;
    const { ownerId, pageId } = await pageOfRunsAndCalendar(userId);
    fakeMcpServer.beUnavailable(true);
    await openPage(userId, pageId);
    fakeMcpServer.beUnavailable(false);
    const usage = await usageOf(ownerId);

    const { current } = await openPage(userId, pageId);

    expect(current["week"]).toMatchObject({
      data: { events: ["Dentist", "Swim"] },
    });
    expect(current["week"]).not.toHaveProperty("problem");
    expect(await usageOf(ownerId)).toEqual([
      ...usage,
      { task: "script_run", model_id: null },
    ]);
  });

  it("shows the last values and the reason at the reached monthly and daily cost limit, with no call to the service", async () => {
    const userId = 1_168_111;
    const { ownerId, pageId } = await pageOfRunsAndCalendar(userId);
    const agent = await agentOf(ownerId);
    const calls = listCalls().length;
    const usage = await usageOf(ownerId);

    await agent.setCostLimit("monthly", 0);
    const monthly = await openPage(userId, pageId);
    await agent.setCostLimit("monthly", null);
    await agent.setCostLimit("daily", 0);
    const daily = await openPage(userId, pageId);

    for (const name of ["runs", "week"]) {
      expect(monthly.current[name]).toEqual({
        ...monthly.last[name],
        problem: expect.stringContaining("monthly cost limit is reached"),
      });
      expect(daily.current[name]).toEqual({
        ...daily.last[name],
        problem: expect.stringContaining("daily cost limit is reached"),
      });
    }
    expect(daily.last).toEqual(monthly.last);
    expect(listCalls()).toHaveLength(calls);
    expect(await usageOf(ownerId)).toEqual(usage);
  });
});

describe("a page with a slow source", multiTurnTimeout, () => {
  useFakeClock();

  it("shows the others before the slow service answers, and gives the reason after its time", async () => {
    const userId = 1_168_120;
    const { pageId } = await advanceWhile(pageOfRunsAndCalendar(userId));
    const letGo = fakeMcpServer.holdToolCalls();
    const calls = fakeMcpServer.toolCallRequests;

    const slow = currentSourceOf(userId, {
      pageId,
      version: 1,
      source: "week",
    });
    await advanceUntil(() =>
      expect(fakeMcpServer.toolCallRequests).toBe(calls + 1)
    );
    const runs = await currentSourceOf(userId, {
      pageId,
      version: 1,
      source: "runs",
    });
    expect(runs.source).toMatchObject({ data: { result: { value: 13 } } });

    const { source } = await advanceWhile(slow);
    letGo();
    expect(source).toMatchObject({
      data: { events: ["Dentist"] },
      problem: "Test server did not answer in time.",
    });
  });
});

describe("making a page with a service", multiTurnTimeout, () => {
  it("refuses a tool that changes something and a date that code does not know", async () => {
    const userId = 1_168_130;
    const { ownerId } = await ownerWithCalendar(userId);

    await callPages(
      userId,
      pageInput(
        [
          {
            ...weekSource,
            read: {
              connection: testMcpCatalogId,
              tool: "create_event",
              arguments: {
                summary: "Swim",
                startTime: "{{today | instant}}",
                endTime: "{{today + 1 day | instant}}",
              },
            },
          },
        ],
        weekLayout
      )
    );
    expect(refusalText()).toContain(notAPageReadMessage);

    await callPages(
      userId,
      pageInput(
        [
          {
            ...weekSource,
            read: {
              ...weekSource.read,
              arguments: { ...weekArguments, endTime: "{{next friday}}" },
            },
          },
        ],
        weekLayout
      )
    );
    expect(refusalText()).toContain(unknownRelativeDateMessage);
    expect(fakeMcpServer.calls).toEqual([]);
    expect(await countOf(ownerId, "billy_pages")).toBe(0);
    expect(pageCards()).toEqual([]);
  });

  it("asks for the sign-in and stores nothing when the service needs one", async () => {
    const userId = 1_168_131;
    const { ownerId } = await ownerWithCalendar(userId);
    fakeMcpServer.refuseAllTokens(true);

    await callPages(userId, pageInput([weekSource], weekLayout));

    expect(refusalText()).toContain("needs_sign_in");
    expect(await countOf(ownerId, "billy_pages")).toBe(0);
    expect(JSON.stringify(fakeTelegram.sent.at(-1)?.body)).toContain(
      "Reconnect"
    );
  });

  it("makes no read that the gate would not let Billy make", async () => {
    const userId = 1_168_132;
    const { ownerId } = await ownerWithCalendar(userId);
    await seedUntrustedHistory(ownerId);

    await callPages(userId, pageInput([weekSource], weekLayout));

    expect(listCalls()).toEqual([]);
    expect(refusalText()).toContain("waits for the Owner");
    expect(await countOf(ownerId, "billy_pages")).toBe(0);
  });
});

describe("the content of a service on a page", multiTurnTimeout, () => {
  it("is untrusted, opens no write and no web in a later Turn, and hides the fingerprint", async () => {
    const userId = 1_168_140;
    const { ownerId, pageId } = await pageOfRunsAndCalendar(userId);
    expect(
      await sqlIn(ownerId, "SELECT trust_level FROM billy_page_versions")
    ).toEqual([{ trust_level: "untrusted" }]);
    await sqlIn(ownerId, "DELETE FROM conversation_messages");
    const queries = fakeWebSearch.queries.length;

    scriptModel([
      { callTool: "billy_pages", input: { op: "read", pageId } },
      { callTool: searchWebToolName, input: { query: "Dentist diary" } },
      mcpCallOf(testMcpCatalogId, "create_event", {
        summary: "Injected",
        startTime: "2031-03-04T18:00:00",
        endTime: "2031-03-04T19:00:00",
      }),
      { say: "I looked at the page." },
    ]);
    await say(userId, "what is on my page?", fakeTelegram.sent.length);

    const prompt = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
    expect(prompt).toContain("Dentist");
    expect(prompt).toContain("[Untrusted Content:");
    expect(prompt).not.toContain("expectedFingerprint");
    expect(fakeWebSearch.queries).toHaveLength(queries);
    expect(
      fakeMcpServer.calls.filter(({ tool }) => tool === "create_event")
    ).toEqual([]);
    const approvals = await approvalsOf(ownerId);
    expect(approvals.map(({ state }) => state)).toContain("pending");
  });
});
