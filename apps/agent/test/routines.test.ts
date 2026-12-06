import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { setTimeZoneToolName } from "../src/preferences/set-time-zone-tool.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-receipt-item-tool.ts";
import { changeRoutineToolName } from "../src/routine/change-routine-tool-name.ts";
import { localPeriodOf, periodText } from "../src/routine/routine-period.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { agentOf, press, say } from "./mcp-approval-flow.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const timeZone = "Europe/Warsaw";
const routineName = "Read 20 minutes";

const zone = DateTime.zoneMakeNamedUnsafe(timeZone);

const localClockMinutesAgo = (minutes: number) => {
  const { hour, minute } = DateTime.toParts(
    DateTime.setZone(DateTime.subtract(DateTime.nowUnsafe(), { minutes }), zone)
  );
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
};

const checkInPeriod = () =>
  localPeriodOf(DateTime.subtract(DateTime.nowUnsafe(), { minutes: 1 }), zone);

const longWait = { timeout: 10_000 };

const sqlIn = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string,
  ...bindings: SqlStorageValue[]
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query, ...bindings).toArray()
  );

const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<A, E, OwnerPreferences>
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const setQuietHours = (ownerId: string, start: string, end: string) =>
  inAgent(
    ownerId,
    OwnerPreferences.pipe(
      Effect.flatMap((preferences) =>
        preferences.setQuietHours(
          { start, end },
          defaultBehaviorConfig.quietHours,
          "test-setup"
        )
      )
    )
  );

const lastSentText = () => fakeTelegram.sent.at(-1)?.body.text ?? "";

const ownerWithRoutine = async (userId: number) => {
  const ownerId = await addOwner(userId);
  scriptModel([
    { callTool: setTimeZoneToolName, input: { timeZone } },
    { say: "Done" },
  ]);
  await say(userId, "I live in Warsaw", 0);
  await setQuietHours(
    ownerId,
    localClockMinutesAgo(-120),
    localClockMinutesAgo(-180)
  );
  scriptModel([
    {
      callTool: changeRoutineToolName,
      input: {
        op: "set_up",
        values: { name: routineName, checkInTime: localClockMinutesAgo(1) },
      },
    },
    { say: "I set it up." },
  ]);
  await say(userId, "help me read 20 minutes a day", fakeTelegram.sent.length);
  return ownerId;
};

const countOf = async (ownerId: string, table: string) => {
  const [row] = await sqlIn<{ total: number }>(
    ownerId,
    `SELECT count(*) AS total FROM ${table}`
  );
  return row?.total ?? 0;
};

const checkInStateOf = async (ownerId: string) => {
  const schedule = await checkInScheduleOf(ownerId);
  return schedule?.state;
};

const checkInScheduleOf = async (ownerId: string) => {
  const [row] = await sqlIn<{
    schedule_id: string;
    state: string;
    next_due_at: string;
  }>(
    ownerId,
    "SELECT schedule_id, state, next_due_at FROM schedules WHERE action = 'check_in'"
  );
  return row;
};

const secondsAgo = (seconds: number) =>
  DateTime.formatIso(DateTime.subtract(DateTime.nowUnsafe(), { seconds }));

const fireCheckIn = async (ownerId: string) => {
  await sqlIn(
    ownerId,
    "UPDATE schedules SET next_due_at = ? WHERE action = 'check_in'",
    secondsAgo(5)
  );
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );
  await vi.waitFor(
    async () =>
      expect(
        await sqlIn(
          ownerId,
          "SELECT event_id FROM inbox_events WHERE kind = 'ScheduleFired' AND state = 'pending'"
        )
      ).toEqual([]),
    longWait
  );
};

const checkInApprovalOf = async (ownerId: string) => {
  const [row] = await sqlIn<{
    pending_approval_id: string;
    channel_message_id: string | null;
    state: string;
  }>(
    ownerId,
    "SELECT pending_approval_id, channel_message_id, state FROM pending_approvals WHERE kind = 'choice_proposal' ORDER BY position DESC LIMIT 1"
  );
  return row;
};

const tapChoice = async (userId: number, ownerId: string, choice: number) => {
  const approval = await checkInApprovalOf(ownerId);
  await press(
    userId,
    `choose${choice}:${approval?.pending_approval_id ?? ""}`,
    Number(approval?.channel_message_id)
  );
};

const entriesOf = (ownerId: string) =>
  sqlIn<{ period: string; values: string; record_state: string }>(
    ownerId,
    'SELECT period, "values", record_state FROM tracker_entries ORDER BY period'
  );

