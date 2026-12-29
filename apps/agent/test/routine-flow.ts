import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { expect, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { localPeriodOf } from "../src/routine/routine-period.ts";
import { changeRoutineToolName } from "../src/routine/routine-tool-names.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { fakeModel, fakeTelegram, scriptModel } from "./fakes.ts";
import { agentOf, press, say } from "./mcp-approval-flow.ts";
import { addOwner } from "./telegram-requests.ts";

export const timeZone = "Europe/Warsaw";
export const routineName = "Read 20 minutes";

export const zone = DateTime.zoneMakeNamedUnsafe(timeZone);

export const localClockMinutesAgo = (minutes: number) => {
  const { hour, minute } = DateTime.toParts(
    DateTime.setZone(DateTime.subtract(DateTime.nowUnsafe(), { minutes }), zone)
  );
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
};

export const checkInPeriod = () =>
  localPeriodOf(DateTime.subtract(DateTime.nowUnsafe(), { minutes: 1 }), zone);

export const longWait = { timeout: 10_000 };

export const sqlIn = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string,
  ...bindings: SqlStorageValue[]
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query, ...bindings).toArray()
  );

export const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<A, E, OwnerPreferences>
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

export const setQuietHours = (ownerId: string, start: string, end: string) =>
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

export const lastSentText = () => fakeTelegram.sent.at(-1)?.body.text ?? "";

export const ownerInWarsaw = async (userId: number) => {
  const ownerId = await addOwner(userId);
  scriptModel([
    { callTool: settingsToolName, input: { op: "time_zone", timeZone } },
    { say: "Done" },
  ]);
  await say(userId, "I live in Warsaw", 0);
  await setQuietHours(
    ownerId,
    localClockMinutesAgo(-120),
    localClockMinutesAgo(-180)
  );
  return ownerId;
};

export const callRoutineTool = async (
  userId: number,
  text: string,
  input: { readonly op: string; readonly values: Record<string, unknown> }
) => {
  scriptModel([{ callTool: changeRoutineToolName, input }, { say: "Done." }]);
  await say(userId, text, fakeTelegram.sent.length);
};

export const setUpRoutine = (userId: number, values: Record<string, unknown>) =>
  callRoutineTool(userId, "help me with a habit", { op: "set_up", values });

export const ownerWithRoutine = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  await setUpRoutine(userId, {
    name: routineName,
    checkInTime: localClockMinutesAgo(1),
  });
  return ownerId;
};

export const routineIdNamed = async (ownerId: string, name: string) => {
  const [row] = await sqlIn<{ routine_id: string }>(
    ownerId,
    "SELECT routine_id FROM routines WHERE name = ?",
    name
  );
  return row?.routine_id ?? "";
};

export const lastToolResult = () => {
  const prompt = fakeModel.doGenerateCalls.at(-1)?.prompt ?? [];
  const results = prompt.flatMap((message) =>
    message.role === "tool" ? message.content : []
  );
  const last = results.at(-1);
  return last?.type === "tool-result" ? last.output : undefined;
};

export const countOf = async (ownerId: string, table: string) => {
  const [row] = await sqlIn<{ total: number }>(
    ownerId,
    `SELECT count(*) AS total FROM ${table}`
  );
  return row?.total ?? 0;
};

export const checkInStateOf = async (ownerId: string) => {
  const schedule = await checkInScheduleOf(ownerId);
  return schedule?.state;
};

export const checkInScheduleOf = async (ownerId: string) => {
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

export const secondsAgo = (seconds: number) =>
  DateTime.formatIso(DateTime.subtract(DateTime.nowUnsafe(), { seconds }));

export const fireCheckIn = async (ownerId: string) => {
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

export const checkInApprovalOf = async (ownerId: string) => {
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

export const tapChoice = async (
  userId: number,
  ownerId: string,
  choice: number
) => {
  const approval = await vi.waitFor(async () => {
    const newest = await checkInApprovalOf(ownerId);
    expect(newest?.channel_message_id).toEqual(expect.any(String));
    return newest;
  });
  await press(
    userId,
    `choose${choice}:${approval?.pending_approval_id ?? ""}`,
    Number(approval?.channel_message_id)
  );
};

export const entriesOf = (ownerId: string) =>
  sqlIn<{ period: string; values: string; record_state: string }>(
    ownerId,
    'SELECT period, "values", record_state FROM tracker_entries ORDER BY period'
  );

export const seedDoneDays = async (
  ownerId: string,
  periods: readonly string[]
) => {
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

export const dayBefore = (period: string, days: number) =>
  DateTime.formatIsoDate(
    DateTime.subtract(DateTime.makeUnsafe(`${period}T00:00:00Z`), { days })
  );
