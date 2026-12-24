import type { ProgressFrame } from "@repo/contracts/routine-progress";
import { DateTime, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-receipt-item-tool.ts";
import { periodGroupOf } from "../src/routine/metric-groups.ts";
import { loggedPeriodOf, periodsFrom } from "../src/routine/routine-period.ts";
import { monthWindow, weekWindow } from "../src/routine/routine-progress.ts";
import { routinesToolName } from "../src/routine/routine-tool-names.ts";
import { deviceClient } from "./device-client.ts";
import {
  fakeTelegram,
  fakeUntappedTools,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { press, say } from "./mcp-approval-flow.ts";
import {
  callRoutineTool,
  dayBefore,
  lastSentText,
  lastToolResult,
  longWait,
  ownerInWarsaw,
  routineIdNamed,
  setUpRoutine,
  sqlIn,
  zone,
} from "./routine-flow.ts";

const multiTurnTimeout = { timeout: 30_000 };

const today = () => loggedPeriodOf(DateTime.nowUnsafe(), zone);

const day = (days: number) => dayBefore(today(), days);

beforeEach(() => {
  resetFakes();
  fakeUntappedTools.add("undo_receipt_item");
});

const ownerWithReadingAndGym = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  await setUpRoutine(userId, { name: "Read", checkInTime: "21:00" });
  await setUpRoutine(userId, {
    name: "Gym",
    checkInTime: "18:00",
    preset: "workout_set",
  });
  const readId = await routineIdNamed(ownerId, "Read");
  const gymId = await routineIdNamed(ownerId, "Gym");
  await callRoutineTool(userId, "read and gym", {
    op: "log",
    values: {
      entries: [
        { routineId: readId, period: day(0), values: { done: true } },
        { routineId: readId, period: day(1), values: { done: true } },
        { routineId: readId, period: day(9), values: { done: true } },
        {
          routineId: gymId,
          period: day(0),
          values: { exercise: "bench", weight: 80, reps: 5, sets: 3 },
        },
        {
          routineId: gymId,
          period: day(15),
          values: { exercise: "squat", weight: "200 lb", reps: 5 },
        },
      ],
    },
  });
  return { ownerId, readId, gymId };
};

const decodeGroupsOutput = Schema.decodeUnknownSync(
  Schema.Struct({
    value: Schema.Struct({
      result: Schema.Struct({
        groups: Schema.Array(
          Schema.Struct({
            group: Schema.String,
            value: Schema.NullOr(Schema.Finite),
            doneDays: Schema.optionalKey(Schema.Int),
          })
        ),
      }),
    }),
  })
);

const queriedGroups = async (
  userId: number,
  routineId: string,
  query: Record<string, unknown>
) => {
  scriptModel([
    { callTool: routinesToolName, input: { op: "query", routineId, query } },
    { say: "Here." },
  ]);
  await say(userId, "how am I doing?", fakeTelegram.sent.length);
  return decodeGroupsOutput(lastToolResult()).value.result.groups;
};

const undoLastChange = async (userId: number, ownerId: string) => {
  const [undo] = await sqlIn<{ sequence: number }>(
    ownerId,
    "SELECT sequence FROM receipt_undos WHERE listed = 1 ORDER BY sequence DESC LIMIT 1"
  );
  scriptModel([
    {
      callTool: undoReceiptItemToolName,
      input: { itemId: `u${undo?.sequence ?? 0}` },
    },
    { say: "Undone." },
  ]);
  await say(userId, "undo that", fakeTelegram.sent.length);
};

interface ShownWindow {
  readonly routineId: string;
  readonly metricId: string;
  readonly label: string;
}

const windowOf = (
  frame: ProgressFrame,
  { routineId, metricId, label }: ShownWindow
) =>
  frame.routines
    .find((routine) => routine.routineId === routineId)
    ?.metrics.find((metric) => metric.metricId === metricId)
    ?.windows.find((window) => window.label === label);

interface ProgressOfOwner {
  readonly userId: number;
  readonly progress: ProgressFrame;
  readonly readId: string;
  readonly gymId: string;
}

const expectQueryNumbers = async (
  { userId, progress, readId, gymId }: ProgressOfOwner,
  window: typeof weekWindow
) => {
  const from = window.fromOf(today());
  const range = { from, to: today(), groupBy: { period: window.group } };
  const shownGroups = [
    ...new Set(
      periodsFrom(from, today()).map((period) =>
        periodGroupOf(window.group, period)
      )
    ),
  ];
  const readGroups = await queriedGroups(userId, readId, {
    aggregate: "done_rate",
    ...range,
  });
  expect(
    windowOf(progress, {
      routineId: readId,
      metricId: "done-days",
      label: window.label,
    })?.values
  ).toStrictEqual(readGroups.map((group) => group.doneDays));
  const volumeGroups = await queriedGroups(userId, gymId, {
    aggregate: "sum",
    field: "volume",
    ...range,
  });
  const volumeByGroup = new Map(
    volumeGroups.map((group) => [group.group, group.value])
  );
  expect(
    windowOf(progress, {
      routineId: gymId,
      metricId: "volume",
      label: window.label,
    })?.values
  ).toStrictEqual(shownGroups.map((group) => volumeByGroup.get(group) ?? 0));
};

describe("the progress screen of the app", multiTurnTimeout, () => {
  it("shows each Routine with its pinned Metrics, with the numbers of the query engine", async () => {
    const userId = 6701;
    const { ownerId, readId, gymId } = await ownerWithReadingAndGym(userId);
    const client = await deviceClient(ownerId);

    const progress = await client.readProgress();

    expect(
      progress.routines.map(({ name, state, metrics }) => ({
        name,
        state,
        metrics: metrics.map(({ metricId, unit, windows }) => ({
          metricId,
          unit,
          windows: windows.map(({ label }) => label),
        })),
      }))
    ).toStrictEqual([
      {
        name: "Read",
        state: "active",
        metrics: [
          { metricId: "done-days", unit: "days", windows: ["Week", "Month"] },
        ],
      },
      {
        name: "Gym",
        state: "active",
        metrics: [
          { metricId: "done-days", unit: "days", windows: ["Week", "Month"] },
          { metricId: "volume", unit: "kg", windows: ["Week", "Month"] },
        ],
      },
    ]);

    await expectQueryNumbers({ userId, progress, readId, gymId }, weekWindow);
    await expectQueryNumbers({ userId, progress, readId, gymId }, monthWindow);

    const week = windowOf(progress, {
      routineId: gymId,
      metricId: "volume",
      label: "Week",
    });
    expect(week?.values.at(-1)).toBe(1200);
    expect(week?.delta).toBe("+1200 vs last week");
  });

  it("shows the Metrics that the Owner pins and unpins in words, an undo brings back the code defaults, and a pause keeps the pins", async () => {
    const userId = 6703;
    const { ownerId, readId, gymId } = await ownerWithReadingAndGym(userId);
    const client = await deviceClient(ownerId);
    const namesOf = async (routineId: string) => {
      const { routines } = await client.readProgress();
      return routines
        .find((routine) => routine.routineId === routineId)
        ?.metrics.map(({ name }) => name);
    };

    const pinSquatSets = (version: number) =>
      callRoutineTool(userId, "show my squat sets in place of the volume", {
        op: "change",
        values: {
          routineId: gymId,
          version,
          unpin: ["volume"],
          pin: [
            {
              name: "Squat sets",
              query: {
                aggregate: "count",
                where: [{ field: "exercise", op: "=", value: "squat" }],
              },
            },
          ],
        },
      });

    await pinSquatSets(1);

    expect(JSON.stringify(lastToolResult())).toContain(
      "Squat sets: count where exercise = squat"
    );
    expect(await namesOf(gymId)).toStrictEqual(["Done days", "Squat sets"]);
    expect(await namesOf(readId)).toStrictEqual(["Done days"]);
    const month = windowOf(await client.readProgress(), {
      routineId: gymId,
      metricId: "squat-sets",
      label: "Month",
    });
    expect(month?.values.reduce((total, value) => total + value, 0)).toBe(1);

    await undoLastChange(userId, ownerId);
    expect(await namesOf(gymId)).toStrictEqual(["Done days", "Volume"]);

    await pinSquatSets(3);
    await callRoutineTool(userId, "pause the gym", {
      op: "pause",
      values: { routineId: gymId, version: 4 },
    });
    expect(await namesOf(gymId)).toStrictEqual(["Done days", "Squat sets"]);
  });

  it("refuses a pin that cannot give a number for each week, and changes nothing", async () => {
    const userId = 6704;
    const { ownerId, gymId } = await ownerWithReadingAndGym(userId);

    await callRoutineTool(userId, "unpin the steps", {
      op: "change",
      values: {
        routineId: gymId,
        version: 1,
        unpin: ["Steps"],
      },
    });
    expect(JSON.stringify(lastToolResult())).toContain(
      "Steps is not a pinned Metric"
    );

    await callRoutineTool(userId, "pin my streak and my last exercise", {
      op: "change",
      values: {
        routineId: gymId,
        version: 1,
        pin: [
          { name: "Streak", query: { aggregate: "streak" } },
          {
            name: "Last exercise",
            query: { aggregate: "last", field: "exercise" },
          },
        ],
      },
    });
    const refused = JSON.stringify(lastToolResult());
    expect(refused).toContain("Streak: a streak has no groups");
    expect(refused).toContain(
      "Last exercise: last of exercise is not a number"
    );
    expect(
      await sqlIn(
        ownerId,
        "SELECT current_version FROM routines WHERE routine_id = ?",
        gymId
      )
    ).toEqual([{ current_version: 1 }]);
  });

  it("drops a forgotten Routine from the progress", async () => {
    const userId = 6702;
    const { ownerId, readId, gymId } = await ownerWithReadingAndGym(userId);
    const client = await deviceClient(ownerId);
    const before = await client.readProgress();
    expect(before.routines).toHaveLength(2);

    scriptModel([
      {
        callTool: forgetPreviewToolName,
        input: { noteIds: [], profileEntryIds: [], routineIds: [readId] },
      },
      { say: "Tap Approve to delete it." },
    ]);
    await say(userId, "forget my reading habit", fakeTelegram.sent.length);
    const [preview] = await sqlIn<{
      pending_approval_id: string;
      channel_message_id: string;
    }>(
      ownerId,
      "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE kind = 'forget_plan' AND channel_message_id IS NOT NULL"
    );
    await press(
      userId,
      `approve:${preview?.pending_approval_id ?? ""}`,
      Number(preview?.channel_message_id)
    );
    await vi.waitFor(
      () =>
        expect(lastSentText()).toContain(
          "1 Routine, with the check-ins and logged days"
        ),
      longWait
    );

    const progress = await client.readProgress();

    expect(progress.routines.map(({ routineId }) => routineId)).toStrictEqual([
      gymId,
    ]);
  });
});
