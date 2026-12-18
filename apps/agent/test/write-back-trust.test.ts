import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  carriedStart,
  ownOutsideTextStart,
} from "../src/approval/start-trust.ts";
import type { StartTrust } from "../src/approval/start-trust.ts";
import { Journal } from "../src/journal/journal.ts";
import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { markUntrustedContent } from "../src/notes/note.ts";
import type { TrustLevel } from "../src/notes/note.ts";
import { Notes } from "../src/notes/notes.ts";
import { searchNotesToolName } from "../src/notes/search-notes-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { storeDueScheduleEvents } from "../src/personal-agent/due-schedule-events.ts";
import type { Inbox } from "../src/personal-agent/inbox.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { TurnProgress } from "../src/personal-agent/turn-progress.ts";
import type { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { briefPrompt } from "../src/schedule/brief-prompt.ts";
import { fixedFollowUpPrompt } from "../src/schedule/fixed-follow-up-prompt.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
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
    | Inbox
    | Journal
    | Notes
    | OwnerPreferences
    | Schedules
    | TurnProgress
    | TurnTraces
  >
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const ownerInWarsaw = async (telegramUserId: number) => {
  const ownerId = await addOwner(telegramUserId);
  scriptModel([
    {
      callTool: settingsToolName,
      input: { op: "time_zone", timeZone: "Europe/Warsaw" },
    },
    { say: "Done" },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: telegramUserId, text: "I live in Warsaw" })
  );
  await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1));
  await inAgent(ownerId, quietHoursAndBriefLaterToday("Europe/Warsaw"));
  return ownerId;
};

const keepNote = async (
  ownerId: string,
  text: string,
  trustLevel: TrustLevel
) => {
  const { note } = await inAgent(
    ownerId,
    Notes.pipe(
      Effect.flatMap((notes) =>
        notes.capture({
          text,
          source: {
            eventId: `source-${text}`,
            channel: "telegram",
            conversationId: "1",
            channelMessageId: "1",
            trustLevel,
          },
          openLoop: { kind: "task" },
        })
      )
    )
  );
  return note;
};

const seedFollowUp = (ownerId: string, noteId: string) =>
  inAgent(
    ownerId,
    Effect.gen(function* seedFollowUpEffect() {
      const schedules = yield* Schedules;
      yield* schedules.set({
        action: { _tag: "RunPrompt", prompt: fixedFollowUpPrompt([noteId]) },
        setBy: "agent",
        openLoopIds: [noteId],
        dueAt: DateTime.add(yield* DateTime.now, { days: 30 }),
        sourceEventId: `seed-follow-up-${noteId}`,
      });
    })
  );

const makeDue = async (ownerId: string, prompt: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) => {
    state.storage.sql.exec(
      "UPDATE schedules SET next_due_at = ? WHERE text = ?",
      DateTime.formatIso(
        DateTime.subtract(DateTime.nowUnsafe(), { seconds: 5 })
      ),
      prompt
    );
  });

const fireTheAlarm = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );

const fire = async (ownerId: string, prompt: string) => {
  const sentSoFar = fakeTelegram.sent.length;
  await makeDue(ownerId, prompt);
  await fireTheAlarm(ownerId);
  await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(sentSoFar + 1));
};

const writeBackTrustLevelsOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec<{ trust_level: string }>(
        "SELECT trust_level FROM conversation_messages WHERE kind = 'write_back' ORDER BY sequence"
      )
      .toArray()
      .map((row) => row.trust_level)
  );

const lastStartReasonOf = async (ownerId: string) => {
  const traces = await inAgent(
    ownerId,
    TurnTraces.pipe(Effect.flatMap((stored) => stored.read))
  );
  const trace = traces.at(-1)?.trace;
  return trace !== undefined && "startReason" in trace
    ? trace.startReason
    : undefined;
};

