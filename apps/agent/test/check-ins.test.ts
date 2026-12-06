import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import {
  localPeriodOf,
  loggedPeriodOf,
  periodText,
} from "../src/routine/routine-period.ts";
import { routinesToolName } from "../src/routine/routine-tool-names.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { agentOf, press, say } from "./mcp-approval-flow.ts";
import {
  callRoutineTool,
  checkInPeriod,
  countOf,
  dayBefore,
  entriesOf,
  fireCheckIn,
  inAgent,
  lastSentText,
  lastToolResult,
  localClockMinutesAgo,
  longWait,
  ownerWithRoutine,
  routineIdNamed,
  routineName,
  secondsAgo,
  seedDoneDays,
  setUpRoutine,
  sqlIn,
  tapChoice,
  zone,
} from "./routine-flow.ts";

beforeEach(() => {
  resetFakes();
});

const multiTurnTimeout = { timeout: 30_000 };

const choices = { done: 0, skip: 1, later: 2, tomorrow: 3 } as const;

const nudgeLine = "The last 2 check-ins had no answer, and that is fine.";

const buttonsOf = (from: number) =>
  fakeTelegram.sent
    .slice(from)
    .flatMap(
      ({ body }) =>
        body.reply_markup?.inline_keyboard.flat().map(({ text }) => text) ?? []
    );

const sentTextsFrom = (from: number) =>
  fakeTelegram.sent.slice(from).map(({ body }) => body.text);

const setUpBeforeCheckInSeconds = 5 * 60;

const routineSetUpDaysAgo = async (ownerId: string, days: number) => {
  await sqlIn(
    ownerId,
    "UPDATE routine_versions SET created_at = ?",
    secondsAgo(days * 24 * 60 * 60 + setUpBeforeCheckInSeconds)
  );
};

const waitForFiredSchedules = (ownerId: string) =>
  vi.waitFor(
    async () =>
      expect(
        await sqlIn(
          ownerId,
          "SELECT event_id FROM inbox_events WHERE kind = 'ScheduleFired' AND state = 'pending'"
        )
      ).toEqual([]),
    longWait
  );

const fireSchedule = async (ownerId: string, scheduleId: string) => {
  await sqlIn(
    ownerId,
    "UPDATE schedules SET next_due_at = ? WHERE schedule_id = ?",
    secondsAgo(5),
    scheduleId
  );
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );
  await waitForFiredSchedules(ownerId);
};

interface SentProposal extends Record<string, SqlStorageValue> {
  readonly pending_approval_id: string;
  readonly channel_message_id: string;
}

const tapDoneAndWait = async (
  userId: number,
  proposal: SentProposal | undefined
) => {
  const sentBeforeTap = fakeTelegram.sent.length;
  await press(
    userId,
    `choose${choices.done}:${proposal?.pending_approval_id ?? ""}`,
    Number(proposal?.channel_message_id)
  );
  await vi.waitFor(
    () =>
      expect(
        sentTextsFrom(sentBeforeTap).some((text) => text.startsWith("Logged: "))
      ).toBe(true),
    longWait
  );
};

const snoozedCheckInsOf = (ownerId: string) =>
  sqlIn<{ schedule_id: string; text: string; next_due_at: string }>(
    ownerId,
    "SELECT schedule_id, text, next_due_at FROM schedules WHERE action = 'check_in' AND state = 'active' AND instr(text, '/') > 0"
  );

