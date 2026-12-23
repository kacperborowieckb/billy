import { runInDurableObject } from "cloudflare:test";
import { DateTime, Option } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { coachingOfferOf } from "../src/coaching/coaching-offer.ts";
import {
  markUntrustedContent,
  untrustedContentOpening,
} from "../src/notes/note.ts";
import { routinesToolName } from "../src/routine/routine-tool-names.ts";
import { useFakeClock } from "./fake-clock.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { agentOf } from "./mcp-approval-flow.ts";
import { everyCall, pauses, resumes } from "./own-work-flow.ts";
import {
  callRoutineTool,
  fireCheckIn,
  lastSentText,
  longWait,
  ownerWithRoutine,
  routineIdNamed,
  routineName,
  secondsAgo,
  sqlIn,
  tapChoice,
  zone,
} from "./routine-flow.ts";
import { expectWakeReasons } from "./wake-reason-rows.ts";

useFakeClock();

const mondayOfAFutureWeek = DateTime.startOf(
  DateTime.add(DateTime.removeTime(DateTime.nowUnsafe()), { weeks: 1 }),
  "week",
  { weekStartsOn: 1 }
);
const testWednesday = DateTime.add(mondayOfAFutureWeek, { days: 2 });

const dayFromWednesday = (days: number) =>
  DateTime.add(testWednesday, { days });

const periodFromWednesday = (days: number) =>
  DateTime.formatIsoDate(dayFromWednesday(days));

const warsawTimeFromWednesday = (days: number, hour: number) => {
  const { year, month, day } = DateTime.toParts(dayFromWednesday(days));
  return DateTime.toUtc(
    DateTime.makeZonedUnsafe(
      { year, month, day, hour },
      { timeZone: zone, adjustForTimeZone: true }
    )
  );
};

const wednesdayNoonInWarsaw = warsawTimeFromWednesday(0, 12);
const sundayNoonInWarsaw = warsawTimeFromWednesday(4, 12);
const coachingWords = "Two weeks under half of your target. Lower it?";

const setTime = (instant: DateTime.Utc) =>
  vi.setSystemTime(DateTime.toEpochMillis(instant));

const daysLater = (days: number) =>
  vi.setSystemTime(Date.now() + days * 86_400_000);

beforeEach(() => {
  setTime(wednesdayNoonInWarsaw);
  resetFakes();
});

const seedDone = async (ownerId: string, periods: readonly string[]) => {
  const [tracker] = await sqlIn<{ routine_id: string; tracker_id: string }>(
    ownerId,
    "SELECT routine_id, tracker_id FROM trackers"
  );
  await Promise.all(
    periods.map((period) =>
      sqlIn(
        ownerId,
        "INSERT INTO tracker_entries (entry_id, routine_id, tracker_id, tracker_version, period, \"values\", origin, record_state, trust_level, source_event_id, created_at) VALUES (?, ?, ?, 1, ?, '{\"done\":true}', 'check_in', 'confirmed', 'owner', 'seed', ?)",
        `seed-${period}`,
        tracker?.routine_id ?? "",
        tracker?.tracker_id ?? "",
        period,
        secondsAgo(60)
      )
    )
  );
};

const setOldTarget = (ownerId: string, perWeek: number) =>
  sqlIn(
    ownerId,
    "UPDATE routine_versions SET manifest = json_set(manifest, '$.target', json(?)) WHERE version = (SELECT current_version FROM routines WHERE routines.routine_id = routine_versions.routine_id)",
    JSON.stringify({ perWeek, effectiveFrom: periodFromWednesday(-38) })
  );

const currentManifest = async (ownerId: string) => {
  const [row] = await sqlIn<{ manifest: string; current_version: number }>(
    ownerId,
    "SELECT manifest, current_version FROM routine_versions JOIN routines USING (routine_id) WHERE version = current_version"
  );
  return {
    version: row?.current_version,
    manifest: JSON.parse(row?.manifest ?? "{}") as Record<string, unknown>,
  };
};

