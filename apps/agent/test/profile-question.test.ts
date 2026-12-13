import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { Journal } from "../src/journal/journal.ts";
import { endOnboardingTopicToolName } from "../src/onboarding/end-onboarding-topic-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { storeDueScheduleEvents } from "../src/personal-agent/due-schedule-events.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { setTimeZoneToolName } from "../src/preferences/set-time-zone-tool.ts";
import { profileLimitsOf } from "../src/profile/profile-limits.ts";
import { Profile } from "../src/profile/profile.ts";
import { updateProfileToolName } from "../src/profile/update-profile-tool.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import {
  fakeModel,
  fakeTelegram,
  instructionsAndContextOf,
  memoryReviewRequestsOf,
  resetFakes,
  scriptMemoryReview,
  scriptModel,
} from "./fakes.ts";
import type { ScriptedModelStep } from "./fakes.ts";
import {
  everyStoreText,
  rowsOf,
  tapApprove,
  waitForReplies,
} from "./forget-test-agent.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const oldJob = "I work at Initech";
const oldHome = "I live in Gdansk";
const newJobMessage = "First week at Globex, I am wiped out";
const question = "Are you still at Initech?";
const longWait = { timeout: 10_000 };

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const says = async (
  userId: number,
  text: string,
  steps: readonly ScriptedModelStep[] = [{ say: "Ok." }]
) => {
  const sent = fakeTelegram.sent.length;
  scriptModel(steps);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text, messageId: 7000 + sent })
  );
  await waitForReplies(sent + 1);
  vi.setSystemTime(Date.now() + 2000);
};

const endTopic = (topic: string) => ({
  callTool: endOnboardingTopicToolName,
  input: { topic, outcome: "skipped" },
});

const ownerWithBrief = async (
  userId: number,
  endedTopics: readonly string[] = ["rhythm", "goals_habits", "services"]
) => {
  const ownerId = await addOwner(userId);
  await says(userId, "I am in Warsaw", [
    { callTool: setTimeZoneToolName, input: { timeZone: "Europe/Warsaw" } },
    ...endedTopics.map(endTopic),
    { say: "Done." },
  ]);
  return ownerId;
};

const knowsFact = async (ownerId: string, text: string) => {
  const entryId = await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Profile.pipe(
        Effect.flatMap((profile) =>
          profile.add({
            kind: "fact",
            source: "owner",
            text,
            eventId: "seed",
            limits: profileLimitsOf(defaultBehaviorConfig),
          })
        ),
        Effect.map(({ entry }) => entry.entryId)
      )
    )
  );
  vi.setSystemTime(Date.now() + 2000);
  return entryId;
};

const factsOf = async (ownerId: string) => {
  const rows = await rowsOf<{ text: string }>(
    ownerId,
    "SELECT text FROM profile_entries ORDER BY added_at"
  );
  return rows.map(({ text }) => text);
};

const questionsOf = (ownerId: string) =>
  rowsOf<{ entry_id: string; asked_at: string | null }>(
    ownerId,
    "SELECT entry_id, asked_at FROM profile_questions"
  );

const makeDue = (ownerId: string, which: string) =>
  agentOf(ownerId).then((agent) =>
    runInDurableObject(agent, (_, state) => {
      state.storage.sql.exec(
        `UPDATE schedules SET next_due_at = ? WHERE state = 'active' AND ${which}`,
        new Date(Date.now() - 1000).toISOString()
      );
      vi.setSystemTime(Date.now() + 2000);
    })
  );

const fireDue = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );

const nightTraces = (ownerId: string) =>
  rowsOf<{ record: string }>(
    ownerId,
    "SELECT record FROM turn_traces WHERE result LIKE 'night_review%' ORDER BY sequence"
  );

const night = async (
  ownerId: string,
  changes: readonly Record<string, unknown>[]
) => {
  scriptMemoryReview([{ changes }]);
  await vi.waitFor(
    async () =>
      expect(
        await rowsOf(
          ownerId,
          "SELECT schedule_id FROM schedules WHERE action = 'night_review' AND state = 'active'"
        )
      ).toHaveLength(1),
    longWait
  );
  const before = await nightTraces(ownerId);
  await makeDue(ownerId, "action = 'night_review'");
  await fireDue(ownerId);
  return vi.waitFor(async () => {
    const traces = await nightTraces(ownerId);
    expect(traces).toHaveLength(before.length + 1);
    const { reviewSteps } = JSON.parse(traces.at(-1)?.record ?? "{}") as {
      reviewSteps: unknown[];
    };
    return reviewSteps[0];
  }, longWait);
};

const briefEnds = (ownerId: string) =>
  advanceUntil(async () =>
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      )
    ).toEqual([])
  );