const spendSendBudget = (ownerId: string) =>
  inAgent(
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

describe("the condition only if not logged today", multiTurnTimeout, () => {
  it("sends no Check-in after an entry for that day, and sends one when the condition is off", async () => {
    const userId = 6501;
    const ownerId = await ownerWithRoutine(userId);
    const routineId = await routineIdNamed(ownerId, routineName);
    await seedDoneDays(ownerId, [checkInPeriod()]);
    const modelCalls = fakeModel.doGenerateCalls.length;
    let sentBefore = fakeTelegram.sent.length;

    await fireCheckIn(ownerId);

    expect(fakeTelegram.sent).toHaveLength(sentBefore);
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);

    await callRoutineTool(userId, "ask me even when I logged", {
      op: "change",
      values: { routineId, version: 1, onlyIfNotLogged: false },
    });
    sentBefore = fakeTelegram.sent.length;

    await fireCheckIn(ownerId);

    expect(sentTextsFrom(sentBefore)).toContain(
      `Check-in: ${routineName}, ${periodText(checkInPeriod())}. Did you do it?`
    );
  });
});

describe("Check-ins due together", multiTurnTimeout, () => {
  it("come as one Proactive Message with buttons for each, and each tap logs its own Routine", async () => {
    const userId = 6511;
    const ownerId = await ownerWithRoutine(userId);
    await setUpRoutine(userId, {
      name: "Stretch",
      checkInTime: localClockMinutesAgo(1),
    });
    const period = checkInPeriod();
    const modelCalls = fakeModel.doGenerateCalls.length;
    const sentBefore = fakeTelegram.sent.length;

    await fireCheckIn(ownerId);

    const texts = sentTextsFrom(sentBefore);
    const merged = texts.find((text) => text.startsWith("Check-ins:"));
    expect(merged).toContain(`- ${routineName}, ${periodText(period)}`);
    expect(merged).toContain(`- Stretch, ${periodText(period)}`);
    expect(merged).toContain("Did you do them?");
    expect(buttonsOf(sentBefore)).toEqual([
      "Done",
      "Skip",
      "Later",
      "Tomorrow",
      "Done",
      "Skip",
      "Later",
      "Tomorrow",
    ]);
    expect(await countOf(ownerId, "proactive_messages")).toBe(1);
    const schedules = await sqlIn<{ next_due_at: string }>(
      ownerId,
      "SELECT next_due_at FROM schedules WHERE action = 'check_in'"
    );
    expect(schedules).toHaveLength(2);
    for (const { next_due_at } of schedules) {
      expect(
        DateTime.isGreaterThan(
          DateTime.makeUnsafe(next_due_at),
          DateTime.nowUnsafe()
        )
      ).toBe(true);
    }

    const proposals = await sqlIn<SentProposal>(
      ownerId,
      "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE kind = 'choice_proposal' ORDER BY position"
    );
    expect(proposals).toHaveLength(2);
    const [first, second] = proposals;
    await tapDoneAndWait(userId, first);
    await tapDoneAndWait(userId, second);
    const logged = await sqlIn<{ name: string }>(
      ownerId,
      "SELECT routines.name FROM tracker_entries JOIN routines USING (routine_id) WHERE period = ? ORDER BY routines.name",
      period
    );
    expect(logged).toEqual([{ name: routineName }, { name: "Stretch" }]);
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);
  });
});

