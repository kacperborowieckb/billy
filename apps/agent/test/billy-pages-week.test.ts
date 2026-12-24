import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { examplePage } from "../src/billy-page/billy-pages-description.ts";
import {
  typedDaysMessageOf,
  unknownDaysMessageOf,
} from "../src/billy-page/page-query.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import {
  callPages,
  distanceSource,
  logRun,
  makePageCard,
  openPage,
  ownerWithRuns,
  pageInput,
} from "./billy-page-flow.ts";
import {
  listCalls,
  ownerWithCalendar,
  weekLayout,
  weekSource,
} from "./billy-page-service-flow.ts";
import { advanceWhile, useFakeClock } from "./fake-clock.ts";
import { fakeMcpServer, fakeModel, resetFakes } from "./fakes.ts";
import { agentOf, keepNote } from "./forget-test-agent.ts";
import { countOf, lastToolResult, sqlIn } from "./routine-flow.ts";

const multiTurnTimeout = { timeout: 60_000 };

const refusalText = () => JSON.stringify(lastToolResult());

const remindersSource = {
  kind: "script",
  name: "reminders",
  label: "Reminders",
  sources: { reminders: true },
  script: `async function run(api) {
    const shown = ({ day, time, text }) => day + " " + time + " " + text;
    const daysLater = (days) => new Date(Date.parse(api.today) + days * 86400000).toISOString().slice(0, 10);
    const due = await api.reminders({ to: daysLater(2) });
    const next = await api.reminders({ from: daysLater(3), to: daysLater(4), search: "plants" });
    return { values: { due: due.map(shown), next: next.map(shown) } };
  }`,
};

const remind = async (
  ownerId: string,
  {
    text,
    at,
    dailyAt,
  }: { readonly text: string; readonly at: string; readonly dailyAt?: string }
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Schedules.pipe(
        Effect.flatMap((schedules) =>
          schedules.set({
            action: { _tag: "SendText", text },
            setBy: "owner",
            dueAt: DateTime.makeUnsafe(at),
            sourceEventId: `remind-${text}`,
            ...(dailyAt === undefined
              ? {}
              : {
                  repeat: {
                    rule: { _tag: "Daily", time: dailyAt },
                    timeZone: DateTime.zoneMakeNamedUnsafe("Europe/Warsaw"),
                  },
                }),
          })
        )
      )
    )
  );

describe("a page about a week that moves", multiTurnTimeout, () => {
  beforeEach(resetFakes);
  useFakeClock();

  it("shows the week of the open, also over the change of the clock", async () => {
    vi.setSystemTime(new Date("2027-03-24T10:00:00Z"));
    const userId = 1_168_001;
    await advanceWhile(ownerWithCalendar(userId));
    const pageId = await advanceWhile(
      makePageCard(userId, pageInput([weekSource], weekLayout))
    );
    const modelCalls = fakeModel.doGenerateCalls.length;

    const sameWeek = await advanceWhile(openPage(userId, pageId));

    expect(sameWeek.current["week"]).toMatchObject({
      data: { events: ["Dentist", "Sunday dinner"] },
    });

    vi.setSystemTime(new Date("2027-03-28T22:30:00Z"));
    const nextWeek = await advanceWhile(openPage(userId, pageId));

    expect(nextWeek.last["week"]).toEqual(sameWeek.current["week"]);
    expect(nextWeek.current["week"]).toMatchObject({
      data: { events: ["Early flight"] },
      readAt: expect.stringContaining("2027-03-28T22:30"),
    });
    expect(nextWeek.current["week"]).not.toHaveProperty("problem");
    const [made, opened, later] = listCalls().map((call) => call.arguments);
    expect(opened).toEqual(made);
    expect(made).toEqual({
      startTime: "2027-03-22T00:00:00.000+01:00",
      endTime: "2027-03-29T00:00:00.000+02:00",
    });
    expect(later).toEqual({
      startTime: "2027-03-29T00:00:00.000+02:00",
      endTime: "2027-04-05T00:00:00.000+02:00",
    });
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);
  });

  it("shows the Reminders of the week next to the calendar", async () => {
    vi.setSystemTime(new Date("2027-03-26T10:00:00Z"));
    const userId = 1_168_002;
    const { ownerId } = await advanceWhile(ownerWithCalendar(userId));
    await remind(ownerId, { text: "Call Ana", at: "2027-03-27T09:00:00Z" });
    await remind(ownerId, { text: "Pay the rent", at: "2027-04-01T08:00:00Z" });
    await remind(ownerId, {
      text: "Water the plants",
      at: "2027-03-28T16:00:00Z",
      dailyAt: "18:00",
    });
    const pageId = await advanceWhile(
      makePageCard(userId, pageInput([weekSource, remindersSource], weekLayout))
    );

    const { current } = await advanceWhile(openPage(userId, pageId));

    expect(current["reminders"]?.data).toEqual({
      due: ["2027-03-27 10:00 Call Ana", "2027-03-28 18:00 Water the plants"],
      next: [
        "2027-03-29 18:00 Water the plants",
        "2027-03-30 18:00 Water the plants",
      ],
    });
    expect(current["week"]).toMatchObject({
      data: { events: ["Dentist", "Sunday dinner"] },
    });

    const schedules = await sqlIn<{ schedule_id: string }>(
      ownerId,
      "SELECT schedule_id FROM schedules WHERE text IN ('Call Ana', 'Water the plants')"
    );
    const [kept] = await sqlIn<{ record_ids: string }>(
      ownerId,
      "SELECT record_ids FROM billy_page_values WHERE source = 'reminders'"
    );
    expect(JSON.parse(kept?.record_ids ?? "[]")).toEqual(
      expect.arrayContaining(schedules.map(({ schedule_id: id }) => id))
    );
  });

  it("runs the example of the description with a Note, a Reminder, and a calendar", async () => {
    vi.setSystemTime(new Date("2027-03-24T10:00:00Z"));
    const userId = 1_172_003;
    const { ownerId } = await advanceWhile(ownerWithCalendar(userId));
    const note = "The garden show is on 3 April 2027. Bring 12 roses.";
    await advanceWhile(keepNote(ownerId, note, "garden-show"));
    await remind(ownerId, {
      text: "Cut the roses",
      at: "2027-03-27T09:00:00Z",
    });
    fakeMcpServer.answerWith((name) =>
      name === "list_events"
        ? textResult(
            JSON.stringify({
              events: [
                {
                  summary: "Dentist",
                  start: { dateTime: "2027-03-25T09:00:00+01:00" },
                },
              ],
            })
          )
        : undefined
    );

    const pageId = await advanceWhile(
      makePageCard(
        userId,
        pageInput(
          JSON.parse(
            examplePage.sources.replace("google_calendar", testMcpCatalogId)
          ),
          examplePage.layout
        )
      )
    );
    const { current } = await advanceWhile(openPage(userId, pageId));

    expect(current["show"]?.data).toMatchObject({
      words: note,
      daysLeft: 10,
      due: [{ day: "2027-03-27", time: "10:00", text: "Cut the roses" }],
    });
    expect(current["plans"]).toMatchObject({
      data: {
        events: [
          { at: "2027-03-25T09:00:00+01:00", title: "Dentist", place: "" },
        ],
      },
    });
  });
});

