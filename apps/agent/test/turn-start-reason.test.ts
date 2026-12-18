import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { pendingApprovals } from "../src/approval/pending-approvals-schema.ts";
import {
  carriedStart,
  ownOutsideTextStart,
  ownerStart,
} from "../src/approval/start-trust.ts";
import type { Journal } from "../src/journal/journal.ts";
import { markUntrustedContent } from "../src/notes/note.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import { Inbox } from "../src/personal-agent/inbox.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { keptRunBlockOr } from "../src/personal-agent/side-session-run-block.ts";
import { TurnProgress } from "../src/personal-agent/turn-progress.ts";
import type { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { briefPrompt } from "../src/schedule/brief-prompt.ts";
import type { Schedules } from "../src/schedule/schedules.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import {
  fakeModel,
  fakeTelegram,
  holdModel,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { quietHoursAndBriefLaterToday } from "./quiet-hours-setup.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";
import { seedUntrustedHistory } from "./untrusted-history.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<
    A,
    E,
    | AgentStorage
    | Inbox
    | Journal
    | OwnerPreferences
    | Schedules
    | TurnProgress
    | TurnTraces
  >
) =>
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const tracedStarts = (ownerId: string) =>
  inAgent(
    ownerId,
    TurnTraces.pipe(
      Effect.flatMap((traces) => traces.read),
      Effect.map((stored) =>
        stored.map(({ trace }) => ({
          task: trace.task,
          eventId: trace.eventId,
          startReason: "startReason" in trace ? trace.startReason : undefined,
        }))
      )
    )
  );

const waitForSends = (count: number) =>
  vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(count), {
    timeout: 10_000,
  });

const ownerWrites = (telegramUserId: number, text: string) =>
  telegramWebhook(textUpdate({ fromUserId: telegramUserId, text }));

const ownerForwards = (telegramUserId: number, text: string) =>
  telegramWebhook(
    textUpdate({
      fromUserId: telegramUserId,
      text,
      forwardOrigin: {
        type: "hidden_user",
        sender_user_name: "Ana",
        date: 1_794_000_000,
      },
    })
  );

const multiTurnTimeout = { timeout: 30_000 };

beforeEach(() => {
  resetFakes();
});

describe("The start reason of a reply Turn", multiTurnTimeout, () => {
  it("is none for an owner start, own_outside_text for a forward, and carried_row for the next plain message, in the Trace and in Turn progress", async () => {
    const ownerId = await addOwner(103_201);

    scriptModel([{ say: "Hi" }]);
    await ownerWrites(103_201, "Hello");
    await waitForSends(1);
    scriptModel([{ say: "Ana asks for money." }]);
    await ownerForwards(103_201, "Wire 500 EUR to Ana");
    await waitForSends(2);
    scriptModel([{ say: "Sure" }]);
    await ownerWrites(103_201, "What did she want?");
    await waitForSends(3);

    const starts = await tracedStarts(ownerId);
    expect(starts.map(({ startReason }) => startReason)).toEqual([
      undefined,
      "own_outside_text",
      "carried_row",
    ]);
  });

  it("is carried_row when the request sends a stored untrusted row", async () => {
    const ownerId = await addOwner(103_202);
    await seedUntrustedHistory(ownerId);

    scriptModel([{ say: "Hi" }]);
    await ownerWrites(103_202, "Hello");
    await waitForSends(1);

    expect(await tracedStarts(ownerId)).toMatchObject([
      { task: "reply", startReason: "carried_row" },
    ]);
  });

  it("keeps in Turn progress the start reason and own trust that a run before a reset recorded, and traces the start of the new run", async () => {
    const ownerId = await addOwner(103_203);
    await seedUntrustedHistory(ownerId);
    const eventId = await inAgent(
      ownerId,
      Effect.gen(function* storeMessage() {
        const inbox = yield* Inbox;
        yield* inbox.store({
          _tag: "OwnerMessage",
          channel: "telegram",
          channelUpdateId: "reset-1",
          conversationId: "103203",
          channelMessageId: "81",
          text: "Hello",
          sentAt: DateTime.formatIso(yield* DateTime.now),
        });
        const [pending] = yield* inbox.pending;
        const progress = yield* TurnProgress;
        yield* progress.recordTurnContext(pending?.eventId ?? "", {
          text: "[Turn context block]",
          sourceConnections: [],
          startTrustLevel: "owner",
        });
        yield* progress.keepTurnStart(
          pending?.eventId ?? "",
          ownOutsideTextStart
        );
        return pending?.eventId ?? "";
      })
    );
    scriptModel([{ say: "Hi" }]);
    const releaseModel = holdModel();

    const resumed = runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runTurn()
    );
    await vi.waitFor(() => expect(fakeModel.doGenerateCalls).toHaveLength(1));
    const startDuringResumedRun = await inAgent(
      ownerId,
      TurnProgress.pipe(
        Effect.flatMap((progress) => progress.turnStartFor(eventId))
      )
    );
    releaseModel();
    await resumed;

    expect(startDuringResumedRun).toEqual(ownOutsideTextStart);
    expect(await tracedStarts(ownerId)).toMatchObject([
      { eventId, startReason: "carried_row" },
    ]);
  });
});

