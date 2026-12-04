import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Journal } from "../src/journal/journal.ts";
import { endOnboardingTopicToolName } from "../src/onboarding/end-onboarding-topic-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { storeDueScheduleEvents } from "../src/personal-agent/due-schedule-events.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { proactiveMessageBudgetToolName } from "../src/preferences/proactive-message-budget-tool.ts";
import { quietHoursToolName } from "../src/preferences/quiet-hours-tool.ts";
import { setIdentityPresetToolName } from "../src/preferences/set-identity-preset-tool.ts";
import { setTimeZoneToolName } from "../src/preferences/set-time-zone-tool.ts";
import { updateProfileToolName } from "../src/profile/update-profile-tool.ts";
import { useFakeClock } from "./fake-clock.ts";
import {
  fakeModel,
  fakeTelegram,
  instructionsAndContextOf,
  ownerContextBlockOf,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { quietHoursLaterToday } from "./quiet-hours-setup.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const journalOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Journal.pipe(
        Effect.flatMap((journal) => journal.read),
        Effect.map((entries) => entries.map(({ record }) => record))
      )
    )
  );

const say = async (userId: number, text: string) => {
  const sentBefore = fakeTelegram.sent.length;
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await vi.waitFor(() =>
    expect(fakeTelegram.sent).toHaveLength(sentBefore + 1)
  );
};

const lastOwnerContext = () =>
  ownerContextBlockOf(fakeModel.doGenerateCalls.at(-1)?.prompt ?? []);

const endTopic = (topic: string, outcome: string) => ({
  callTool: endOnboardingTopicToolName,
  input: { topic, outcome },
});

const ownerSetsTimeZone = async (userId: number) => {
  scriptModel([
    { callTool: setTimeZoneToolName, input: { timeZone: "Europe/Warsaw" } },
    { say: "Done" },
  ]);
  await say(userId, "I live in Warsaw");
};

let briefFiresSoFar = 0;

const makeBriefDue = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance, state) => {
    briefFiresSoFar += 1;
    state.storage.sql.exec(
      "UPDATE schedules SET next_due_at = ? WHERE set_by = 'agent'",
      DateTime.formatIso(
        DateTime.subtract(DateTime.nowUnsafe(), {
          seconds: 5 + briefFiresSoFar * 60,
        })
      )
    );
    return instance.fireDueSchedules();
  });

const briefContext = async (ownerId: string) => {
  const sentBefore = fakeTelegram.sent.length;
  scriptModel([{ say: "Good morning." }]);
  await makeBriefDue(ownerId);
  await vi.waitFor(() =>
    expect(fakeTelegram.sent).toHaveLength(sentBefore + 1)
  );
  return instructionsAndContextOf(
    fakeModel.doGenerateCalls.at(-1)?.prompt ?? []
  );
};

const ownerWhoSkippedRhythm = async (userId: number) => {
  const ownerId = await addOwner(userId);
  await ownerSetsTimeZone(userId);
  scriptModel([endTopic("rhythm", "skipped"), { say: "ok" }]);
  await say(userId, "skip that");
  return ownerId;
};

useFakeClock();

const warsawMorningToday = () =>
  DateTime.setPartsUtc(DateTime.nowUnsafe(), {
    hour: 10,
    minute: 0,
    second: 0,
    millisecond: 0,
  });

beforeEach(() => {
  vi.setSystemTime(DateTime.toEpochMillis(warsawMorningToday()));
});

beforeEach(() => {
  resetFakes();
  briefFiresSoFar = 0;
});

describe("onboarding in the conversation", () => {
  it("tells the first Turn of a new Owner to ask about the daily rhythm", async () => {
    await addOwner(100_901);

    scriptModel([{ say: "hi" }]);
    await say(100_901, "hi");

    expect(lastOwnerContext()).toContain("Onboarding:");
    expect(lastOwnerContext()).toContain("rhythm");
  });

  it("ends a skipped topic for good and writes one Journal Entry", async () => {
    const ownerId = await addOwner(100_902);
    scriptModel([endTopic("rhythm", "skipped"), { say: "ok" }]);
    await say(100_902, "skip the setup");

    scriptModel([{ say: "hi" }]);
    await say(100_902, "what is open?");

    expect(lastOwnerContext()).not.toContain("rhythm is the daily rhythm");
    const records = await journalOf(ownerId);
    const ended = records.filter(
      (record) => record._tag === "OnboardingTopicEnded"
    );
    expect(ended).toMatchObject([{ topic: "rhythm", outcome: "skipped" }]);
  });

  it("asks nothing about the rhythm of an Owner who stored a time zone and Quiet Hours", async () => {
    const ownerId = await addOwner(100_903);
    await ownerSetsTimeZone(100_903);
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(quietHoursLaterToday("Europe/Warsaw"))
    );

    scriptModel([{ say: "hi" }]);
    await say(100_903, "hello");

    expect(lastOwnerContext()).not.toContain("rhythm is the daily rhythm");
  });
});

