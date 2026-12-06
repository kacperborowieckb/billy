import { DateTime } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import {
  loggedPeriodOf,
  weekdayIndexOf,
} from "../src/routine/routine-period.ts";
import { routinesToolName } from "../src/routine/routine-tool-names.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { say } from "./mcp-approval-flow.ts";
import {
  callRoutineTool,
  dayBefore,
  lastToolResult,
  ownerInWarsaw,
  routineIdNamed,
  setUpRoutine,
  sqlIn,
  zone,
} from "./routine-flow.ts";

const multiTurnTimeout = { timeout: 30_000 };

const today = () => loggedPeriodOf(DateTime.nowUnsafe(), zone);

const isWeekend = (period: string) => [0, 6].includes(weekdayIndexOf(period));

const day = (days: number) => dayBefore(today(), days);

const askRoutines = async (
  userId: number,
  question: string,
  input: Record<string, unknown>
) => {
  scriptModel([{ callTool: routinesToolName, input }, { say: "Here." }]);
  await say(userId, question, fakeTelegram.sent.length);
  return lastToolResult();
};

const logEntries = (
  userId: number,
  text: string,
  entries: readonly Record<string, unknown>[]
) => callRoutineTool(userId, text, { op: "log", values: { entries } });

const queryMissesOf = (ownerId: string) =>
  sqlIn<{ kind: string; tracker_id: string | null }>(
    ownerId,
    "SELECT kind, tracker_id FROM query_misses ORDER BY recorded_at, kind"
  );

const trackerIdOf = async (ownerId: string, routineId: string) => {
  const [row] = await sqlIn<{ tracker_id: string }>(
    ownerId,
    "SELECT tracker_id FROM trackers WHERE routine_id = ?",
    routineId
  );
  return row?.tracker_id ?? "";
};

const ownerWithGym = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  await setUpRoutine(userId, {
    name: "Gym",
    checkInTime: "18:00",
    preset: "workout_set",
  });
  return { ownerId, gymId: await routineIdNamed(ownerId, "Gym") };
};

beforeEach(() => {
  resetFakes();
});

describe("the gym log", multiTurnTimeout, () => {
  it("logs bench 80x5x3 as a typed set with volume and estimated 1RM from code", async () => {
    const userId = 6601;
    const { ownerId, gymId } = await ownerWithGym(userId);
    const [version] = await sqlIn<{ fields: string }>(
      ownerId,
      "SELECT fields FROM tracker_versions"
    );
    expect(JSON.parse(version?.fields ?? "[]")).toStrictEqual([
      { key: "done", type: "done" },
      { key: "exercise", type: "text" },
      { key: "weight", type: "number", unit: "kg" },
      { key: "reps", type: "count" },
      { key: "sets", type: "count", optional: true },
    ]);

    await logEntries(userId, "bench 80x5x3", [
      {
        routineId: gymId,
        values: { exercise: "bench", weight: 80, reps: 5, sets: 3 },
      },
    ]);

    expect(lastToolResult()).toMatchObject({
      value: {
        logged: [
          {
            values: {
              exercise: "bench",
              weight: "80 kg",
              reps: 5,
              sets: 3,
              done: true,
            },
            fromCode: { volume: "1200 kg", e1rm: "93.33 kg" },
          },
        ],
      },
    });
    const [entry] = await sqlIn<{ values: string; record_state: string }>(
      ownerId,
      'SELECT "values", record_state FROM tracker_entries'
    );
    expect(JSON.parse(entry?.values ?? "{}")).toStrictEqual({
      exercise: "bench",
      weight: { amount: 80, unit: "kg" },
      reps: 5,
      sets: 3,
      done: true,
    });
    expect(entry?.record_state).toBe("confirmed");
  });

  it("answers best bench with a number from the query engine", async () => {
    const userId = 6602;
    const { gymId } = await ownerWithGym(userId);
    await logEntries(userId, "gym this week", [
      {
        routineId: gymId,
        period: dayBefore(today(), 4),
        values: { exercise: "Bench", weight: 80, reps: 5, sets: 3 },
      },
      {
        routineId: gymId,
        period: dayBefore(today(), 2),
        values: { exercise: "bench", weight: "200 lb", reps: 2 },
      },
      {
        routineId: gymId,
        period: dayBefore(today(), 2),
        values: { exercise: "squat", weight: 120, reps: 5, sets: 5 },
      },
    ]);

    const best = await askRoutines(userId, "best bench this year?", {
      op: "query",
      routineId: gymId,
      query: {
        aggregate: "best",
        field: "weight",
        from: dayBefore(today(), 30),
        where: [{ field: "exercise", op: "=", value: "bench" }],
      },
    });

    expect(best).toMatchObject({
      value: {
        aggregate: "best",
        field: "weight",
        unit: "kg",
        includesDrafts: false,
        result: { value: 90.72, period: dayBefore(today(), 2), rows: 2 },
      },
    });
  });
});

