import { runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { billyPagesToolName } from "../src/billy-page/billy-page-values.ts";
import { falseFailedReadsMessageOf } from "../src/billy-page/left-out-services.ts";
import { typedArgumentDaysMessageOf } from "../src/billy-page/typed-argument-days.ts";
import { typedTargetsMessageOf } from "../src/billy-page/typed-targets.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import {
  callPages,
  cardsShown,
  distanceSource,
  logRun,
  makePageCard,
  notesSource,
  openPage,
  ownerWithRuns,
  pageInput,
} from "./billy-page-flow.ts";
import {
  madePage,
  makesResearchPage,
  searches,
  startsJob,
} from "./billy-page-research-flow.ts";
import {
  ownerWithCalendar,
  weekLayout,
  weekSource,
} from "./billy-page-service-flow.ts";
import { advanceWhile, useFakeClock } from "./fake-clock.ts";
import { fakeJobModel, resetJobModel } from "./fake-job-model.ts";
import {
  fakeMcpServer,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { agentOf, keepNote } from "./forget-test-agent.ts";
import { finishJob } from "./job-start-flow.ts";
import { mcpCallOf, say } from "./mcp-approval-flow.ts";
import { countOf, lastToolResult, sqlIn } from "./routine-flow.ts";

const multiTurnTimeout = { timeout: 60_000 };

const answerText = () => JSON.stringify(lastToolResult());

const asShown = (message: string) => JSON.stringify(message).slice(1, -1);

const typedWeek = {
  ...weekSource,
  read: {
    ...weekSource.read,
    arguments: {
      startTime: "2027-03-22T00:00:00+01:00",
      endTime: "2027-03-29T00:00:00+02:00",
    },
  },
};

const leftOf = (runId: string, expression: string) => ({
  ...distanceSource(runId),
  query: {
    aggregate: "last",
    field: "left",
    derived: [{ key: "left", expression }],
  },
});

const targetFromNote = notesSource(
  "async function run(api) { const [note] = await api.notes({ search: 'target' }); return { values: { target: Number(note.text.match(/[0-9.]+/)[0]) } }; }"
);

const runsOfWeek = (runId: string) => ({
  ...distanceSource(runId),
  query: { aggregate: "sum", field: "distance", from: "{{week}}" },
});

const daysOfScript = notesSource(
  "async function run(api) { return { values: { today: api.today, sunday: api.sunday } }; }"
);

const leftOut = (because: string) => ({
  servicesLeftOut: [{ connection: testMcpCatalogId, because }],
});

const needsSignIn = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (agent) =>
    agent.receiveMcpConnectionState(testMcpCatalogId, "needs_sign_in")
  );

const mustNameIt = "Test server (it is in need of a new sign-in by the Owner)";

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

afterEach(resetJobModel);

describe("typed days in the read of a service", multiTurnTimeout, () => {
  useFakeClock();

  it("are refused, so the page of the week shows the next week when it opens then", async () => {
    vi.setSystemTime(new Date("2027-03-24T10:00:00Z"));
    const userId = 1_197_001;
    const { ownerId } = await advanceWhile(ownerWithCalendar(userId));

    await advanceWhile(callPages(userId, pageInput([typedWeek], weekLayout)));

    expect(answerText()).toContain(
      asShown(typedArgumentDaysMessageOf("week", ["2027-03-22", "2027-03-29"]))
    );
    expect(await countOf(ownerId, "billy_pages")).toBe(0);
    expect(fakeMcpServer.calls).toEqual([]);

    const pageId = await advanceWhile(
      makePageCard(userId, pageInput([weekSource], weekLayout))
    );
    vi.setSystemTime(new Date("2027-03-31T10:00:00Z"));
    const { last, current } = await advanceWhile(openPage(userId, pageId));

    expect(last["week"]).toMatchObject({
      data: { events: ["Dentist", "Sunday dinner"] },
    });
    expect(current["week"]).toMatchObject({
      data: { events: ["Early flight"] },
    });
  });

  it("stay the same at each open when the Owner named them", async () => {
    vi.setSystemTime(new Date("2027-03-24T10:00:00Z"));
    const userId = 1_197_002;
    await advanceWhile(ownerWithCalendar(userId));
    const pageId = await advanceWhile(
      makePageCard(
        userId,
        pageInput(
          [{ ...typedWeek, typedDaysBecause: "The Owner named this week" }],
          weekLayout
        )
      )
    );

    vi.setSystemTime(new Date("2027-03-31T10:00:00Z"));
    const { current } = await advanceWhile(openPage(userId, pageId));

    expect(current["week"]).toMatchObject({
      data: { events: ["Dentist", "Sunday dinner"] },
    });
  });
});