describe("onboarding in the Brief", () => {
  it("asks about goals and habits in the first Brief, then about services, then nothing", async () => {
    const ownerId = await ownerWhoSkippedRhythm(100_904);

    const first = await briefContext(ownerId);
    const second = await briefContext(ownerId);
    const third = await briefContext(ownerId);

    expect(first).toContain(
      "end the Brief with one short question about the goals"
    );
    expect(second).toContain("about the services to connect");
    expect(third).not.toContain("end the Brief with one short question");
  });

  it("asks nothing while the rhythm topic is open", async () => {
    const ownerId = await addOwner(100_905);
    await ownerSetsTimeZone(100_905);

    const context = await briefContext(ownerId);

    expect(context).not.toContain("end the Brief with one short question");
  });

  it("does not ask a topic again after the Owner ended it", async () => {
    const ownerId = await ownerWhoSkippedRhythm(100_906);
    scriptModel([endTopic("goals_habits", "answered"), { say: "saved" }]);
    await say(100_906, "I want to run more, be strict");

    const context = await briefContext(ownerId);

    expect(context).not.toContain("about the goals");
    expect(context).toContain("about the services to connect");
  });
});

describe("onboarding after a reset that follows the send of a Brief", () => {
  it("records the topic that the sent Brief carried, so the next Brief asks the next topic", async () => {
    const ownerId = await ownerWhoSkippedRhythm(100_909);
    const agent = await agentOf(ownerId);
    const briefId = await runInDurableObject(
      agent,
      (_, state) =>
        state.storage.sql
          .exec<{ schedule_id: string }>(
            "SELECT schedule_id FROM schedules WHERE set_by = 'agent'"
          )
          .one().schedule_id
    );
    await runInDurableObject(agent, (_, state) => {
      state.storage.sql.exec(
        "UPDATE schedules SET next_due_at = ? WHERE set_by = 'agent'",
        DateTime.formatIso(
          DateTime.subtract(DateTime.nowUnsafe(), { hours: 3 })
        )
      );
    });
    await runInDurableObject(agent, (instance) =>
      instance.runtime.runPromise(storeDueScheduleEvents)
    );
    const entries = await journalOf(ownerId);
    const fired = entries.find(
      (record) =>
        record._tag === "ScheduleFired" && record.scheduleId === briefId
    );
    const eventId = fired?.eventId ?? "";
    await runInDurableObject(agent, (instance) =>
      instance.runtime.runPromise(
        Journal.pipe(
          Effect.flatMap((journal) =>
            Effect.gen(function* confirmedSend() {
              yield* journal.append({
                _tag: "ReplyPlanned",
                eventId,
                text: "Good morning.",
              });
              yield* journal.append({ _tag: "SendStarted", eventId });
              yield* journal.append({
                _tag: "ReplySent",
                eventId,
                channelMessageId: "99",
              });
            })
          )
        )
      )
    );

    await runInDurableObject(agent, (instance) => instance.fireDueSchedules());

    await vi.waitFor(async () => {
      const records = await journalOf(ownerId);
      expect(
        records.filter((record) => record._tag === "OnboardingTopicAsked")
      ).toMatchObject([{ eventId, topic: "goals_habits" }]);
    });
    const next = await briefContext(ownerId);
    expect(next).toContain("about the services to connect");
  });
});

describe("onboarding answers", () => {
  it("saves each answer in the store that fits it, through the real tools", async () => {
    const ownerId = await addOwner(100_907);
    scriptModel([
      { callTool: setTimeZoneToolName, input: { timeZone: "Europe/Warsaw" } },
      { callTool: quietHoursToolName, input: { start: "23:00", end: "07:00" } },
      {
        callTool: updateProfileToolName,
        input: { action: "add", kind: "fact", text: "Goal: run twice a week" },
      },
      {
        callTool: updateProfileToolName,
        input: {
          action: "add",
          kind: "fact",
          text: "Habit to stop: late snacks",
        },
      },
      {
        callTool: updateProfileToolName,
        input: { action: "add", kind: "fact", text: "Wants Billy strict" },
      },
      { callTool: proactiveMessageBudgetToolName, input: { sends: 5 } },
      { callTool: setIdentityPresetToolName, input: { preset: "sharp" } },
      endTopic("rhythm", "answered"),
      { say: "Saved" },
    ]);
    await say(100_907, "Warsaw, quiet 23 to 7, I want to run twice a week");

    const rows = await runInDurableObject(
      await agentOf(ownerId),
      (_, state) => ({
        preferences: state.storage.sql
          .exec<{ key: string }>("SELECT key FROM owner_preferences")
          .toArray()
          .map((row) => row.key)
          .toSorted(),
        briefs: state.storage.sql
          .exec<{ state: string }>(
            "SELECT state FROM schedules WHERE set_by = 'agent'"
          )
          .toArray()
          .map((row) => row.state),
        profile: state.storage.sql
          .exec<{ text: string }>("SELECT text FROM profile_entries")
          .toArray()
          .map((row) => row.text),
      })
    );
    expect(rows.briefs).toEqual(["active"]);
    expect(rows.preferences).toEqual([
      "identity_preset",
      "proactive_message_budget",
      "quiet_hours",
      "time_zone",
    ]);
    expect(rows.profile).toEqual([
      "Goal: run twice a week",
      "Habit to stop: late snacks",
      "Wants Billy strict",
    ]);
  });

  it("asks the follow-up topics in the conversation when the Owner skipped rhythm and has no time zone", async () => {
    await addOwner(100_908);
    scriptModel([endTopic("rhythm", "skipped"), { say: "ok" }]);
    await say(100_908, "skip that");

    scriptModel([{ say: "hi" }]);
    await say(100_908, "what is open?");

    expect(lastOwnerContext()).toContain("goals_habits is the goals");
    expect(lastOwnerContext()).not.toContain("rhythm is the daily rhythm");
  });
});
