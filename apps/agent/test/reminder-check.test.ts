import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect, Option } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import type { UsageLedger } from "../src/model-gateway/usage-ledger.ts";
import { selfStartedBudgetToday } from "../src/personal-agent/self-started-budget.ts";
import type { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { profileLimitsOf } from "../src/profile/profile-limits.ts";
import { Profile } from "../src/profile/profile.ts";
import type { Schedule, SetScheduleRequest } from "../src/schedule/schedule.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { shortLocalTimeOf } from "../src/time/local-time.ts";
import { advanceUntil, passTime, useFakeClock } from "./fake-clock.ts";
import {
  fakeReminderCheckModel,
  fakeTelegram,
  holdReminderCheck,
  reminderCheckRequestsOf,
  scriptModel,
  scriptReminderCheck,
} from "./fakes.ts";
import type { ScriptedReminderCheck } from "./fakes.ts";
import {
  agentOf,
  everyStoreText,
  execute,
  keepNote,
  noteIdOf,
  rowsOf,
  tapApprove,
  waitForReplies,
} from "./forget-test-agent.ts";
import {
  brief,
  briefEnds,
  fireDue,
  ownerWithBrief,
  says,
  startMorning,
} from "./nights-and-briefs.ts";
import { longWait } from "./nights.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const { reminderCheckLeadMillis: leadMillis } = defaultBehaviorConfig;
const hourMillis = 60 * 60 * 1000;
const dayMillis = 24 * hourMillis;

const dentist = "Call the dentist";
const dentistNote = "Call the dentist at 555 0100";
const phoneHelp = "The number is 555 0100.";
const calledWords = "I called the dentist";

const inAgent = async <A>(
  ownerId: string,
  effect: Effect.Effect<
    A,
    unknown,
    OwnerPreferences | Profile | Schedules | UsageLedger
  >
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const inSchedules = <A>(
  ownerId: string,
  use: (schedules: Schedules["Service"]) => Effect.Effect<A, unknown>
) => inAgent(ownerId, Schedules.pipe(Effect.flatMap(use)));

const warsaw = DateTime.zoneMakeNamedUnsafe("Europe/Warsaw");

const daily = (time: string): SetScheduleRequest["repeat"] => ({
  rule: { _tag: "Daily", time },
  timeZone: warsaw,
});

const remind = async (
  ownerId: string,
  {
    text = dentist,
    inMillis = hourMillis,
    ...rest
  }: { text?: string; inMillis?: number } & Partial<SetScheduleRequest> = {}
) => {
  const { schedule } = await inSchedules(ownerId, (schedules) =>
    schedules.set({
      action: { _tag: "SendText", text },
      setBy: "owner",
      dueAt: DateTime.makeUnsafe(Date.now() + inMillis),
      sourceEventId: crypto.randomUUID(),
      ...rest,
    })
  );
  vi.setSystemTime(Date.now() + 2000);
  return schedule;
};

const currentOf = async (ownerId: string, { scheduleId }: Schedule) =>
  Option.getOrThrow(
    await inSchedules(ownerId, (schedules) => schedules.byId(scheduleId))
  );

const checksOf = (ownerId: string) =>
  rowsOf<{
    result: string;
    skipped_at: string | null;
    shown_at: string | null;
  }>(
    ownerId,
    "SELECT result, skipped_at, shown_at FROM reminder_checks ORDER BY due_at"
  );

const goToCheck = async (
  ownerId: string,
  { nextDueAt }: Schedule,
  script: readonly ScriptedReminderCheck[]
) => {
  scriptReminderCheck(script);
  vi.setSystemTime(DateTime.toEpochMillis(nextDueAt) - leadMillis + 1);
  await fireDue(ownerId);
};

const checkEnds = (ownerId: string) =>
  advanceUntil(async () => {
    const checks = await checksOf(ownerId);
    expect(checks.length).toBeGreaterThan(0);
    expect(checks.map(({ result }) => result)).not.toContain("checking");
    return checks.at(-1)?.result;
  });

const checked = async (
  ownerId: string,
  reminder: Schedule,
  script: ScriptedReminderCheck
) => {
  await goToCheck(ownerId, reminder, [script]);
  return await checkEnds(ownerId);
};

const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text);

const textsAtDueTime = async (ownerId: string, { nextDueAt }: Schedule) => {
  const before = fakeTelegram.sent.length;
  vi.setSystemTime(DateTime.toEpochMillis(nextDueAt) + 1000);
  await fireDue(ownerId);
  await vi.waitFor(
    async () =>
      expect(
        await rowsOf(
          ownerId,
          `SELECT event_id FROM inbox_events WHERE kind = 'ScheduleFired' AND due_at = '${DateTime.formatIso(nextDueAt)}'`
        )
      ).not.toEqual([]),
    longWait
  );
  await briefEnds(ownerId);
  return sentTexts().slice(before);
};

const help: ScriptedReminderCheck = () => ({ help: phoneHelp });

const saysDone: ScriptedReminderCheck = ({ ownerMessages }) => ({
  done: { message: ownerMessages.at(-1)?.id ?? "", words: calledWords },
});

const spendsToday = (ownerId: string, usd: number) =>
  execute(ownerId, [
    `INSERT INTO model_usage (owner_id, recorded_at, task, model_id, cost_usd) VALUES ('${ownerId}', '${new Date().toISOString()}', 'proactive', 'seeded', ${usd})`,
  ]);

const answeredReminder = async (userId: number) => {
  const ownerId = await ownerWithBrief(userId);
  const reminder = await remind(ownerId);
  await says(userId, calledWords);
  expect(await checked(ownerId, reminder, saysDone)).toBe("done");
  return { ownerId, reminder };
};

useFakeClock();

beforeEach(startMorning);

describe("help below a Reminder", { timeout: 60_000 }, () => {
  it("comes after the unchanged words of the Owner, and is paid from the Budget of the work that Billy starts", async () => {
    const ownerId = await ownerWithBrief(971_001);
    await keepNote(ownerId, dentistNote, "dentist-note");
    const reminder = await remind(ownerId);
    const spent = () =>
      inAgent(
        ownerId,
        selfStartedBudgetToday(defaultBehaviorConfig).pipe(
          Effect.map(({ spentUsd }) => spentUsd)
        )
      );
    const spentBefore = await spent();

    expect(await checked(ownerId, reminder, help)).toBe("help");
    expect(await spent()).toBeGreaterThan(spentBefore);
    const sentBefore = sentTexts();
    expect(await textsAtDueTime(ownerId, reminder)).toEqual([
      `${dentist}\n\n${phoneHelp}`,
    ]);

    expect(sentBefore).toHaveLength(1);
    expect(reminderCheckRequestsOf()).toMatchObject([
      {
        reminder: { text: dentist, repeats: false },
        notes: [dentistNote],
        ownerMessages: [],
      },
    ]);
    expect(fakeReminderCheckModel.doGenerateCalls[0]?.tools ?? []).toEqual([]);
    expect(
      await rowsOf(ownerId, "SELECT event_id FROM proactive_messages")
    ).toEqual([]);
  });

  it.each<[number, string, ScriptedReminderCheck]>([
    [971_101, "has nothing to add", () => ({})],
    [971_102, "fails", { error: "The model is down" }],
    [971_103, "gives no JSON", () => "I would call them."],
    [971_104, "gives help that is too long", () => ({ help: "x".repeat(201) })],
    [971_105, "gives help in a wrong shape", () => ({ help: ["call"] })],
  ])("user %i: is absent when the model %s", async (userId, _, script) => {
    const ownerId = await ownerWithBrief(userId);
    await keepNote(ownerId, dentistNote, "dentist-note");
    const reminder = await remind(ownerId);

    await checked(ownerId, reminder, script);

    expect(await textsAtDueTime(ownerId, reminder)).toEqual([dentist]);
    expect(fakeReminderCheckModel.doGenerateCalls.length).toBeGreaterThan(0);
  });

  it("is absent when the model is slow, and its late answer sends nothing", async () => {
    const ownerId = await ownerWithBrief(971_003);
    await keepNote(ownerId, dentistNote, "dentist-note");
    const reminder = await remind(ownerId);
    const release = holdReminderCheck();
    await goToCheck(ownerId, reminder, [help]);
    await vi.waitFor(
      () => expect(fakeReminderCheckModel.doGenerateCalls).toHaveLength(1),
      longWait
    );

    expect(await textsAtDueTime(ownerId, reminder)).toEqual([dentist]);

    const sent = fakeTelegram.sent.length;
    release();
    await passTime(1000);
    await fireDue(ownerId);
    expect(fakeTelegram.sent).toHaveLength(sent);
  });

  it("is one line, also when the model writes more than one", async () => {
    const ownerId = await ownerWithBrief(971_006);
    await keepNote(ownerId, dentistNote, "dentist-note");
    const reminder = await remind(ownerId);

    await checked(ownerId, reminder, () => ({
      help: "Bring the card.\n\nCall 555 0100.",
    }));

    expect(await textsAtDueTime(ownerId, reminder)).toEqual([
      `${dentist}\n\nBring the card. Call 555 0100.`,
    ]);
  });

  it("comes from a Profile fact when there is no Note", async () => {
    const ownerId = await ownerWithBrief(971_005);
    const fact = "The dentist has the number 555 0100";
    await inAgent(
      ownerId,
      Profile.pipe(
        Effect.flatMap((profile) =>
          profile.add({
            kind: "fact",
            source: "owner",
            text: fact,
            eventId: "dentist-fact",
            limits: profileLimitsOf(defaultBehaviorConfig),
          })
        )
      )
    );
    const reminder = await remind(ownerId);

    expect(await checked(ownerId, reminder, help)).toBe("help");

    expect(reminderCheckRequestsOf()).toMatchObject([
      { notes: [], profileFacts: [fact], ownerMessages: [] },
    ]);
  });

  it("asks no model when there is no Note, no Profile fact, and no message to read", async () => {
    const ownerId = await ownerWithBrief(971_004);
    const reminder = await remind(ownerId);

    expect(await checked(ownerId, reminder, help)).toBe("nothing");

    expect(fakeReminderCheckModel.doGenerateCalls).toEqual([]);
    expect(await textsAtDueTime(ownerId, reminder)).toEqual([dentist]);
  });
});

describe("a Reminder that the Owner answered", { timeout: 60_000 }, () => {
  it("stays silent, and the next Brief says one time that it was skipped and why", async () => {
    const userId = 971_010;
    const ownerId = await ownerWithBrief(userId);
    const reminder = await remind(ownerId);
    await says(userId, `${calledWords}, all good`);

    expect(await checked(ownerId, reminder, saysDone)).toBe("done");
    expect(await textsAtDueTime(ownerId, reminder)).toEqual([]);
    expect(await currentOf(ownerId, reminder)).toMatchObject({ state: "done" });

    await brief(ownerId);
    expect(sentTexts().at(-1)).toBe(
      `Good morning.

Skipped your Reminder "${dentist}" (${shortLocalTimeOf(reminder.nextDueAt, warsaw)}), because you said: "${calledWords}"`
    );
    await brief(ownerId);
    expect(sentTexts().at(-1)).toBe("Good morning.");
  });

  it("arrives as the plain Reminder when no Brief is active", async () => {
    const userId = 971_011;
    const ownerId = await ownerWithBrief(userId);
    await execute(ownerId, [
      "UPDATE schedules SET state = 'cancelled' WHERE set_by = 'agent'",
    ]);
    const reminder = await remind(ownerId);
    await says(userId, calledWords);

    expect(await checked(ownerId, reminder, saysDone)).toBe("done");

    expect(await textsAtDueTime(ownerId, reminder)).toEqual([dentist]);
  });

  it("arrives when the Owner writes again after the check", async () => {
    const userId = 971_012;
    const ownerId = await ownerWithBrief(userId);
    const reminder = await remind(ownerId);
    await says(userId, calledWords);
    expect(await checked(ownerId, reminder, saysDone)).toBe("done");
    await says(userId, "Wait, that was the wrong dentist");

    expect(await textsAtDueTime(ownerId, reminder)).toEqual([dentist]);
  });

  it("loses only one occurrence of a repeating Reminder", async () => {
    const userId = 971_013;
    const ownerId = await ownerWithBrief(userId);
    const now = DateTime.setZone(DateTime.nowUnsafe(), warsaw);
    const { hour } = DateTime.toParts(now);
    const first = await remind(ownerId, {
      repeat: daily(`${hour + 1}:00`),
      dueAt: DateTime.toUtc(
        DateTime.setParts(now, {
          hour: hour + 1,
          minute: 0,
          second: 0,
          millisecond: 0,
        })
      ),
    });
    await says(userId, calledWords);
    expect(await checked(ownerId, first, saysDone)).toBe("done");
    expect(await textsAtDueTime(ownerId, first)).toEqual([]);

    const second = await currentOf(ownerId, first);
    expect(second.state).toBe("active");
    expect(
      DateTime.toEpochMillis(second.nextDueAt) -
        DateTime.toEpochMillis(first.nextDueAt)
    ).toBe(dayMillis);
    expect(await checked(ownerId, second, saysDone)).toBe("nothing");
    expect(await textsAtDueTime(ownerId, second)).toContain(dentist);
  });

  it("is sent when the same Reminder already came after it was set, because the words can be about that one", async () => {
    const userId = 971_014;
    const ownerId = await ownerWithBrief(userId);
    const evening = await remind(ownerId, { inMillis: 8 * hourMillis });
    const morning = await remind(ownerId);
    expect(await textsAtDueTime(ownerId, morning)).toEqual([dentist]);
    await says(userId, calledWords);

    await checked(ownerId, evening, saysDone);

    expect(await textsAtDueTime(ownerId, evening)).toEqual([dentist]);
  });

  it("is sent when the words came before the Reminder was set", async () => {
    const userId = 971_015;
    const ownerId = await ownerWithBrief(userId);
    await says(userId, calledWords);
    const reminder = await remind(ownerId);

    await checked(ownerId, reminder, saysDone);

    expect(await textsAtDueTime(ownerId, reminder)).toEqual([dentist]);
  });
});

describe("a reason that is not from the Owner", { timeout: 60_000 }, () => {
  it.each<[number, string, ScriptedReminderCheck]>([
    [
      971_201,
      "names a message that does not exist",
      () => ({ done: { message: "m9", words: calledWords } }),
    ],
    [
      971_202,
      "quotes words that the Owner did not write",
      ({ ownerMessages }) => ({
        done: { message: ownerMessages[0]?.id, words: "I went there" },
      }),
    ],
    [
      971_203,
      "quotes the reply of Billy",
      ({ ownerMessages }) => ({
        done: { message: ownerMessages[0]?.id, words: "Good that it is done" },
      }),
    ],
    [
      971_204,
      "quotes the Note",
      ({ ownerMessages, notes }) => ({
        done: { message: ownerMessages[0]?.id, words: notes[0] },
      }),
    ],
    [971_205, "gives no message", () => ({ done: { words: calledWords } })],
  ])("user %i: never skips when the model %s", async (userId, _, script) => {
    const ownerId = await ownerWithBrief(userId);
    await keepNote(ownerId, dentistNote, "dentist-note");
    const reminder = await remind(ownerId);
    await says(userId, "What is on my list?", [
      { say: "Good that it is done" },
    ]);
    await says(userId, "Thanks");

    expect(await checked(ownerId, reminder, script)).toBe("nothing");

    expect(await textsAtDueTime(ownerId, reminder)).toEqual([dentist]);
  });

  it("never skips for a forwarded message, and does not show it to the check", async () => {
    const userId = 971_021;
    const ownerId = await ownerWithBrief(userId);
    await keepNote(ownerId, dentistNote, "dentist-note");
    const reminder = await remind(ownerId);
    const sent = fakeTelegram.sent.length;
    scriptModel([{ say: "Ok." }]);
    await telegramWebhook(
      textUpdate({
        fromUserId: userId,
        text: calledWords,
        messageId: 8100,
        forwardOrigin: {
          type: "hidden_user",
          sender_user_name: "Ana",
          date: 1_794_000_000,
        },
      })
    );
    await waitForReplies(sent + 1);

    await checked(ownerId, reminder, () => ({
      done: { message: "m1", words: calledWords },
    }));

    expect(reminderCheckRequestsOf()).toMatchObject([{ ownerMessages: [] }]);
    expect(await textsAtDueTime(ownerId, reminder)).toEqual([dentist]);
  });

  it("never shows a Note that came from outside", async () => {
    const ownerId = await ownerWithBrief(971_022);
    await keepNote(ownerId, dentistNote, "dentist-note");
    await execute(ownerId, ["UPDATE notes SET trust_level = 'untrusted'"]);
    const reminder = await remind(ownerId);

    expect(await checked(ownerId, reminder, help)).toBe("nothing");

    expect(fakeReminderCheckModel.doGenerateCalls).toEqual([]);
  });
});

describe("a Reminder with no check", { timeout: 60_000 }, () => {
  it("arrives plain at the daily cap of the work that Billy starts", async () => {
    const ownerId = await ownerWithBrief(971_030);
    await keepNote(ownerId, dentistNote, "dentist-note");
    const reminder = await remind(ownerId);
    await spendsToday(
      ownerId,
      defaultBehaviorConfig.selfStartedDailyCostBudgetUsd
    );

    expect(await checked(ownerId, reminder, help)).toBe("cost_budget");

    expect(fakeReminderCheckModel.doGenerateCalls).toEqual([]);
    expect(await textsAtDueTime(ownerId, reminder)).toEqual([dentist]);
  });

  it("arrives plain at a reached Owner Cost Limit", async () => {
    const ownerId = await ownerWithBrief(971_031);
    await keepNote(ownerId, dentistNote, "dentist-note");
    const reminder = await remind(ownerId);
    await spendsToday(ownerId, defaultBehaviorConfig.ownerDailyCostLimitUsd);

    expect(await checked(ownerId, reminder, help)).toBe("cost_limit");

    expect(fakeReminderCheckModel.doGenerateCalls).toEqual([]);
    expect(await textsAtDueTime(ownerId, reminder)).toEqual([dentist]);
  });

  it("arrives plain when it is due too soon for one", async () => {
    const ownerId = await ownerWithBrief(971_032);
    await keepNote(ownerId, dentistNote, "dentist-note");
    const reminder = await remind(ownerId, { inMillis: leadMillis - 1000 });
    await fireDue(ownerId);

    expect(await textsAtDueTime(ownerId, reminder)).toEqual([dentist]);
    expect(await checksOf(ownerId)).toEqual([]);
  });
});

describe("a Reminder that changes after its check", { timeout: 60_000 }, () => {
  it("arrives with its new text", async () => {
    const { ownerId, reminder } = await answeredReminder(971_040);
    await inSchedules(ownerId, (schedules) =>
      schedules.change({
        scheduleId: reminder.scheduleId,
        action: { _tag: "SendText", text: "Call the other dentist" },
        eventId: "change",
      })
    );

    expect(await textsAtDueTime(ownerId, reminder)).toEqual([
      "Call the other dentist",
    ]);
  });

  it("gets a new check at its new time", async () => {
    const { ownerId, reminder } = await answeredReminder(971_041);
    await inSchedules(ownerId, (schedules) =>
      schedules.change({
        scheduleId: reminder.scheduleId,
        dueAt: DateTime.add(reminder.nextDueAt, { hours: 1 }),
        eventId: "change",
      })
    );
    const moved = await currentOf(ownerId, reminder);

    expect(await checked(ownerId, moved, saysDone)).toBe("nothing");
    expect(await textsAtDueTime(ownerId, moved)).toEqual([dentist]);
  });

  it("sends nothing and adds no line to the Brief after a cancel", async () => {
    const { ownerId, reminder } = await answeredReminder(971_042);
    await inSchedules(ownerId, (schedules) =>
      schedules.cancel({ scheduleId: reminder.scheduleId, eventId: "cancel" })
    );
    const before = sentTexts().length;
    vi.setSystemTime(DateTime.toEpochMillis(reminder.nextDueAt) + 1000);
    await fireDue(ownerId);
    expect(sentTexts()).toHaveLength(before);

    await brief(ownerId);
    expect(sentTexts().at(-1)).toBe("Good morning.");
  });
});

describe("one message for each due time", { timeout: 60_000 }, () => {
  it("holds when the alarm runs again after the check and after the delivery", async () => {
    const ownerId = await ownerWithBrief(971_050);
    await keepNote(ownerId, dentistNote, "dentist-note");
    const reminder = await remind(ownerId);
    await checked(ownerId, reminder, help);
    await fireDue(ownerId);
    expect(fakeReminderCheckModel.doGenerateCalls).toHaveLength(1);

    const texts = await textsAtDueTime(ownerId, reminder);
    await fireDue(ownerId);
    await briefEnds(ownerId);

    expect(texts).toEqual([`${dentist}\n\n${phoneHelp}`]);
    expect(sentTexts().at(-1)).toBe(texts[0]);
    expect(fakeTelegram.sent).toHaveLength(2);
  });

  it("holds after a reset that lost the answer of the check", async () => {
    const userId = 971_051;
    const ownerId = await ownerWithBrief(userId);
    const reminder = await remind(ownerId);
    await says(userId, calledWords);
    await checked(ownerId, reminder, saysDone);
    await execute(ownerId, [
      "UPDATE reminder_checks SET result = 'checking', turn_event_id = NULL, done_words = NULL, owner_messages_through = NULL",
    ]);
    await fireDue(ownerId);

    expect(await textsAtDueTime(ownerId, reminder)).toEqual([dentist]);
    expect(fakeReminderCheckModel.doGenerateCalls).toHaveLength(1);
  });
});

const forgetsNote = async (userId: number, ownerId: string, noteId: string) => {
  const sent = fakeTelegram.sent.length;
  scriptModel([
    {
      callTool: forgetPreviewToolName,
      input: { noteIds: [noteId], profileEntryIds: [] },
    },
    { say: "Tap Approve to delete it." },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: "Forget it", messageId: 8200 })
  );
  await waitForReplies(sent + 2);
  const [approval] = await rowsOf<{
    pending_approval_id: string;
    channel_message_id: string;
  }>(
    ownerId,
    "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE kind = 'forget_plan' AND state = 'pending' AND channel_message_id IS NOT NULL"
  );
  await tapApprove(userId, {
    pendingApprovalId: approval?.pending_approval_id ?? "",
    messageId: Number(approval?.channel_message_id),
  });
  await vi.waitFor(
    async () =>
      expect(
        await rowsOf(
          ownerId,
          "SELECT 1 AS found FROM journal_entries WHERE kind = 'Forgotten'"
        )
      ).toHaveLength(1),
    longWait
  );
  await briefEnds(ownerId);
};