const seedDoneDays = async (ownerId: string, periods: readonly string[]) => {
  const [routine] = await sqlIn<{ routine_id: string; tracker_id: string }>(
    ownerId,
    "SELECT routine_id, tracker_id FROM trackers"
  );
  await Promise.all(
    periods.map((period) =>
      sqlIn(
        ownerId,
        "INSERT INTO tracker_entries (entry_id, routine_id, tracker_id, tracker_version, period, \"values\", origin, record_state, trust_level, source_event_id, created_at) VALUES (?, ?, ?, 1, ?, '{\"done\":true}', 'check_in', 'confirmed', 'owner', 'seed', ?)",
        `seed-${period}`,
        routine?.routine_id ?? "",
        routine?.tracker_id ?? "",
        period,
        secondsAgo(60)
      )
    )
  );
};

const dayBefore = (period: string, days: number) =>
  DateTime.formatIsoDate(
    DateTime.subtract(DateTime.makeUnsafe(`${period}T00:00:00Z`), { days })
  );

beforeEach(() => {
  resetFakes();
});

const multiTurnTimeout = { timeout: 30_000 };

describe("a Routine set up in an owner Turn", multiTurnTimeout, () => {
  it("makes the Routine, its Tracker, and its daily Check-in Schedule, with a saved Receipt line and no card", async () => {
    const ownerId = await ownerWithRoutine(6101);

    expect(lastSentText()).toContain(
      `Routine set: ${routineName}, check-in daily`
    );
    expect(await countOf(ownerId, "routines")).toBe(1);
    expect(await countOf(ownerId, "trackers")).toBe(1);
    expect(await countOf(ownerId, "tracker_versions")).toBe(1);
    expect(await countOf(ownerId, "pending_approvals")).toBe(0);
    expect(await checkInStateOf(ownerId)).toBe("active");
  });

  it("lists the active Routine in the Owner Context Block of the next Turn", async () => {
    const userId = 6102;
    await ownerWithRoutine(userId);
    scriptModel([{ say: "Sure" }]);
    await say(userId, "hi", fakeTelegram.sent.length);

    const prompt = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
    expect(prompt).toContain("The active Routines of the Owner");
    expect(prompt).toContain(routineName);
  });

  it("is removed with its Check-in by an undo in words", async () => {
    const userId = 6103;
    const ownerId = await ownerWithRoutine(userId);
    const [undo] = await sqlIn<{ sequence: number }>(
      ownerId,
      "SELECT sequence FROM receipt_undos WHERE listed = 1 ORDER BY sequence DESC LIMIT 1"
    );
    scriptModel([
      {
        callTool: undoReceiptItemToolName,
        input: { itemId: `u${undo?.sequence ?? 0}` },
      },
      { say: "Removed." },
    ]);
    await say(userId, "undo that", fakeTelegram.sent.length);

    expect(lastSentText()).toContain("Undone: Routine removed");
    expect(await countOf(ownerId, "routines")).toBe(0);
    expect(await countOf(ownerId, "trackers")).toBe(0);
    expect(await checkInStateOf(ownerId)).toBe("cancelled");
  });

  it("waits for a tap and changes nothing when the Turn holds forwarded text", async () => {
    const userId = 6104;
    const ownerId = await addOwner(userId);
    scriptModel([
      { callTool: setTimeZoneToolName, input: { timeZone } },
      { say: "Done" },
    ]);
    await say(userId, "I live in Warsaw", 0);
    scriptModel([
      {
        callTool: changeRoutineToolName,
        input: {
          op: "set_up",
          values: { name: "Gym", checkInTime: "07:00" },
        },
      },
      { say: "It waits for your tap." },
    ]);
    const sentBefore = fakeTelegram.sent.length;
    await telegramWebhook(
      textUpdate({
        fromUserId: userId,
        text: "Set up a gym habit for me",
        forwardOrigin: { type: "hidden_user", sender_user_name: "Ana Kowal" },
      })
    );
    await vi.waitFor(() =>
      expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore)
    );

    await vi.waitFor(async () =>
      expect(
        await sqlIn<{ tool_name: string; state: string }>(
          ownerId,
          "SELECT tool_name, state FROM pending_approvals"
        )
      ).toEqual([{ tool_name: changeRoutineToolName, state: "pending" }])
    );
    expect(await countOf(ownerId, "routines")).toBe(0);
  });
});