describe("the week of a page after midnight", multiTurnTimeout, () => {
  useFakeClock();

  it("is the same week in a query, a Script, and a service read, and changes at 04:00", async () => {
    vi.setSystemTime(new Date("2027-03-24T10:00:00Z"));
    const userId = 1_190_002;
    const { runId } = await advanceWhile(ownerWithCalendar(userId));
    await advanceWhile(logRun(userId, runId, "8 km"));

    vi.setSystemTime(new Date("2027-03-28T23:00:00Z"));
    const pageId = await advanceWhile(
      makePageCard(
        userId,
        pageInput([runsOfWeek(runId), daysOfScript, weekSource])
      )
    );
    const atNight = await advanceWhile(openPage(userId, pageId));

    for (const shown of [atNight.last, atNight.current]) {
      expect(shown).toMatchObject({
        runs: { data: { result: { value: 8 } } },
        notes: { data: { today: "2027-03-28", sunday: "2027-03-28" } },
        week: { data: { events: ["Dentist", "Sunday dinner"] } },
      });
    }

    vi.setSystemTime(new Date("2027-03-29T02:00:00Z"));
    const { current } = await advanceWhile(openPage(userId, pageId));

    expect(current).toMatchObject({
      notes: { data: { today: "2027-03-29", sunday: "2027-04-04" } },
      week: { data: { events: ["Early flight"] } },
    });
    expect(current["runs"]).not.toMatchObject({
      data: { result: { value: 8 } },
    });
  });
});

describe("a typed target in a query", multiTurnTimeout, () => {
  it("is refused, and the target of a source follows its Note", async () => {
    const { userId, ownerId, runId } = await ownerWithRuns(1_197_010);
    await logRun(userId, runId, "8 km");
    await keepNote(ownerId, "My target is 21.1 km", "target");

    await callPages(userId, pageInput([leftOf(runId, "21.1 - distance")]));

    expect(answerText()).toContain(
      asShown(typedTargetsMessageOf("runs", [21.1]))
    );
    expect(await countOf(ownerId, "billy_pages")).toBe(0);

    const pageId = await makePageCard(
      userId,
      pageInput([distanceSource(runId), targetFromNote])
    );
    await sqlIn(ownerId, "UPDATE notes SET text = 'My target is 42.2 km'");
    const { last, current } = await openPage(userId, pageId);

    expect(last["notes"]).toMatchObject({ data: { target: 21.1 } });
    expect(current["notes"]).toMatchObject({ data: { target: 42.2 } });
  });

  it("is refused as a share when a Note of the request has the number", async () => {
    const { userId, ownerId, runId } = await ownerWithRuns(1_197_011);
    await logRun(userId, runId, "8 km");
    await keepNote(ownerId, "All my runs together: 21,1 km", "target");

    await callPages(
      userId,
      pageInput([leftOf(runId, "distance / 21.1 * 100")])
    );

    expect(answerText()).toContain(
      asShown(typedTargetsMessageOf("runs", [21.1]))
    );
  });

  it("does not stop a unit conversion", async () => {
    const { userId, ownerId, runId } = await ownerWithRuns(1_197_012);
    await logRun(userId, runId, "120 km");
    await keepNote(ownerId, "My runs last 60 minutes", "note");

    const pageId = await makePageCard(
      userId,
      pageInput([leftOf(runId, "distance / 60")])
    );

    const { current } = await openPage(userId, pageId);
    expect(current["runs"]).toMatchObject({ data: { result: { value: 2 } } });
  });
});