describe("the snooze chips", multiTurnTimeout, () => {
  it("move the Check-in with Later and Tomorrow and keep its period, with no model call", async () => {
    const userId = 6521;
    const ownerId = await ownerWithRoutine(userId);
    const routineId = await routineIdNamed(ownerId, routineName);
    const period = checkInPeriod();
    const modelCalls = fakeModel.doGenerateCalls.length;
    await fireCheckIn(ownerId);

    await tapChoice(userId, ownerId, choices.later);

    await vi.waitFor(
      () =>
        expect(lastSentText()).toBe(
          `Moved: ${routineName}, ${periodText(period)}. I will ask again in 2 hours.`
        ),
      longWait
    );
    const [later] = await snoozedCheckInsOf(ownerId);
    expect(later?.text).toBe(`${routineId}/${period}`);
    const laterInMinutes =
      (DateTime.toEpochMillis(DateTime.makeUnsafe(later?.next_due_at ?? "")) -
        Date.now()) /
      60_000;
    expect(laterInMinutes).toBeGreaterThan(110);
    expect(laterInMinutes).toBeLessThanOrEqual(120);

    let sentBefore = fakeTelegram.sent.length;
    await fireSchedule(ownerId, later?.schedule_id ?? "");
    expect(sentTextsFrom(sentBefore)).toContain(
      `Check-in: ${routineName}, ${periodText(period)}. Did you do it?`
    );

    await tapChoice(userId, ownerId, choices.tomorrow);

    await vi.waitFor(
      () => expect(lastSentText()).toMatch(/^Moved: .* tomorrow at /u),
      longWait
    );
    const [tomorrow] = await snoozedCheckInsOf(ownerId);
    expect(tomorrow?.text).toBe(`${routineId}/${period}`);
    const tomorrowDue = DateTime.makeUnsafe(tomorrow?.next_due_at ?? "");
    const hoursAhead =
      (DateTime.toEpochMillis(tomorrowDue) - Date.now()) / (60 * 60 * 1000);
    expect(hoursAhead).toBeGreaterThan(0);
    expect(hoursAhead).toBeLessThanOrEqual(48);
    expect(
      localPeriodOf(tomorrowDue, zone) >=
        dayBefore(loggedPeriodOf(DateTime.nowUnsafe(), zone), -1)
    ).toBe(true);

    sentBefore = fakeTelegram.sent.length;
    await fireSchedule(ownerId, tomorrow?.schedule_id ?? "");
    expect(sentTextsFrom(sentBefore)).toContain(
      `Check-in: ${routineName}, ${periodText(period)}. Did you do it?`
    );
    await tapChoice(userId, ownerId, choices.done);
    await vi.waitFor(
      () => expect(lastSentText()).toMatch(/^Logged: /u),
      longWait
    );
    expect(await entriesOf(ownerId)).toEqual([
      { period, values: '{"done":true}', record_state: "confirmed" },
    ]);
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);
  });
});

describe("a snooze chip of an older Routine version", multiTurnTimeout, () => {
  it("moves nothing and says why", async () => {
    const userId = 6522;
    const ownerId = await ownerWithRoutine(userId);
    const routineId = await routineIdNamed(ownerId, routineName);
    await fireCheckIn(ownerId);
    await callRoutineTool(userId, "rename it", {
      op: "change",
      values: { routineId, version: 1, name: "Read 30 minutes" },
    });

    await tapChoice(userId, ownerId, choices.later);

    await vi.waitFor(
      () =>
        expect(lastSentText()).toBe(
          "I could not move this check-in: the Routine changed or is gone."
        ),
      longWait
    );
    expect(await snoozedCheckInsOf(ownerId)).toEqual([]);
  });
});

describe("the nudge after 2 missed check-ins", multiTurnTimeout, () => {
  it("is in the Check-in after exactly 2 missing days", async () => {
    const userId = 6531;
    const ownerId = await ownerWithRoutine(userId);
    await routineSetUpDaysAgo(ownerId, 2);
    const sentBefore = fakeTelegram.sent.length;

    await fireCheckIn(ownerId);

    expect(sentTextsFrom(sentBefore)).toContain(
      `Check-in: ${routineName}, ${periodText(checkInPeriod())}. ${nudgeLine} Did you do it?`
    );
  });

  it("is not repeated after a third missing day", async () => {
    const userId = 6532;
    const ownerId = await ownerWithRoutine(userId);
    await routineSetUpDaysAgo(ownerId, 3);
    const sentBefore = fakeTelegram.sent.length;

    await fireCheckIn(ownerId);

    expect(sentTextsFrom(sentBefore)).toContain(
      `Check-in: ${routineName}, ${periodText(checkInPeriod())}. Did you do it?`
    );
  });

  it("goes through the proactive gate, so a spent send Budget sends nothing", async () => {
    const userId = 6533;
    const ownerId = await ownerWithRoutine(userId);
    await routineSetUpDaysAgo(ownerId, 2);
    await spendSendBudget(ownerId);
    const sentBefore = fakeTelegram.sent.length;

    await fireCheckIn(ownerId);

    expect(fakeTelegram.sent).toHaveLength(sentBefore);
    expect(await countOf(ownerId, "pending_approvals")).toBe(0);
  });
});