describe("a query with days that the Owner named", multiTurnTimeout, () => {
  beforeEach(resetFakes);
  useFakeClock();

  it("keeps its days at a later open, also when it ends on the day of the making", async () => {
    vi.setSystemTime(new Date("2027-03-24T10:00:00Z"));
    const { userId, runId } = await advanceWhile(ownerWithRuns(1_172_101));
    await advanceWhile(logRun(userId, runId, "8 km"));
    const source = distanceSource(runId);
    const endingOn = (name: string, to: string, from = "2027-03-01") => ({
      ...source,
      name,
      query: { ...source.query, from, to },
      typedDaysBecause: "The Owner named these days",
    });
    const pageId = await advanceWhile(
      makePageCard(
        userId,
        pageInput([
          endingOn("runs", "2027-03-24"),
          endingOn("before", "2027-03-23"),
          endingOn("day", "2027-03-24", "2027-03-24"),
        ])
      )
    );

    vi.setSystemTime(new Date("2027-03-25T10:00:00Z"));
    await advanceWhile(logRun(userId, runId, "5 km"));
    const { last, current } = await advanceWhile(openPage(userId, pageId));

    expect(last["runs"]).toMatchObject({ data: { result: { value: 8 } } });
    expect(current["runs"]).toMatchObject({
      data: { to: "2027-03-24", result: { value: 8 } },
    });
    expect(current["before"]).toMatchObject({ data: { to: "2027-03-23" } });
    expect(current["day"]).toMatchObject({ data: { result: { value: 8 } } });
  });
});

const runsDuring = (runId: string, from: string, to: string) => {
  const source = distanceSource(runId);
  return pageInput([{ ...source, query: { ...source.query, from, to } }]);
};

describe("a query about a period that moves", multiTurnTimeout, () => {
  beforeEach(resetFakes);
  useFakeClock();

  it("shows the week of the open up to its day", async () => {
    vi.setSystemTime(new Date("2027-03-28T10:00:00Z"));
    const { userId, runId } = await advanceWhile(ownerWithRuns(1_173_141));
    await advanceWhile(logRun(userId, runId, "8 km"));
    const pageId = await advanceWhile(
      makePageCard(userId, runsDuring(runId, "{{week}}", "{{week + 6 days}}"))
    );

    vi.setSystemTime(new Date("2027-03-29T10:00:00Z"));
    await advanceWhile(logRun(userId, runId, "5 km"));
    const { last, current } = await advanceWhile(openPage(userId, pageId));

    expect(last["runs"]).toMatchObject({ data: { result: { value: 8 } } });
    expect(current["runs"]).toMatchObject({
      data: { from: "2027-03-29", to: "2027-03-29", result: { value: 5 } },
    });
  });

  it.each([
    {
      days: "a typed day that has no reason",
      userId: 1_173_142,
      from: "2027-03-22",
      to: "2027-03-28",
      message: typedDaysMessageOf("runs", ["2027-03-22", "2027-03-28"]),
    },
    {
      days: "a relative day that code does not know",
      userId: 1_173_143,
      from: "{{week}}",
      to: "{{next sunday}}",
      message: unknownDaysMessageOf("runs", ["{{next sunday}}"]),
    },
  ])("is refused with $days", async ({ userId, from, to, message }) => {
    const { ownerId, runId } = await advanceWhile(ownerWithRuns(userId));

    await advanceWhile(callPages(userId, runsDuring(runId, from, to)));

    expect(refusalText()).toContain(message);
    expect(await countOf(ownerId, "billy_pages")).toBe(0);
  });
});