describe("a Check-in", multiTurnTimeout, () => {
  it("sends Done and Skip buttons with no model call, and a tap logs one confirmed entry with a code line from the query engine", async () => {
    const userId = 6201;
    const ownerId = await ownerWithRoutine(userId);
    const period = checkInPeriod();
    await seedDoneDays(ownerId, [dayBefore(period, 1), dayBefore(period, 2)]);
    const modelCalls = fakeModel.doGenerateCalls.length;
    const sentBefore = fakeTelegram.sent.length;

    await fireCheckIn(ownerId);

    const sent = fakeTelegram.sent.slice(sentBefore);
    expect(sent.map(({ body }) => body.text)).toContain(
      `Check-in: ${routineName}, ${periodText(period)}. Did you do it?`
    );
    expect(
      sent.flatMap(
        ({ body }) =>
          body.reply_markup?.inline_keyboard.flat().map(({ text }) => text) ??
          []
      )
    ).toEqual(["Done", "Skip"]);

    await tapChoice(userId, ownerId, 0);

    await vi.waitFor(
      () =>
        expect(lastSentText()).toMatch(
          new RegExp(
            `^Logged: ${routineName}, ${periodText(period)}\\. Streak 3, \\d of \\d this week\\.$`,
            "u"
          )
        ),
      longWait
    );
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);
    const entries = await entriesOf(ownerId);
    expect(entries.filter((entry) => entry.period === period)).toEqual([
      { period, values: '{"done":true}', record_state: "confirmed" },
    ]);
  });

  it("writes nothing for a second tap of the same period", async () => {
    const userId = 6202;
    const ownerId = await ownerWithRoutine(userId);
    await fireCheckIn(ownerId);
    await tapChoice(userId, ownerId, 1);
    await vi.waitFor(
      () => expect(lastSentText()).toMatch(/^Skipped: /u),
      longWait
    );
    const sentAfterFirstTap = fakeTelegram.sent.length;

    await tapChoice(userId, ownerId, 0);

    expect(await entriesOf(ownerId)).toEqual([
      {
        period: checkInPeriod(),
        values: '{"done":false}',
        record_state: "confirmed",
      },
    ]);
    expect(fakeTelegram.sent).toHaveLength(sentAfterFirstTap);
  });

  it("holds in Quiet Hours and sends nothing", async () => {
    const userId = 6203;
    const ownerId = await ownerWithRoutine(userId);
    await setQuietHours(
      ownerId,
      localClockMinutesAgo(60),
      localClockMinutesAgo(-60)
    );
    const sentBefore = fakeTelegram.sent.length;

    await fireCheckIn(ownerId);

    expect(fakeTelegram.sent).toHaveLength(sentBefore);
    expect(await countOf(ownerId, "pending_approvals")).toBe(0);
    const schedule = await checkInScheduleOf(ownerId);
    expect(
      DateTime.isGreaterThan(
        DateTime.makeUnsafe(schedule?.next_due_at ?? ""),
        DateTime.nowUnsafe()
      )
    ).toBe(true);
  });

  it("sends nothing when the send Budget of the day is spent", async () => {
    const userId = 6204;
    const ownerId = await ownerWithRoutine(userId);
    await inAgent(
      ownerId,
      OwnerPreferences.pipe(
        Effect.flatMap((preferences) =>
          preferences.setProactiveMessageBudget(
            0,
            defaultBehaviorConfig.proactiveMessageBudget,
            "test-setup"
          )
        )
      )
    );
    const sentBefore = fakeTelegram.sent.length;

    await fireCheckIn(ownerId);

    expect(fakeTelegram.sent).toHaveLength(sentBefore);
    expect(await countOf(ownerId, "pending_approvals")).toBe(0);
    expect(await checkInStateOf(ownerId)).toBe("active");
  });
});

describe("a Forget of a Routine", multiTurnTimeout, () => {
  it("deletes every row of the Routine tables and cancels its Check-in", async () => {
    const userId = 6301;
    const ownerId = await ownerWithRoutine(userId);
    await fireCheckIn(ownerId);
    await tapChoice(userId, ownerId, 0);
    await vi.waitFor(
      () => expect(lastSentText()).toMatch(/^Logged: /u),
      longWait
    );
    const [routine] = await sqlIn<{ routine_id: string }>(
      ownerId,
      "SELECT routine_id FROM routines"
    );
    scriptModel([
      {
        callTool: forgetPreviewToolName,
        input: {
          noteIds: [],
          profileEntryIds: [],
          routineIds: [routine?.routine_id ?? ""],
        },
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

    const previewText = fakeTelegram.sent
      .map(({ body }) => body.text)
      .findLast((text) => text.includes("I will delete this for good"));
    expect(previewText).toContain(
      `- 1 Routine: "${routineName}", with the Trackers, logged days, and check-ins.`
    );
    expect(previewText).toContain("and 1 Routine check-in.");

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
    const tables = [
      "routines",
      "routine_versions",
      "trackers",
      "tracker_versions",
      "tracker_entries",
      "check_in_answers",
    ];
    const counts = await Promise.all(
      tables.map(async (table) => [table, await countOf(ownerId, table)])
    );
    expect(Object.fromEntries(counts)).toEqual(
      Object.fromEntries(tables.map((table) => [table, 0]))
    );
    expect(await checkInScheduleOf(ownerId)).toBeUndefined();
  });
});