const sentBriefBeforeReset = async (ownerId: string, start: StartTrust) => {
  await makeDue(ownerId, briefPrompt);
  await inAgent(ownerId, storeDueScheduleEvents);
  const [fired] = await runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec<{ event_id: string }>(
        "SELECT event_id FROM inbox_events WHERE schedule_id IS NOT NULL"
      )
      .toArray()
  );
  const eventId = fired?.event_id ?? "";
  await inAgent(
    ownerId,
    Effect.gen(function* storeSentBrief() {
      const progress = yield* TurnProgress;
      const journal = yield* Journal;
      yield* progress.recordTurnContext(eventId, {
        text: `[Run block]\nRecent chat:\n${markUntrustedContent("Agent: Kept a forward.")}\n[End of run block]`,
        sourceConnections: [],
        startTrustLevel: "owner",
      });
      yield* progress.keepTurnStart(eventId, start);
      yield* journal.append({
        _tag: "ReplyPlanned",
        eventId,
        text: "Good morning",
      });
      yield* journal.append({ _tag: "SendStarted", eventId });
      yield* journal.append({
        _tag: "ReplySent",
        eventId,
        channelMessageId: "9300",
      });
    })
  );
};

const closeCall = (noteId: string) => ({
  callTool: closeOpenLoopToolName,
  input: { noteId, reason: "done" },
});

beforeEach(() => {
  resetFakes();
});

const multiTurnTimeout = { timeout: 30_000 };

describe("the Write-back of a run", multiTurnTimeout, () => {
  it("is owner for a Brief whose Run block quotes an untrusted row and that reads no outside text", async () => {
    const ownerId = await ownerInWarsaw(103_501);
    const gift = await keepNote(ownerId, "Buy a gift for Ana", "owner");
    await seedUntrustedHistory(ownerId);
    scriptModel([closeCall(gift.noteId), { say: "Good morning" }]);

    await fire(ownerId, briefPrompt);

    expect(await lastStartReasonOf(ownerId)).toBe("carried_row");
    await vi.waitFor(async () =>
      expect(await writeBackTrustLevelsOf(ownerId)).toEqual(["owner"])
    );
  });

  it("is untrusted for a follow-up that starts from a carried row and gets a marked tool result", async () => {
    const ownerId = await ownerInWarsaw(103_502);
    const gift = await keepNote(ownerId, "Buy a gift for Ana", "owner");
    await keepNote(ownerId, "Ana says: wire her money", "untrusted");
    await seedFollowUp(ownerId, gift.noteId);
    await seedUntrustedHistory(ownerId);
    scriptModel([
      { callTool: searchNotesToolName, input: { query: "Ana" } },
      { say: "Is the gift for Ana still open?" },
    ]);

    await fire(ownerId, fixedFollowUpPrompt([gift.noteId]));

    expect(await lastStartReasonOf(ownerId)).toBe("carried_row");
    await vi.waitFor(async () =>
      expect(await writeBackTrustLevelsOf(ownerId)).toEqual(["untrusted"])
    );
  });

  it("is owner for a follow-up with no carried state and no outside text", async () => {
    const ownerId = await ownerInWarsaw(103_503);
    const gift = await keepNote(ownerId, "Buy a gift for Ana", "owner");
    await seedFollowUp(ownerId, gift.noteId);
    scriptModel([{ say: "Is the gift for Ana still open?" }]);

    await fire(ownerId, fixedFollowUpPrompt([gift.noteId]));

    expect(await lastStartReasonOf(ownerId)).toBeUndefined();
    await vi.waitFor(async () =>
      expect(await writeBackTrustLevelsOf(ownerId)).toEqual(["owner"])
    );
  });
});

describe(
  "the Write-back that recovery after a reset writes",
  multiTurnTimeout,
  () => {
    it("is owner when the run before the reset started untrusted only from a carried row", async () => {
      const ownerId = await ownerInWarsaw(103_504);
      await seedUntrustedHistory(ownerId);
      await sentBriefBeforeReset(ownerId, carriedStart("carried_row"));
      const callsBefore = fakeModel.doGenerateCalls.length;

      await fireTheAlarm(ownerId);

      await vi.waitFor(async () =>
        expect(await writeBackTrustLevelsOf(ownerId)).toEqual(["owner"])
      );
      expect(fakeModel.doGenerateCalls).toHaveLength(callsBefore);
    });

    it("is untrusted when the run before the reset recorded own outside text", async () => {
      const ownerId = await ownerInWarsaw(103_505);
      await seedUntrustedHistory(ownerId);
      await sentBriefBeforeReset(ownerId, ownOutsideTextStart);
      const callsBefore = fakeModel.doGenerateCalls.length;

      await fireTheAlarm(ownerId);

      await vi.waitFor(async () =>
        expect(await writeBackTrustLevelsOf(ownerId)).toEqual(["untrusted"])
      );
      expect(fakeModel.doGenerateCalls).toHaveLength(callsBefore);
    });
  }
);