describe("a connected service that gives nothing", multiTurnTimeout, () => {
  it("is named in the facts and for the reply when it needs a sign-in, with no more refusal", async () => {
    const userId = 1_197_020;
    const { ownerId, runId } = await ownerWithCalendar(userId);
    await needsSignIn(ownerId);

    await callPages(userId, { op: "prepare", request: "My week" });
    expect(answerText()).toContain("in need of a new sign-in by the Owner");

    await callPages(userId, pageInput([distanceSource(runId)]));

    expect(lastToolResult()).toMatchObject({
      value: { status: "stored", unread: expect.stringContaining(mustNameIt) },
    });
    expect(await countOf(ownerId, "billy_pages")).toBe(1);
  });

  it("is named also when Billy says that it holds nothing, but not when the Owner left it out", async () => {
    const userId = 1_197_021;
    const { ownerId, runId } = await ownerWithCalendar(userId);
    await needsSignIn(ownerId);
    const page = pageInput([distanceSource(runId)]);

    await callPages(userId, {
      ...page,
      ...leftOut("holds_nothing_for_this_page"),
    });
    expect(answerText()).toContain(mustNameIt);

    await callPages(userId, { ...page, ...leftOut("owner_left_it_out") });
    expect(answerText()).toContain("stored");
    expect(answerText()).not.toContain("Test server");
  });

  it("is named when Billy judges that it holds nothing, but not when the Owner left it out", async () => {
    const userId = 1_190_001;
    const { runId } = await ownerWithCalendar(userId);
    const page = pageInput([distanceSource(runId)]);

    await callPages(userId, {
      ...page,
      ...leftOut("holds_nothing_for_this_page"),
    });
    expect(lastToolResult()).toMatchObject({
      value: {
        status: "stored",
        unread: expect.stringContaining(
          "Test server (you judged that it holds nothing for this page)"
        ),
      },
    });

    await callPages(userId, { ...page, ...leftOut("owner_left_it_out") });
    expect(answerText()).toContain("stored");
    expect(answerText()).not.toContain("Test server");
  });

  it("is not accepted as a failed read when no read failed in this run", async () => {
    const userId = 1_197_022;
    const { ownerId, runId } = await ownerWithCalendar(userId);
    const input = {
      ...pageInput([distanceSource(runId)]),
      ...leftOut("read_failed"),
    };
    const refusal = asShown(falseFailedReadsMessageOf([testMcpCatalogId]));

    await callPages(userId, input);
    expect(answerText()).toContain(refusal);

    const readsWeek = mcpCallOf(testMcpCatalogId, "list_events", {
      startTime: "2027-03-22T00:00:00",
      endTime: "2027-03-29T00:00:00",
    });
    const makesPage = { callTool: billyPagesToolName, input };
    scriptModel([readsWeek, makesPage, { say: "No page." }]);
    await say(userId, "my runs on a page", fakeTelegram.sent.length);
    expect(answerText()).toContain(refusal);
    expect(await countOf(ownerId, "billy_pages")).toBe(0);

    fakeMcpServer.answerWith(() => textResult("rate limited", true));
    scriptModel([readsWeek, makesPage, { say: "Here it is." }]);
    await say(userId, "my runs on a page", fakeTelegram.sent.length);
    expect(lastToolResult()).toMatchObject({
      value: {
        status: "stored",
        unread: expect.stringContaining("Test server (the read failed)"),
      },
    });
  });

  it("is accepted as a failed read after the source of a refused page failed", async () => {
    const userId = 1_197_023;
    const { ownerId, runId } = await ownerWithCalendar(userId);
    fakeMcpServer.answerWith(() => textResult("rate limited", true));

    scriptModel([
      {
        callTool: billyPagesToolName,
        input: pageInput([weekSource], weekLayout),
      },
      {
        callTool: billyPagesToolName,
        input: {
          ...pageInput([distanceSource(runId)]),
          ...leftOut("read_failed"),
        },
      },
      { say: "The calendar gave no answer." },
    ]);
    await say(userId, "my week on a page", fakeTelegram.sent.length);

    expect(await countOf(ownerId, "billy_pages")).toBe(1);
  });

  it("is named after a failed read of a job, and a false read_failed of the job is refused", async () => {
    const userId = 1_197_024;
    const { ownerId } = await ownerWithCalendar(userId);
    const readsWeek = mcpCallOf(testMcpCatalogId, "list_events", {
      startTime: "2027-03-22T00:00:00",
      endTime: "2027-03-29T00:00:00",
    });
    fakeMcpServer.answerWith(() => textResult("rate limited", true));

    await startsJob(userId, [
      searches,
      makesResearchPage(undefined, leftOut("read_failed")),
      readsWeek,
      makesResearchPage(undefined, leftOut("read_failed")),
      makesResearchPage(),
      finishJob(madePage),
    ]);
    await cardsShown(2);

    const prompt = JSON.stringify(fakeJobModel.doGenerateCalls.at(-1)?.prompt);
    expect(prompt.split("no read of it failed in this run")).toHaveLength(2);
    expect(prompt.split("Test server (the read failed)")).toHaveLength(3);
    expect(await countOf(ownerId, "billy_pages")).toBe(2);
  });
});
