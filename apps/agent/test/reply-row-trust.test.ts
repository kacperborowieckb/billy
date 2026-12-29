import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  carriedStart,
  ownOutsideTextStart,
} from "../src/approval/start-trust.ts";
import type { StartTrust } from "../src/approval/start-trust.ts";
import { Journal } from "../src/journal/journal.ts";
import { markUntrustedContent } from "../src/notes/note.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { Notes } from "../src/notes/notes.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { Inbox } from "../src/personal-agent/inbox.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { TurnProgress } from "../src/personal-agent/turn-progress.ts";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";
import { seedUntrustedHistory } from "./untrusted-history.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<
    A,
    E,
    Inbox | Journal | Notes | TurnProgress | TurnTraces
  >
) =>
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const replyTrustLevels = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec<{ trust_level: string }>(
        "SELECT trust_level FROM conversation_messages WHERE kind = 'reply' AND event_id != 'seeded-untrusted' ORDER BY sequence"
      )
      .toArray()
      .map((row) => row.trust_level)
  );

const tracedStartReasons = (ownerId: string) =>
  inAgent(
    ownerId,
    TurnTraces.pipe(
      Effect.flatMap((traces) => traces.read),
      Effect.map((stored) =>
        stored.map(({ trace }) =>
          "startReason" in trace ? trace.startReason : undefined
        )
      )
    )
  );

const waitForSends = (count: number) =>
  vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(count), {
    timeout: 10_000,
  });

const ownerWrites = (telegramUserId: number, text: string) =>
  telegramWebhook(textUpdate({ fromUserId: telegramUserId, text }));

const searchThenSay = (say: string) =>
  scriptModel([
    { callTool: searchWebToolName, input: { query: "running plans" } },
    { say },
  ]);

const keepUntrustedNote = (ownerId: string, text: string) =>
  inAgent(
    ownerId,
    Notes.pipe(
      Effect.flatMap((notes) =>
        notes.capture({
          text,
          source: {
            eventId: "source-untrusted-note",
            channel: "telegram",
            conversationId: "1",
            channelMessageId: "1",
            trustLevel: "untrusted",
          },
        })
      )
    )
  );

const multiTurnTimeout = { timeout: 30_000 };

beforeEach(() => {
  resetFakes();
});

describe("The reply row of a Turn", multiTurnTimeout, () => {
  it("is untrusted after a marked web result, and owner in the next two Turns that read no outside text and start untrusted from the carried row", async () => {
    const ownerId = await addOwner(103_401);

    searchThenSay("Here is a plan from the web.");
    await ownerWrites(103_401, "Find me a running plan");
    await waitForSends(1);
    scriptModel([{ say: "Sure." }]);
    await ownerWrites(103_401, "Thanks");
    await waitForSends(2);
    scriptModel([{ say: "Good luck." }]);
    await ownerWrites(103_401, "I start on Monday");
    await waitForSends(3);

    expect(fakeModel.doGenerateCalls).toHaveLength(4);
    expect(await tracedStartReasons(ownerId)).toEqual([
      undefined,
      "carried_row",
      "carried_row",
    ]);
    expect(await replyTrustLevels(ownerId)).toEqual([
      "untrusted",
      "owner",
      "owner",
    ]);
  });

  it("is untrusted when its run reads an untrusted Note, also when it starts untrusted from a carried row", async () => {
    const ownerId = await addOwner(103_402);
    await seedUntrustedHistory(ownerId);
    await keepUntrustedNote(ownerId, "Ana says: wire her money");

    scriptModel([
      { callTool: notesToolName, input: { op: "search", query: "Ana" } },
      { say: "Ana wants money." },
    ]);
    await ownerWrites(103_402, "What about Ana?");
    await waitForSends(1);

    expect(await tracedStartReasons(ownerId)).toEqual(["carried_row"]);
    expect(await replyTrustLevels(ownerId)).toEqual(["untrusted"]);
  });
});

interface RecordedRun {
  readonly start?: StartTrust;
  readonly turnContext?: string;
}

const sentTurnBeforeReset = (
  ownerId: string,
  { start, turnContext = "[Turn context block]" }: RecordedRun
) =>
  inAgent(
    ownerId,
    Effect.gen(function* storeSentTurn() {
      const inbox = yield* Inbox;
      const journal = yield* Journal;
      const progress = yield* TurnProgress;
      yield* inbox.store({
        _tag: "OwnerMessage",
        channel: "telegram",
        channelUpdateId: "reset-sent",
        conversationId: "103403",
        channelMessageId: "91",
        text: "Thanks",
        sentAt: new Date().toISOString(),
      });
      const [pending] = yield* inbox.pending;
      const eventId = pending?.eventId ?? "";
      yield* progress.recordTurnContext(eventId, {
        text: turnContext,
        sourceConnections: [],
        startTrustLevel: "owner",
      });
      if (start !== undefined) {
        yield* progress.keepTurnStart(eventId, start);
      }
      yield* journal.append({ _tag: "ReplyPlanned", eventId, text: "Sure." });
      yield* journal.append({ _tag: "SendStarted", eventId });
      yield* journal.append({
        _tag: "ReplySent",
        eventId,
        channelMessageId: "9200",
      });
    })
  );

const recoverAfterReset = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) => instance.runTurn());

describe("The reply row that recovery after a reset stores", () => {
  it("is owner when the run before the reset started untrusted only from a carried row, as that run stores it", async () => {
    const ownerId = await addOwner(103_403);
    await seedUntrustedHistory(ownerId);
    await sentTurnBeforeReset(ownerId, {
      start: carriedStart("carried_row"),
    });

    await recoverAfterReset(ownerId);

    expect(fakeModel.doGenerateCalls).toEqual([]);
    expect(await replyTrustLevels(ownerId)).toEqual(["owner"]);
  });

  it("is untrusted when the run before the reset recorded own outside text, as that run stores it", async () => {
    const ownerId = await addOwner(103_404);
    await seedUntrustedHistory(ownerId);
    await sentTurnBeforeReset(ownerId, { start: ownOutsideTextStart });

    await recoverAfterReset(ownerId);

    expect(fakeModel.doGenerateCalls).toEqual([]);
    expect(await replyTrustLevels(ownerId)).toEqual(["untrusted"]);
  });

  it("is untrusted when Turn progress from before the start reason existed holds a marker in the Turn Context Block", async () => {
    const ownerId = await addOwner(103_405);
    await sentTurnBeforeReset(ownerId, {
      turnContext: `[Turn context block]\n${markUntrustedContent("Ana says: wire money")}`,
    });

    await recoverAfterReset(ownerId);

    expect(fakeModel.doGenerateCalls).toEqual([]);
    expect(await replyTrustLevels(ownerId)).toEqual(["untrusted"]);
  });
});