const fireCoaching = async (ownerId: string) => {
  await sqlIn(
    ownerId,
    "UPDATE schedules SET next_due_at = ? WHERE action = 'coach' AND state = 'active'",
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

const signalsOf = (ownerId: string) =>
  sqlIn<{
    signal_key: string;
    kind: string;
    state: string;
    sent_at: string | null;
    cool_down_until: string | null;
  }>(
    ownerId,
    "SELECT signal_key, kind, state, sent_at, cool_down_until FROM coaching_signals ORDER BY signal_key"
  );

const buttonsOf = (sentBefore: number) =>
  fakeTelegram.sent
    .slice(sentBefore)
    .flatMap(
      ({ body }) =>
        body.reply_markup?.inline_keyboard.flat().map(({ text }) => text) ?? []
    );

const coachingPrompts = () =>
  fakeModel.doGenerateCalls
    .map((call) => JSON.stringify(call.prompt))
    .filter((prompt) => prompt.includes("Code started this coaching message"));

const coachingCalls = () => coachingPrompts().length;

const coachingCallsAbout = (routineId: string) =>
  coachingPrompts().filter((prompt) => prompt.includes(routineId)).length;

const lastPromptText = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt ?? []);

const ownerWithLowTarget = async (userId: number) => {
  const ownerId = await ownerWithRoutine(userId);
  await setOldTarget(ownerId, 5);
  await seedDone(ownerId, [periodFromWednesday(-15), periodFromWednesday(-8)]);
  return ownerId;
};

describe("the coaching Schedule", () => {
  it("is set with the first Routine, daily at 19:00 in the Owner's time zone", async () => {
    const ownerId = await ownerWithRoutine(63_301);

    const rows = await sqlIn<{ recurrence: string; set_by: string }>(
      ownerId,
      "SELECT recurrence, set_by FROM schedules WHERE action = 'coach' AND state = 'active'"
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.recurrence).toContain("19:00");
    expect(rows[0]?.set_by).toBe("owner");
  });

  it("sends nothing and makes no model call when the scan finds no signal", async () => {
    const ownerId = await ownerWithRoutine(63_302);
    const callsBefore = coachingCalls();
    const sentBefore = fakeTelegram.sent.length;

    await fireCoaching(ownerId);

    expect(coachingCalls()).toBe(callsBefore);
    expect(fakeTelegram.sent).toHaveLength(sentBefore);
    expect(await signalsOf(ownerId)).toEqual([]);
    await expectWakeReasons(ownerId, "schedule", ["nothing_due"]);
  });
});

describe("a coaching suggestion", () => {
  it("sends one suggestion with code buttons and changes nothing before the tap", async () => {
    const userId = 63_303;
    const ownerId = await ownerWithLowTarget(userId);
    const before = await currentManifest(ownerId);
    const callsBefore = coachingCalls();
    const sentBefore = fakeTelegram.sent.length;
    scriptModel([{ say: coachingWords }]);

    await fireCoaching(ownerId);

    expect(coachingCalls()).toBe(callsBefore + 1);
    expect(
      fakeModel.doGenerateCalls.at(-1)?.tools?.map(({ name }) => name)
    ).toContain(routinesToolName);
    expect(lastPromptText()).toContain("target_lower");
    expect(lastPromptText()).toContain("suggested 1");
    expect(
      fakeTelegram.sent.slice(sentBefore).map(({ body }) => body.text)
    ).toContain(coachingWords);
    expect(buttonsOf(sentBefore)).toEqual(
      expect.arrayContaining(["Lower to 1", "Not now"])
    );
    expect(await currentManifest(ownerId)).toEqual(before);
    const [writeBack] = await sqlIn<{ message: string }>(
      ownerId,
      "SELECT message FROM conversation_messages WHERE kind = 'write_back' ORDER BY sequence DESC LIMIT 1"
    );
    expect(writeBack?.message).toContain("[Coaching, ");
    const [signal] = await signalsOf(ownerId);
    expect(signal).toMatchObject({ kind: "target_lower", state: "sent" });
    await expectWakeReasons(ownerId, "schedule", ["work_done"]);
    const coolDown =
      DateTime.toEpochMillis(
        DateTime.makeUnsafe(signal?.cool_down_until ?? "")
      ) - DateTime.toEpochMillis(DateTime.makeUnsafe(signal?.sent_at ?? ""));
    expect(coolDown).toBe(28 * 86_400_000);
  });

  it("names the routines tool as read in the Write-back, because the call only reads", async () => {
    const ownerId = await ownerWithLowTarget(63_390);
    scriptModel([
      { callTool: routinesToolName, input: { op: "list" } },
      { say: coachingWords },
    ]);

    await fireCoaching(ownerId);

    const [writeBack] = await sqlIn<{ message: string }>(
      ownerId,
      "SELECT message FROM conversation_messages WHERE kind = 'write_back' ORDER BY sequence DESC LIMIT 1"
    );
    expect(writeBack?.message).toContain(`(read: ${routinesToolName};`);
    expect(writeBack?.message).not.toContain("done in this run");
  });

  it("applies the frozen change on the tap", async () => {
    const userId = 63_304;
    const ownerId = await ownerWithLowTarget(userId);
    scriptModel([{ say: coachingWords }]);
    await fireCoaching(ownerId);
    const before = await currentManifest(ownerId);

    await tapChoice(userId, ownerId, 0);

    await vi.waitFor(async () => {
      const after = await currentManifest(ownerId);
      expect(after.version).toBe((before.version ?? 0) + 1);
      expect(after.manifest["target"]).toMatchObject({ perWeek: 1 });
    }, longWait);
  });
});

const preference = async (ownerId: string, key: string) => {
  const [row] = await sqlIn<{ value: string }>(
    ownerId,
    "SELECT value FROM owner_preferences WHERE key = ?",
    key
  );
  return row === undefined ? undefined : (JSON.parse(row.value) as unknown);
};

describe("the Coaching Level and Mutes in words", () => {
  it('mutes the kind of the newest suggestion for "less of this", and then sends it no more', async () => {
    const userId = 63_309;
    const ownerId = await ownerWithLowTarget(userId);
    scriptModel([{ say: coachingWords }]);
    await fireCoaching(ownerId);
    const routineId = await routineIdNamed(ownerId, routineName);
    expect(routineId).not.toBe("");
    expect(coachingCallsAbout(routineId)).toBe(1);

    await callRoutineTool(userId, "less of this", {
      op: "coaching",
      values: { mute: "last" },
    });
    expect(await preference(ownerId, "muted_coaching_signals")).toEqual([
      "target_lower",
    ]);

    daysLater(30);
    await fireCoaching(ownerId);
    expect(coachingCallsAbout(routineId)).toBe(1);
  });
});

const fireBrief = async (ownerId: string) => {
  await sqlIn(
    ownerId,
    "UPDATE schedules SET next_due_at = ? WHERE set_by = 'agent' AND state = 'active'",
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

describe("coaching in the Brief", () => {
  it("adds one suggestion in words to the Brief with light", async () => {
    const userId = 63_316;
    const ownerId = await ownerWithLowTarget(userId);
    await callRoutineTool(userId, "less tips", {
      op: "coaching",
      values: { level: "light" },
    });
    scriptModel([{ say: "Morning. Your reading target looks high." }]);

    await fireBrief(ownerId);

    expect(lastPromptText()).toContain("Coaching for the Brief");
    expect(lastPromptText()).toContain("target_lower");
    expect(coachingCalls()).toBe(0);
  });

  it("adds no coaching to the Brief with active", async () => {
    const ownerId = await ownerWithLowTarget(63_317);
    scriptModel([{ say: "Morning." }]);

    await fireBrief(ownerId);

    expect(lastPromptText()).not.toContain("Coaching for the Brief");
  });
});

describe("the Sunday review", () => {
  beforeEach(() => {
    setTime(sundayNoonInWarsaw);
  });

  it("can offer a muted kind as its one extra suggestion, because a Mute means less often", async () => {
    const userId = 63_318;
    const ownerId = await ownerWithRoutine(userId);
    await Promise.all(
      [-8, -7, -6, -5, -4, -3, -2, -1].map((day) =>
        sqlIn(
          ownerId,
          "INSERT INTO tracker_entries (entry_id, routine_id, tracker_id, tracker_version, period, \"values\", origin, record_state, trust_level, source_event_id, created_at) SELECT ?, routine_id, tracker_id, 1, ?, '{\"done\":true}', 'words', 'confirmed', 'owner', 'seed', ? FROM trackers",
          `word-${day}`,
          periodFromWednesday(day),
          DateTime.formatIso(warsawTimeFromWednesday(day, 6))
        )
      )
    );
    await callRoutineTool(userId, "less of these", {
      op: "coaching",
      values: { mute: ["log_time"] },
    });
    const sentBefore = fakeTelegram.sent.length;
    scriptModel([{ say: "Your week." }]);

    await fireCoaching(ownerId);

    expect(lastPromptText()).toContain("log_time");
    expect(buttonsOf(sentBefore)).toEqual(
      expect.arrayContaining(["Move to 06:00"])
    );
  });

  it("sends the numbers of the week from code with Keep, Lower the target, and Pause", async () => {
    const userId = 63_311;
    const ownerId = await ownerWithLowTarget(userId);
    await seedDone(ownerId, [periodFromWednesday(-1), periodFromWednesday(1)]);
    const routineId = await routineIdNamed(ownerId, routineName);
    const sentBefore = fakeTelegram.sent.length;
    scriptModel([{ say: "Your week: 2 of 7 days." }]);

    await fireCoaching(ownerId);

    expect(lastPromptText()).toContain("Sunday review");
    expect(lastPromptText()).toContain(
      `${routineName}: done 2 of 7 days, streak 0`
    );
    expect(lastPromptText()).toContain("target 5 days a week: 2 (missed)");
    expect(buttonsOf(sentBefore)).toEqual(
      expect.arrayContaining(["Keep", "Lower the target", "Pause"])
    );
    expect(routineId).not.toBe("");
  });
});

describe("the code line after an entry", () => {
  const sixDaysBefore = [-6, -5, -4, -3, -2, -1].map((day) =>
    periodFromWednesday(day)
  );

  it("adds no news with light", async () => {
    const userId = 63_314;
    const ownerId = await ownerWithRoutine(userId);
    await callRoutineTool(userId, "less tips", {
      op: "coaching",
      values: { level: "light" },
    });
    await seedDone(ownerId, sixDaysBefore);
    await fireCheckIn(ownerId);

    await tapChoice(userId, ownerId, 0);

    await vi.waitFor(
      () => expect(lastSentText()).toMatch(/Streak 7, \d of \d this week\.$/u),
      longWait
    );
  });
});

describe("a weekly target in words", () => {
  it("starts from today and refuses more than 7 days a week", async () => {
    const userId = 63_315;
    const ownerId = await ownerWithRoutine(userId);
    const routineId = await routineIdNamed(ownerId, routineName);

    await callRoutineTool(userId, "aim for 4 days a week", {
      op: "change",
      values: { routineId, version: 1, target: { perWeek: 4 } },
    });
    const set = await currentManifest(ownerId);
    expect(set.version).toBe(2);
    expect(set.manifest["target"]).toEqual({
      perWeek: 4,
      effectiveFrom: periodFromWednesday(0),
    });

    await callRoutineTool(userId, "make it 8", {
      op: "change",
      values: { routineId, version: 2, target: { perWeek: 8 } },
    });
    const refused = await currentManifest(ownerId);
    expect(refused.version).toBe(2);
  });
});

describe("a coaching button of an untrusted Routine", () => {
  it("shows the Owner the plain name and keeps the marked name in the summary for the model", () => {
    const line = `${markUntrustedContent("Run")}: weekly target 4 days to 3 days`;
    const offer = coachingOfferOf({
      today: "2026-12-07",
      suggestions: [
        {
          kind: "target_lower",
          key: "target_lower:r1",
          routineId: "r1",
          numbers: {},
          change: { choiceName: "Lower to 3", line, values: {} },
        },
      ],
      review: undefined,
    });

    const [action] = Option.getOrThrow(offer).choices[0]?.actions ?? [];
    expect(action?.summary).toContain(untrustedContentOpening);
    expect(action?.shortLine).toBe("Run: weekly target 4 days to 3 days");
  });
});

describe("coaching while the own work of Billy is paused", () => {
  it("scans nothing and sends nothing, and goes on at its next time after the resume", async () => {
    const userId = 633_901;
    const ownerId = await ownerWithLowTarget(userId);
    await pauses(userId);
    const held = everyCall();

    await fireCoaching(ownerId);
    expect(everyCall()).toEqual(held);
    expect(await signalsOf(ownerId)).toEqual([]);

    await resumes(userId);
    vi.setSystemTime(Date.now() + 60_000);
    scriptModel([{ say: coachingWords }]);
    await fireCoaching(ownerId);
    expect(fakeTelegram.sent.map(({ body }) => body.text)).toContain(
      coachingWords
    );
  });
});