describe("questions about the records", multiTurnTimeout, () => {
  it("average sleep, weekdays against weekends", async () => {
    const userId = 6603;
    const ownerId = await ownerInWarsaw(userId);
    await setUpRoutine(userId, {
      name: "Sleep",
      checkInTime: "09:00",
      fields: [{ key: "hours", type: "duration", unit: "h" }],
    });
    const sleepId = await routineIdNamed(ownerId, "Sleep");
    const nights = [6, 7, 8, 6.5, 7.5, 9, 8.5].map((hours, index) => ({
      period: dayBefore(today(), index),
      hours,
    }));
    await logEntries(
      userId,
      "my sleep this week",
      nights.map(({ period, hours }) => ({
        routineId: sleepId,
        period,
        values: { hours: `${hours} h` },
      }))
    );
    const averageOf = (weekend: boolean) => {
      const hours = nights
        .filter(({ period }) => isWeekend(period) === weekend)
        .map((night) => night.hours);
      return (
        Math.round(
          (hours.reduce((total, value) => total + value, 0) / hours.length) *
            100
        ) / 100
      );
    };

    const answer = await askRoutines(
      userId,
      "average sleep, weekdays against weekends?",
      {
        op: "query",
        routineId: sleepId,
        query: {
          aggregate: "average",
          field: "hours",
          groupBy: { period: "weekpart" },
        },
      }
    );

    expect(answer).toMatchObject({
      value: {
        unit: "h",
        result: {
          groups: [
            { group: "weekday", value: averageOf(false), rows: 5 },
            { group: "weekend", value: averageOf(true), rows: 2 },
          ],
        },
      },
    });
  });

  it("do I read less on gym days?", async () => {
    const userId = 6604;
    const ownerId = await ownerInWarsaw(userId);
    await setUpRoutine(userId, {
      name: "Read",
      checkInTime: "21:00",
      fields: [{ key: "minutes", type: "duration" }],
    });
    await setUpRoutine(userId, { name: "Gym", checkInTime: "18:00" });
    const readId = await routineIdNamed(ownerId, "Read");
    const gymId = await routineIdNamed(ownerId, "Gym");
    await logEntries(userId, "last days", [
      { routineId: readId, period: day(1), values: { minutes: 10 } },
      { routineId: readId, period: day(2), values: { minutes: 40 } },
      { routineId: readId, period: day(3), values: { minutes: 20 } },
      { routineId: readId, period: day(4), values: { minutes: 30 } },
      { routineId: gymId, period: day(1), values: {} },
      { routineId: gymId, period: day(3), values: {} },
    ]);

    const answer = await askRoutines(userId, "do I read less on gym days?", {
      op: "query",
      routineId: readId,
      query: {
        aggregate: "average",
        field: "minutes",
        from: day(4),
        groupBy: { routineDays: gymId },
      },
    });

    expect(answer).toMatchObject({
      value: {
        unit: "min",
        result: {
          groups: [
            { group: "on Gym days", value: 15, rows: 2 },
            { group: "on other days", value: 35, rows: 2 },
          ],
        },
      },
    });
  });
});