const brief = async (
  ownerId: string,
  steps: readonly ScriptedModelStep[] = [{ say: "Good morning." }]
) => {
  const calls = fakeModel.doGenerateCalls.length;
  scriptModel(steps);
  await makeDue(ownerId, "set_by = 'agent'");
  await fireDue(ownerId);
  await vi.waitFor(
    () => expect(fakeModel.doGenerateCalls.length).toBeGreaterThan(calls),
    longWait
  );
  await briefEnds(ownerId);
  return instructionsAndContextOf(
    fakeModel.doGenerateCalls.at(-1)?.prompt ?? []
  );
};

const ask = (profileFact = "p1", message = "m1") => ({
  kind: "ask",
  profileFact,
  message,
});

const askedSection = (entryId: string, text: string) =>
  `does not fit the Profile fact ${entryId}: "${text}"`;

const anyQuestion = "Profile question:";

const contradictedJob = async (
  userId: number,
  endedTopics?: readonly string[]
) => {
  const ownerId = await ownerWithBrief(userId, endedTopics);
  const entryId = await knowsFact(ownerId, oldJob);
  await says(userId, newJobMessage);
  expect(await night(ownerId, [ask("p1", "m2")])).toMatchObject({
    changes: { ask: 1 },
  });
  return { ownerId, entryId };
};

useFakeClock();

beforeEach(() => {
  vi.setSystemTime(
    DateTime.toEpochMillis(
      DateTime.setPartsUtc(DateTime.nowUnsafe(), {
        hour: 10,
        minute: 0,
        second: 0,
        millisecond: 0,
      })
    )
  );
  resetFakes();
});

describe("a contradicted Profile fact", { timeout: 60_000 }, () => {
  it("is not changed, and one Brief asks about it once", async () => {
    const { ownerId, entryId } = await contradictedJob(959_001);
    const sent = fakeTelegram.sent.length;

    expect(memoryReviewRequestsOf().at(-1)?.profileFacts).toEqual([
      { id: "p1", text: oldJob },
    ]);
    expect(await factsOf(ownerId)).toEqual([oldJob]);
    expect(
      await rowsOf(ownerId, "SELECT change_id FROM night_review_changes")
    ).toEqual([]);

    expect(await brief(ownerId, [{ say: question }])).toContain(
      askedSection(entryId, oldJob)
    );
    expect(fakeTelegram.sent).toHaveLength(sent + 1);
    expect(await questionsOf(ownerId)).toEqual([
      { entry_id: entryId, asked_at: expect.any(String) },
    ]);

    expect(await brief(ownerId)).not.toContain(anyQuestion);
    await says(959_001, "Globex again today");
    expect(await night(ownerId, [ask()])).toMatchObject({ dropped: 1 });
    expect(await brief(ownerId)).not.toContain(anyQuestion);
    expect(await factsOf(ownerId)).toEqual([oldJob]);
  });

  it("changes when the Owner answers the Brief in a normal Turn", async () => {
    const { ownerId, entryId } = await contradictedJob(959_002);
    await brief(ownerId, [{ say: question }]);

    await says(959_002, "No, I work at Globex now", [
      {
        callTool: updateProfileToolName,
        input: { action: "remove", entryId },
      },
      {
        callTool: updateProfileToolName,
        input: { action: "add", kind: "fact", text: "I work at Globex now" },
      },
      { say: "Noted." },
    ]);

    const prompt = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
    expect(prompt).toContain(question);
    expect(prompt).toContain(
      `asked if the Profile fact ${entryId} is still true`
    );
    expect(await factsOf(ownerId)).toEqual(["I work at Globex now"]);
  });

  it("waits while a Brief has an onboarding question", async () => {
    const { ownerId } = await contradictedJob(959_003, [
      "rhythm",
      "goals_habits",
    ]);

    const first = await brief(ownerId);
    expect(first).toContain("about the services to connect");
    expect(first).not.toContain(anyQuestion);
    expect(await brief(ownerId)).toContain(anyQuestion);
  });

  it("stays open after a Brief that was not sent", async () => {
    const { ownerId, entryId } = await contradictedJob(959_004);

    expect(
      await brief(ownerId, [
        { error: "down" },
        { error: "down" },
        { error: "down" },
      ])
    ).toContain(anyQuestion);
    expect(await questionsOf(ownerId)).toEqual([
      { entry_id: entryId, asked_at: null },
    ]);
    expect(await brief(ownerId)).toContain(anyQuestion);
    expect(await brief(ownerId)).not.toContain(anyQuestion);
  });

  it("counts as asked when a reset follows the send of the Brief", async () => {
    const { ownerId, entryId } = await contradictedJob(959_005);
    const agent = await agentOf(ownerId);
    await makeDue(ownerId, "set_by = 'agent'");
    await runInDurableObject(agent, (instance) =>
      instance.runtime.runPromise(
        Effect.gen(function* sentBeforeReset() {
          yield* storeDueScheduleEvents;
          const journal = yield* Journal;
          const fired = (yield* journal.readOfKind("ScheduleFired")).at(-1);
          const eventId = fired?.record.eventId ?? "";
          yield* journal.append({
            _tag: "ReplyPlanned",
            eventId,
            text: question,
          });
          yield* journal.append({ _tag: "SendStarted", eventId });
          yield* journal.append({
            _tag: "ReplySent",
            eventId,
            channelMessageId: "99",
          });
        })
      )
    );
    await runInDurableObject(agent, (_, state) =>
      state.storage.sql.exec(
        "UPDATE profile_questions SET brief_event_id = (SELECT event_id FROM inbox_events WHERE state = 'pending')"
      )
    );

    await fireDue(ownerId);
    await briefEnds(ownerId);

    expect(await questionsOf(ownerId)).toEqual([
      { entry_id: entryId, asked_at: expect.any(String) },
    ]);
    expect(await brief(ownerId)).not.toContain(anyQuestion);
  });
});