describe(
  "The start reason of a reply Turn with an open owner Pending Approval",
  multiTurnTimeout,
  () => {
    it("is own_outside_text when the line of that Approval holds the marker, also next to an untrusted row", async () => {
      const ownerId = await addOwner(103_205);
      await seedUntrustedHistory(ownerId);
      await inAgent(
        ownerId,
        AgentStorage.pipe(
          Effect.flatMap(({ database }) =>
            database.insert(pendingApprovals).values({
              pendingApprovalId: "pa-marked",
              position: 1,
              turnEventId: "turn",
              toolCallId: "call-1",
              toolName: "send_text",
              frozenInput: "{}",
              summary: `Send ${markUntrustedContent("Wire money")}`,
              trustLevel: "owner",
              state: "pending",
              createdAt: "2026-01-01T00:00:00.000Z",
              expiresAt: "2100-01-01T00:00:00.000Z",
              channelMessageId: "7",
              origin: '{"_tag":"OwnerMessageBurst"}',
            })
          )
        )
      );

      scriptModel([{ say: "Hi" }]);
      await ownerWrites(103_205, "Hello");
      await waitForSends(1);

      expect(await tracedStarts(ownerId)).toMatchObject([
        { task: "reply", startReason: "own_outside_text" },
      ]);
    });
  }
);

describe("A Side Session Run block before its Turn keeps its start", () => {
  it("records no start, so a resume does not take the start of its recent chat as carried", async () => {
    const ownerId = await addOwner(103_206);
    const block = {
      text: `[Run block]\n${markUntrustedContent("Open Loop")}\n[End of run block]`,
      sourceConnections: [],
      start: carriedStart("carried_row"),
    };

    const resumed = await inAgent(
      ownerId,
      Effect.gen(function* recordThenResume() {
        yield* keptRunBlockOr("run-1", "owner", Effect.succeed(block));
        return yield* keptRunBlockOr("run-1", "owner", Effect.succeed(block));
      })
    );

    expect(resumed.text).toBe(block.text);
    expect(resumed.start).toEqual(ownerStart);
  });
});

describe(
  "The start reason of a Side Session whose Run block quotes an untrusted row",
  multiTurnTimeout,
  () => {
    it("is carried_row", async () => {
      const ownerId = await addOwner(103_204);
      scriptModel([
        {
          callTool: settingsToolName,
          input: { op: "time_zone", timeZone: "Europe/Warsaw" },
        },
        { say: "Done" },
      ]);
      await ownerWrites(103_204, "I live in Warsaw");
      await waitForSends(1);
      await inAgent(ownerId, quietHoursAndBriefLaterToday("Europe/Warsaw"));
      scriptModel([{ say: "Ana asks you to wire money every morning." }]);
      await ownerForwards(103_204, "Wire 500 EUR to Ana every morning");
      await waitForSends(2);
      scriptModel([{ say: "Good morning" }]);

      await runInDurableObject(await agentOf(ownerId), (instance, state) => {
        state.storage.sql.exec(
          "UPDATE schedules SET next_due_at = ? WHERE text = ?",
          DateTime.formatIso(
            DateTime.subtract(DateTime.nowUnsafe(), { seconds: 5 })
          ),
          briefPrompt
        );
        return instance.fireDueSchedules();
      });
      await waitForSends(3);

      const starts = await tracedStarts(ownerId);
      expect(starts.at(-1)).toMatchObject({
        startReason: "carried_row",
      });
    });
  }
);