describe("limits and query misses", multiTurnTimeout, () => {
  it("refuses a query over a limit with the reason", async () => {
    const userId = 6605;
    const { gymId } = await ownerWithGym(userId);

    const tooManyGroups = await askRoutines(userId, "each day since October?", {
      op: "query",
      routineId: gymId,
      query: {
        aggregate: "done_rate",
        from: dayBefore(today(), 60),
        groupBy: { period: "day" },
      },
    });
    expect(tooManyGroups).toMatchObject({
      value: { refused: expect.stringContaining("more than 50") },
    });

    const twoQueries = await askRoutines(userId, "best and average?", {
      op: "query",
      routineId: gymId,
      query: [{ aggregate: "count" }, { aggregate: "count" }],
    });
    expect(twoQueries).toMatchObject({
      value: { refused: expect.stringContaining("1 query for each call") },
    });

    const wrongField = await askRoutines(userId, "total steps?", {
      op: "query",
      routineId: gymId,
      query: { aggregate: "sum", field: "steps" },
    });
    expect(JSON.stringify(wrongField)).toContain("steps is not a field");
    expect(JSON.stringify(wrongField)).toContain("groupBy:");
  });

  it("counts only the entries up to the end of the range toward the read limit", async () => {
    const userId = 6607;
    const { ownerId, gymId } = await ownerWithGym(userId);
    const trackerId = await trackerIdOf(ownerId, gymId);
    await sqlIn(
      ownerId,
      `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 10000)
       INSERT INTO tracker_entries (entry_id, routine_id, tracker_id, tracker_version, period, "values", origin, record_state, trust_level, source_event_id, created_at)
       SELECT 'seed-' || i, ?, ?, 1, date('2030-01-01', '+' || (i % 365) || ' days'), '{"done":true}', 'words', 'confirmed', 'owner', 'seed', '2026-01-01T00:00:00.000Z' FROM n`,
      gymId,
      trackerId
    );
    await sqlIn(
      ownerId,
      `INSERT INTO tracker_entries (entry_id, routine_id, tracker_id, tracker_version, period, "values", origin, record_state, trust_level, source_event_id, created_at)
       VALUES ('seed-old', ?, ?, 1, '2025-03-02', '{"done":true}', 'words', 'confirmed', 'owner', 'seed', '2026-01-01T00:00:00.000Z')`,
      gymId,
      trackerId
    );

    const march = await askRoutines(userId, "gym days in March 2025?", {
      op: "query",
      routineId: gymId,
      query: { aggregate: "count", from: "2025-03-01", to: "2025-03-31" },
    });
    expect(march).toMatchObject({ value: { result: { value: 1 } } });

    const all = await askRoutines(userId, "gym days ever?", {
      op: "query",
      routineId: gymId,
      query: { aggregate: "count", to: "2030-12-31" },
    });
    expect(all).toMatchObject({
      value: { refused: expect.stringContaining("more than 10000 entries") },
    });
  });

  it("answers I cannot compute this yet and records only the miss kind", async () => {
    const userId = 6606;
    const { ownerId, gymId } = await ownerWithGym(userId);
    const trackerId = await trackerIdOf(ownerId, gymId);

    const streaks = await askRoutines(userId, "my streak each month?", {
      op: "query",
      routineId: gymId,
      query: { aggregate: "streak", groupBy: { period: "month" } },
    });
    expect(streaks).toMatchObject({
      value: { answer: "I cannot compute this yet" },
    });

    const median = await askRoutines(userId, "median bench weight?", {
      op: "cannot_compute",
      routineId: gymId,
      kind: "percentile_or_median",
    });
    expect(median).toMatchObject({
      value: { answer: "I cannot compute this yet" },
    });

    expect(await queryMissesOf(ownerId)).toStrictEqual([
      { kind: "streak_by_group", tracker_id: trackerId },
      { kind: "percentile_or_median", tracker_id: trackerId },
    ]);
    const columns = await sqlIn<{ name: string }>(
      ownerId,
      "SELECT name FROM pragma_table_info('query_misses') ORDER BY cid"
    );
    expect(columns.map(({ name }) => name)).toStrictEqual([
      "miss_id",
      "kind",
      "tracker_id",
      "recorded_at",
    ]);
  });
});