describe("the day states of a Routine", multiTurnTimeout, () => {
  it("are done, skipped, missing, and paused, from code", async () => {
    const userId = 6541;
    const ownerId = await ownerWithRoutine(userId);
    const routineId = await routineIdNamed(ownerId, routineName);
    const today = localPeriodOf(DateTime.nowUnsafe(), zone);
    await routineSetUpDaysAgo(ownerId, 5);
    await callRoutineTool(userId, "read 4 days ago", {
      op: "log",
      values: {
        entries: [{ routineId, values: {}, period: dayBefore(today, 4) }],
      },
    });
    await callRoutineTool(userId, "did not read 3 days ago", {
      op: "log",
      values: {
        entries: [
          { routineId, values: { done: false }, period: dayBefore(today, 3) },
        ],
      },
    });
    await callRoutineTool(userId, "pause reading", {
      op: "pause",
      values: { routineId, version: 1 },
    });
    await sqlIn(
      ownerId,
      "UPDATE routine_versions SET created_at = ? WHERE version = 2",
      secondsAgo(24 * 60 * 60)
    );

    scriptModel([
      { callTool: routinesToolName, input: { op: "describe", routineId } },
      { say: "Here it is." },
    ]);
    await say(userId, "how is my reading going", fakeTelegram.sent.length);

    expect(lastToolResult()).toMatchObject({
      type: "json",
      value: {
        days: [
          { period: dayBefore(today, 5), state: "missing" },
          { period: dayBefore(today, 4), state: "done" },
          { period: dayBefore(today, 3), state: "skipped" },
          { period: dayBefore(today, 2), state: "missing" },
          { period: dayBefore(today, 1), state: "paused" },
          { period: today, state: "paused" },
        ],
      },
    });
  });
});

describe("the first day of a Routine", multiTurnTimeout, () => {
  it("has no state when the setup came after its check-in time", async () => {
    const userId = 6542;
    const ownerId = await ownerWithRoutine(userId);
    const routineId = await routineIdNamed(ownerId, routineName);
    await sqlIn(
      ownerId,
      "UPDATE routine_versions SET created_at = ?",
      secondsAgo(24 * 60 * 60)
    );

    scriptModel([
      { callTool: routinesToolName, input: { op: "describe", routineId } },
      { say: "Here it is." },
    ]);
    await say(userId, "how is my reading going", fakeTelegram.sent.length);

    expect(lastToolResult()).toMatchObject({
      type: "json",
      value: { days: [] },
    });
  });
});

describe("a Check-in rhythm", multiTurnTimeout, () => {
  it("sends nothing on a day that the rhythm skips", async () => {
    const userId = 6551;
    const ownerId = await ownerWithRoutine(userId);
    const routineId = await routineIdNamed(ownerId, routineName);
    const period = checkInPeriod();
    const otherDay = (
      [
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
      ] as const
    )[
      (DateTime.toParts(DateTime.makeUnsafe(`${period}T00:00:00Z`)).weekDay +
        1) %
        7
    ];
    await callRoutineTool(userId, "only ask me once a week", {
      op: "change",
      values: { routineId, version: 1, rhythm: { weekdays: [otherDay] } },
    });
    const sentBefore = fakeTelegram.sent.length;

    await fireCheckIn(ownerId);

    expect(fakeTelegram.sent).toHaveLength(sentBefore);
    const [version] = await sqlIn<{ manifest: string }>(
      ownerId,
      "SELECT manifest FROM routine_versions WHERE version = 2"
    );
    expect(JSON.parse(version?.manifest ?? "{}")).toMatchObject({
      checkIn: { rhythm: { _tag: "Weekdays", weekdays: [otherDay] } },
    });
  });
});