describe("an open question about the Profile", { timeout: 60_000 }, () => {
  it("goes away with no Brief line when the fact is removed, and then another one can open", async () => {
    const { ownerId, entryId } = await contradictedJob(959_010);
    const homeId = await knowsFact(ownerId, oldHome);
    await says(959_010, "drop the job fact", [
      { callTool: updateProfileToolName, input: { action: "remove", entryId } },
      { say: "Done." },
    ]);

    expect(await brief(ownerId)).not.toContain(anyQuestion);
    expect(await questionsOf(ownerId)).toEqual([]);

    await says(959_010, "I sleep in my new flat in Krakow");
    expect(await night(ownerId, [ask("p1", "m2")])).toMatchObject({
      changes: { ask: 1 },
    });
    expect(await brief(ownerId)).toContain(askedSection(homeId, oldHome));
  });

  it("is the only one, and each wrong or malformed question drops alone", async () => {
    const userId = 959_011;
    const ownerId = await ownerWithBrief(userId);
    await knowsFact(ownerId, oldJob);
    await knowsFact(ownerId, oldHome);
    await says(userId, "New job at Globex and a new flat in Krakow");
    await knowsFact(ownerId, "I have a dog");

    const step = await night(ownerId, [
      ask("p9", "m2"),
      ask("p1", "m9"),
      ask("p3", "m2"),
      { kind: "ask", profileFact: 1 },
      { kind: "other" },
      ask("p2", "m2"),
      ask("p1", "m2"),
      { kind: "save", fact: "The Owner works at Globex", message: "m2" },
    ]);

    expect(step).toMatchObject({
      result: "changed",
      changes: { ask: 1, save: 1 },
      dropped: 6,
    });
    expect(await brief(ownerId)).toContain(oldHome);
    expect(await questionsOf(ownerId)).toHaveLength(1);
  });

  it.each([
    { name: "before the Brief", asks: false, userId: 959_020 },
    { name: "after the Brief", asks: true, userId: 959_021 },
  ])(
    "leaves no id and no text after a Forget of the fact $name",
    async ({ asks, userId }) => {
      const { ownerId, entryId } = await contradictedJob(userId);
      if (asks) {
        await brief(ownerId, [{ say: question }]);
        await says(userId, "Later, please");
      }
      const sent = fakeTelegram.sent.length;
      scriptModel([
        {
          callTool: forgetPreviewToolName,
          input: { noteIds: [], profileEntryIds: [entryId] },
        },
        { say: "Tap Approve to delete it." },
        { say: "Deleted." },
      ]);
      await telegramWebhook(
        textUpdate({ fromUserId: userId, text: "Forget my job" })
      );
      await waitForReplies(sent + 2);
      const [approval] = await rowsOf<{
        pending_approval_id: string;
        channel_message_id: string;
      }>(
        ownerId,
        "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE kind = 'forget_plan' AND channel_message_id IS NOT NULL"
      );
      await tapApprove(userId, {
        pendingApprovalId: approval?.pending_approval_id ?? "",
        messageId: Number(approval?.channel_message_id),
      });
      await vi.waitFor(
        async () => expect(await factsOf(ownerId)).toEqual([]),
        longWait
      );

      const stored = await everyStoreText(ownerId);
      expect(
        stored.filter((row) => row.includes(entryId) || row.includes("Initech"))
      ).toEqual([]);
      expect(await questionsOf(ownerId)).toEqual([]);
      expect(await brief(ownerId)).not.toContain(anyQuestion);
    }
  );
});
