import {
  abortAllDurableObjects,
  env,
  runInDurableObject,
} from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Journal } from "../src/journal/journal.ts";
import type { JournalEntry, JournalRecord } from "../src/journal/journal.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { deliveryStateOfEntries } from "../src/personal-agent/delivery.ts";
import { storeDueScheduleEvents } from "../src/personal-agent/due-schedule-events.ts";
import { Inbox } from "../src/personal-agent/inbox.ts";
import { OwnerChannelConversation } from "../src/personal-agent/owner-channel-conversation.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import { fakeTelegram, resetFakes } from "./fakes.ts";
import { addOwner } from "./telegram-requests.ts";

const entriesOf = (records: readonly JournalRecord[]): JournalEntry[] =>
  records.map((record, sequence) => ({
    sequence,
    ownerId: OwnerIdSchema.make("owner"),
    recordedAt: "2026-01-01T00:00:00.000Z",
    record,
  }));

const eventId = "event-1";

const planned: JournalRecord = {
  _tag: "ReplyPlanned",
  eventId,
  text: "planned text",
};
const started: JournalRecord = { _tag: "SendStarted", eventId };
const sent: JournalRecord = {
  _tag: "ReplySent",
  eventId,
  channelMessageId: "9100",
};
const refused: JournalRecord = {
  _tag: "ReplyFailed",
  eventId,
  reason: "refused",
};
const turnFailed: JournalRecord = {
  _tag: "TurnFailed",
  eventId,
  reason: "model down",
};

const stateAfter = (...records: readonly JournalRecord[]) =>
  deliveryStateOfEntries(entriesOf(records));

describe("the Delivery state of an Event", () => {
  it("is Unsent with no delivery entries, and after a reset following ReplyPlanned", () => {
    expect(stateAfter()).toEqual({ _tag: "Unsent" });
    expect(stateAfter(planned)).toEqual({ _tag: "Unsent" });
  });

  it("is Sent after ReplySent, also when the reset comes before completion", () => {
    expect(stateAfter(planned, started, sent)).toEqual({
      _tag: "Sent",
      text: "planned text",
      channelMessageId: "9100",
    });
  });

  it("is SendFailed after a refused send that has no recorded failed Turn", () => {
    expect(stateAfter(planned, started, refused)).toEqual({
      _tag: "SendFailed",
      text: "planned text",
      reason: "refused",
    });
  });

  it("is Unconfirmed after a reset that follows SendStarted", () => {
    expect(stateAfter(planned, started)).toEqual({
      _tag: "Unconfirmed",
      text: "planned text",
    });
  });

  it("is FailedNoticePending after TurnFailed and before the notice is sent", () => {
    expect(stateAfter(turnFailed)).toEqual({ _tag: "FailedNoticePending" });
    expect(stateAfter(turnFailed, planned)).toEqual({
      _tag: "FailedNoticePending",
    });
  });

  it("is FailedNoticeSent after the notice is confirmed", () => {
    expect(stateAfter(turnFailed, planned, started, sent)).toEqual({
      _tag: "FailedNoticeSent",
      text: "planned text",
    });
  });

  it("is FailedNoticeRefused when the notice send fails, and SendFailureRecorded after a failed send of a reply", () => {
    expect(stateAfter(turnFailed, planned, started, refused)).toMatchObject({
      _tag: "FailedNoticeRefused",
    });
    expect(
      stateAfter(planned, started, refused, {
        ...turnFailed,
        reason: "refused",
      })
    ).toEqual({
      _tag: "SendFailureRecorded",
      text: "planned text",
      reason: "refused",
    });
  });

  it("follows the newest plan when a reaction plan and a text plan are both in the Journal", () => {
    const target = {
      conversationId: "6100",
      channelMessageId: "91",
      emoji: "✍",
    };
    const reaction: JournalRecord = {
      _tag: "ReplyPlanned",
      eventId,
      text: "",
      reaction: target,
    };

    expect(stateAfter(reaction, planned, started)).toEqual({
      _tag: "Unconfirmed",
      text: "planned text",
    });
    expect(stateAfter(reaction, planned, started, sent)).toEqual({
      _tag: "Sent",
      text: "planned text",
      reaction: undefined,
      channelMessageId: "9100",
    });
    expect(stateAfter(planned, reaction, started)).toEqual({
      _tag: "ReactionUnconfirmed",
      reaction: target,
    });
    expect(stateAfter(planned, reaction, started, sent)).toEqual({
      _tag: "Sent",
      text: undefined,
      reaction: "✍",
      channelMessageId: "9100",
    });
  });

  it("is Silent after StayedSilent, so recovery never sends for the Event", () => {
    expect(stateAfter({ _tag: "StayedSilent", eventId })).toEqual({
      _tag: "Silent",
    });
  });

  it("is FailedNoticeUnconfirmed after a reset that follows the start of the notice send", () => {
    expect(stateAfter(turnFailed, planned, started)).toEqual({
      _tag: "FailedNoticeUnconfirmed",
      text: "planned text",
    });
  });
});

beforeEach(() => {
  resetFakes();
});

const seedFiredScheduledTask = async (telegramUserId: number) => {
  const ownerId = await addOwner(telegramUserId);
  const agent = await personalAgentFor(
    env.PERSONAL_AGENT,
    OwnerIdSchema.make(ownerId)
  );
  const seeded = await runInDurableObject(agent, (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* seedEffect() {
        const schedules = yield* Schedules;
        const inbox = yield* Inbox;
        const conversation = yield* OwnerChannelConversation;
        yield* conversation.remember({
          _tag: "OwnerMessage",
          channel: "telegram",
          channelUpdateId: "seed-owner-message",
          conversationId: String(telegramUserId),
          channelMessageId: "1",
          text: "hi",
          sentAt: DateTime.formatIso(yield* DateTime.now),
        });
        const now = yield* DateTime.now;
        yield* schedules.set({
          action: { _tag: "RunPrompt", prompt: "List my tasks" },
          setBy: "owner",
          dueAt: DateTime.subtract(now, { seconds: 5 }),
          sourceEventId: "seed",
        });
        yield* storeDueScheduleEvents;
        const [event] = yield* inbox.pending;
        return event;
      })
    )
  );
  return { ownerId, agent, eventId: seeded?.eventId ?? "" };
};

const traceTasksOf = async (ownerId: string) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (instance) =>
      instance.runtime.runPromise(
        TurnTraces.pipe(
          Effect.flatMap((traces) => traces.read),
          Effect.map((stored) => stored.map(({ trace }) => trace.task))
        )
      )
  );

describe("a Scheduled Task Event after a reset", () => {
  it("gets a scheduled_task Trace when the reset comes after ReplyPlanned", async () => {
    const {
      ownerId,
      agent,
      eventId: firedEventId,
    } = await seedFiredScheduledTask(100_033);
    await runInDurableObject(agent, (instance) =>
      instance.runtime.runPromise(
        Journal.pipe(
          Effect.flatMap((journal) =>
            journal.append({
              _tag: "ReplyPlanned",
              eventId: firedEventId,
              text: "result",
            })
          )
        )
      )
    );
    await abortAllDurableObjects();

    await runInDurableObject(
      await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
      (instance) => instance.runTurn()
    );

    await vi.waitFor(async () =>
      expect(await traceTasksOf(ownerId)).toEqual(["scheduled_task"])
    );
    expect(fakeTelegram.sent).toHaveLength(1);
  });
});