describe("a Forget", { timeout: 60_000 }, () => {
  it("deletes each answer that was not used, and keeps a skip of another Turn", async () => {
    const userId = 971_060;
    const { ownerId, reminder } = await answeredReminder(userId);
    expect(await textsAtDueTime(ownerId, reminder)).toEqual([]);
    await keepNote(ownerId, "The vet is at Long Street 5", "vet-note");
    const vet = await remind(ownerId, { text: "Go to the vet" });
    await checked(ownerId, vet, () => ({ help: "Long Street 5" }));
    expect(await checksOf(ownerId)).toHaveLength(2);

    await forgetsNote(
      userId,
      ownerId,
      await noteIdOf(ownerId, "The vet is at Long Street 5")
    );

    const stored = await everyStoreText(ownerId);
    expect(stored.filter((row) => row.includes("Long Street"))).toEqual([]);
    expect(await checksOf(ownerId)).toContainEqual(
      expect.objectContaining({ result: "done" })
    );
  });

  it("deletes a skip with the words of the forgotten Turn, also where the Brief quotes them", async () => {
    const userId = 971_061;
    const { ownerId, reminder } = await answeredReminder(userId);
    expect(await textsAtDueTime(ownerId, reminder)).toEqual([]);
    await brief(ownerId);
    expect(sentTexts().at(-1)).toContain(calledWords);
    const [{ turn } = { turn: "" }] = await rowsOf<{ turn: string }>(
      ownerId,
      "SELECT turn_event_id AS turn FROM reminder_checks"
    );
    await says(userId, "Later, please");
    await keepNote(ownerId, dentistNote, turn);

    await forgetsNote(userId, ownerId, await noteIdOf(ownerId, dentistNote));

    expect(await checksOf(ownerId)).toEqual([]);
    const stored = await everyStoreText(ownerId);
    expect(stored.filter((row) => row.includes(calledWords))).toEqual([]);
  });
});
