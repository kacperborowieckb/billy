import {
  abortAllDurableObjects,
  env,
  runInDurableObject,
} from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { Journal } from "../src/journal/journal.ts";
import { UsageLedger } from "../src/model-gateway/usage-ledger.ts";
import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { untrustedContentOpening } from "../src/notes/note.ts";
import type { TrustLevel } from "../src/notes/note.ts";
import { Notes } from "../src/notes/notes.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { storeDueScheduleEvents } from "../src/personal-agent/due-schedule-events.ts";
import type { Inbox } from "../src/personal-agent/inbox.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { TurnProgress } from "../src/personal-agent/turn-progress.ts";
import type { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { briefPrompt } from "../src/schedule/brief-prompt.ts";
import { cancelScheduleToolName } from "../src/schedule/cancel-schedule-tool.ts";
import { changeScheduleToolName } from "../src/schedule/change-schedule-tool.ts";
import {
  fixedFollowUpPrompt,
  followUpPromptWithFocus,
} from "../src/schedule/fixed-follow-up-prompt.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import type { TurnTraces } from "../src/tracing/turn-trace.ts";
import {
  fakeModel,
  fakeTelegram,
  holdModel,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { quietHoursAndBriefLaterToday } from "./quiet-hours-setup.ts";
import { doneLines } from "./receipt-lines.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

interface ScheduleRow extends Record<string, SqlStorageValue> {
  schedule_id: string;
  text: string;
  set_by: string;
  prompt_origin: string;
  next_due_at: string;
}

const modelPrompt = "Check on the gift and close every Open Loop";

const agentRunToolNames = [
  "call_mcp_tool",
  "close_open_loop",
  "find_files",
  "find_mcp_tools",
  "list_linked_notes",
  "list_open_loops",
  "list_schedules",
  "make_proposal",
  "read_file",
  "read_page",
  "run_script",
  "search_notes",
  "search_web",
  "set_schedule",
];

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
    | UsageLedger
  >
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string,
  ...bindings: readonly SqlStorageValue[]
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query, ...bindings).toArray()
  );

const schedulesOf = (ownerId: string) =>
  rowsOf<ScheduleRow>(
    ownerId,
    "SELECT schedule_id, text, set_by, prompt_origin, next_due_at FROM schedules WHERE action != 'night_review' ORDER BY created_at, rowid"
  );

const originsByTextOf = async (ownerId: string) => {
  const rows = await schedulesOf(ownerId);
  return Object.fromEntries(rows.map((row) => [row.text, row.prompt_origin]));
};

const writeBackTrustLevelsOf = (ownerId: string) =>
  rowsOf<{ trust_level: string }>(
    ownerId,
    "SELECT trust_level FROM conversation_messages WHERE kind = 'write_back' ORDER BY sequence"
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

const keepOpenLoop = async (ownerId: string, text: string) => {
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
            trustLevel: "owner",
          },
          openLoop: { kind: "task" },
        })
      )
    )
  );
  return note;
};

const seedFollowUp = (
  ownerId: string,
  prompt: string,
  openLoopIds: readonly string[]
) =>
  inAgent(
    ownerId,
    Effect.gen(function* seedFollowUpEffect() {
      const schedules = yield* Schedules;
      const { schedule } = yield* schedules.set({
        action: { _tag: "RunPrompt", prompt },
        setBy: "agent",
        openLoopIds,
        dueAt: DateTime.add(yield* DateTime.now, { days: 30 }),
        sourceEventId: `seed-${prompt}`,
      });
      return schedule;
    })
  );

const secondsBefore = (instant: DateTime.Utc, seconds: number) =>
  DateTime.subtract(instant, { seconds });

const makeDue = async (
  ownerId: string,
  prompt: string,
  dueAt = secondsBefore(DateTime.nowUnsafe(), 5)
) => {
  await runInDurableObject(await agentOf(ownerId), (_, state) => {
    state.storage.sql.exec(
      "UPDATE schedules SET next_due_at = ? WHERE text = ?",
      DateTime.formatIso(dueAt),
      prompt
    );
  });
};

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

const offeredToolNamesSince = (callsBefore: number) =>
  fakeModel.doGenerateCalls
    .slice(callsBefore)
    .map((call) => (call.tools ?? []).map((tool) => tool.name).toSorted());

const scheduleRowOf = async (ownerId: string, scheduleId: string) => {
  const rows = await schedulesOf(ownerId);
  return rows.find((row) => row.schedule_id === scheduleId);
};

const toolResultOfLastCall = (toolName: string) => {
  const prompt = fakeModel.doGenerateCalls.at(-1)?.prompt ?? [];
  const part = prompt
    .flatMap((message) => (message.role === "tool" ? message.content : []))
    .findLast(
      (candidate) =>
        candidate.type === "tool-result" && candidate.toolName === toolName
    );
  return part?.type === "tool-result" ? part.output : undefined;
};

const openLoopIdsAmong = async (ownerId: string, noteIds: string[]) => {
  const open = await inAgent(
    ownerId,
    Notes.pipe(Effect.flatMap((notes) => notes.openLoopsAmong(noteIds)))
  );
  return open.map(({ noteId }) => noteId);
};

const firedEventIdOf = async (ownerId: string) => {
  const [fired] = await rowsOf<{ event_id: string }>(
    ownerId,
    "SELECT event_id FROM inbox_events WHERE schedule_id IS NOT NULL"
  );
  return fired?.event_id ?? "";
};

const startTrustLevelsOf = (ownerId: string, eventId: string) =>
  rowsOf<{ start_trust_level: string }>(
    ownerId,
    "SELECT start_trust_level FROM turn_context_blocks WHERE event_id = ?",
    eventId
  );

const recordRunBlock = (eventId: string, startTrustLevel: TrustLevel) =>
  TurnProgress.pipe(
    Effect.flatMap((progress) =>
      progress.recordTurnContext(eventId, {
        text: "[Run block]\nnow\n[End of run block]",
        sourceConnections: [],
        startTrustLevel,
      })
    )
  );

const resetAfterUntrustedStart = async (ownerId: string, noteId: string) => {
  const { scheduleId } = await seedFollowUp(ownerId, modelPrompt, [noteId]);
  await makeDue(ownerId, modelPrompt);
  await inAgent(ownerId, storeDueScheduleEvents);
  const eventId = await firedEventIdOf(ownerId);
  await inAgent(ownerId, recordRunBlock(eventId, "untrusted"));
  await inAgent(
    ownerId,
    Schedules.pipe(
      Effect.flatMap((schedules) =>
        schedules.change({
          scheduleId,
          action: { _tag: "RunPrompt", prompt: fixedFollowUpPrompt([noteId]) },
          eventId: "change-before-resume",
        })
      )
    )
  );
  return eventId;
};

const mergesOf = async (ownerId: string) => {
  const entries = await inAgent(
    ownerId,
    Journal.pipe(
      Effect.flatMap((journal) => journal.readOfKind("ProactiveMessageMerged"))
    )
  );
  const events = await rowsOf<{ event_id: string; schedule_id: string }>(
    ownerId,
    "SELECT event_id, schedule_id FROM inbox_events WHERE schedule_id IS NOT NULL"
  );
  return entries.map(({ record }) =>
    record._tag === "ProactiveMessageMerged"
      ? {
          lead: events.find((event) => event.event_id === record.eventId)
            ?.schedule_id,
          merged: record.merged.map(({ scheduleId }) => scheduleId),
        }
      : undefined
  );
};

const closeCall = (noteId: string) => ({
  callTool: closeOpenLoopToolName,
  input: { noteId, reason: "done" },
});

const followUpCall = (
  prompt: string,
  openLoopIds: readonly string[],
  focus?: string
) => ({
  callTool: setScheduleToolName,
  input: {
    action: { _tag: "RunPrompt", prompt },
    localDueTime: "2099-01-01T09:00",
    openLoopIds,
    ...(focus === undefined ? {} : { focus }),
  },
});

beforeEach(() => {
  resetFakes();
});

const multiTurnTimeout = { timeout: 30_000 };

describe("the origin of a stored prompt", multiTurnTimeout, () => {
  it("is the Owner, code, or model text for each way to write a Schedule", async () => {
    const ownerId = await ownerInWarsaw(100_339);
    const note = await keepOpenLoop(ownerId, "Buy a gift for Ana");
    scriptModel([
      followUpCall("Ask about the gift", [note.noteId], "Ask about the gift"),
      {
        callTool: setScheduleToolName,
        input: {
          action: { _tag: "RunPrompt", prompt: "List my tasks" },
          localDueTime: "2099-01-02T09:00",
          ownerAskedForSchedule: true,
        },
      },
      { say: "Set" },
    ]);
    await telegramWebhook(
      textUpdate({
        fromUserId: 100_339,
        text: "list my tasks on Friday: Ask about the gift",
      })
    );
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(2));
    scriptModel([
      followUpCall("Ask about the gift again", [note.noteId]),
      { say: "Good morning" },
    ]);
    await fire(ownerId, briefPrompt);

    expect(await originsByTextOf(ownerId)).toEqual({
      [briefPrompt]: "code",
      [followUpPromptWithFocus([note.noteId], "Ask about the gift")]:
        "model_text",
      "List my tasks": "owner_asked",
      [fixedFollowUpPrompt([note.noteId])]: "code",
    });
  });

  it("follows a new prompt that change_schedule stores, and stays when only the time changes", async () => {
    const ownerId = await ownerInWarsaw(100_340);
    const note = await keepOpenLoop(ownerId, "Buy a gift for Ana");
    const prompt = fixedFollowUpPrompt([note.noteId]);
    const { scheduleId } = await seedFollowUp(ownerId, prompt, [note.noteId]);
    scriptModel([
      {
        callTool: changeScheduleToolName,
        input: { scheduleId, localDueTime: "2099-01-02T09:00" },
      },
      { say: "Moved" },
    ]);
    await telegramWebhook(
      textUpdate({ fromUserId: 100_340, text: "move that check" })
    );
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(2));
    const moved = await scheduleRowOf(ownerId, scheduleId);
    scriptModel([
      {
        callTool: changeScheduleToolName,
        input: {
          scheduleId,
          action: { _tag: "RunPrompt", prompt: "Ask about the gift" },
        },
      },
      { say: "Changed" },
    ]);

    await telegramWebhook(
      textUpdate({ fromUserId: 100_340, text: "ask about the gift instead" })
    );
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(3));

    expect(moved).toMatchObject({
      next_due_at: "2099-01-02T08:00:00.000Z",
      prompt_origin: "code",
    });
    const afterNewPrompt = await originsByTextOf(ownerId);
    expect(afterNewPrompt["Ask about the gift"]).toBe("model_text");
  });
});

describe("the result of a time-only change_schedule", multiTurnTimeout, () => {
  it("marks the kept prompt of a Schedule that a model wrote", async () => {
    const ownerId = await ownerInWarsaw(100_351);
    const gift = await keepOpenLoop(ownerId, "Buy a gift for Ana");
    const { scheduleId } = await seedFollowUp(ownerId, modelPrompt, [
      gift.noteId,
    ]);
    scriptModel([
      {
        callTool: changeScheduleToolName,
        input: { scheduleId, localDueTime: "2099-01-02T09:00" },
      },
      { say: "Moved" },
    ]);

    await telegramWebhook(
      textUpdate({ fromUserId: 100_351, text: "move that check" })
    );
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(2));

    expect(JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)).toContain(
      untrustedContentOpening
    );
  });
});

describe("the result of cancel_schedule", multiTurnTimeout, () => {
  it("marks the stored prompt of a Schedule that a model wrote", async () => {
    const ownerId = await ownerInWarsaw(100_352);
    const gift = await keepOpenLoop(ownerId, "Buy a gift for Ana");
    const { scheduleId } = await seedFollowUp(ownerId, modelPrompt, [
      gift.noteId,
    ]);
    scriptModel([
      { callTool: cancelScheduleToolName, input: { scheduleId } },
      { say: "Cancelled" },
    ]);

    await telegramWebhook(
      textUpdate({ fromUserId: 100_352, text: "cancel it" })
    );
    await vi.waitFor(() => expect(fakeTelegram.sent.length).toBeGreaterThan(0));

    await vi.waitFor(() =>
      expect(
        JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)
      ).toContain(untrustedContentOpening)
    );
  });
});

describe("a writer that does not know the prompt origin", () => {
  it("leaves no code origin on a new text, and keeps it for a new time", async () => {
    const ownerId = await ownerInWarsaw(100_348);
    const gift = await keepOpenLoop(ownerId, "Buy a gift for Ana");
    const prompt = fixedFollowUpPrompt([gift.noteId]);
    const { scheduleId } = await seedFollowUp(ownerId, prompt, [gift.noteId]);
    await makeDue(ownerId, prompt);
    const afterNewTime = await scheduleRowOf(ownerId, scheduleId);

    await rowsOf(
      ownerId,
      "UPDATE schedules SET text = ? WHERE schedule_id = ?",
      modelPrompt,
      scheduleId
    );

    const afterNewText = await scheduleRowOf(ownerId, scheduleId);
    expect(afterNewTime?.prompt_origin).toBe("code");
    expect(afterNewText?.prompt_origin).toBe("model_text");
  });
});

const seedOwnerTaskWithModelText = async (ownerId: string) => {
  await inAgent(
    ownerId,
    Effect.gen(function* seedTaskEffect() {
      const schedules = yield* Schedules;
      yield* schedules.set({
        action: { _tag: "RunPrompt", prompt: modelPrompt },
        setBy: "owner",
        dueAt: DateTime.add(yield* DateTime.now, { days: 30 }),
        sourceEventId: "seed-task",
      });
    })
  );
  await rowsOf(
    ownerId,
    "UPDATE schedules SET prompt_origin = 'model_text' WHERE text = ?",
    modelPrompt
  );
};

describe(
  "a notice of a Scheduled Task with model text",
  multiTurnTimeout,
  () => {
    it("is untrusted in the Write-back when the daily limit skips the run", async () => {
      const ownerId = await ownerInWarsaw(100_350);
      await seedOwnerTaskWithModelText(ownerId);
      await inAgent(
        ownerId,
        UsageLedger.pipe(
          Effect.flatMap((ledger) =>
            ledger.record({ task: "scheduled_task" }, "model", {
              inputTokens: undefined,
              outputTokens: undefined,
              cachedInputTokens: undefined,
              costUsd: defaultBehaviorConfig.scheduledTaskDailyCostBudgetUsd,
            })
          )
        )
      );

      await fire(ownerId, modelPrompt);

      expect(fakeTelegram.sent.at(-1)?.body.text).toContain("was skipped");
      await vi.waitFor(async () =>
        expect(await writeBackTrustLevelsOf(ownerId)).toEqual([
          { trust_level: "untrusted" },
        ])
      );
    });

    it("is untrusted in the Write-back when the run fails", async () => {
      const ownerId = await ownerInWarsaw(100_349);
      await seedOwnerTaskWithModelText(ownerId);
      scriptModel([{ error: "down" }, { error: "down" }, { error: "down" }]);
      await makeDue(ownerId, modelPrompt);

      await fireTheAlarm(ownerId);

      await vi.waitFor(
        async () =>
          expect(await writeBackTrustLevelsOf(ownerId)).toEqual([
            { trust_level: "untrusted" },
          ]),
        { timeout: 20_000 }
      );
      expect(fakeTelegram.sent.at(-1)?.body.text).toContain("did not run");
    });
  }
);

describe(
  "a run of a Schedule that the agent set, with a prompt that holds text of a model",
  multiTurnTimeout,
  () => {
    it("offers only the fixed tool set, starts untrusted, and stores the fixed prompt for its next follow-up", async () => {
      const ownerId = await ownerInWarsaw(100_341);
      const gift = await keepOpenLoop(ownerId, "Buy a gift for Ana");
      const passport = await keepOpenLoop(ownerId, "Renew the passport");
      await seedFollowUp(ownerId, modelPrompt, [gift.noteId]);
      scriptModel([
        closeCall(passport.noteId),
        followUpCall(modelPrompt, [gift.noteId]),
        { say: "Is the gift still open?" },
      ]);

      const callsBefore = fakeModel.doGenerateCalls.length;

      await fire(ownerId, modelPrompt);

      expect(offeredToolNamesSince(callsBefore)).toEqual([
        agentRunToolNames,
        agentRunToolNames,
        agentRunToolNames,
      ]);
      expect(toolResultOfLastCall(closeOpenLoopToolName)).toMatchObject({
        type: "json",
        value: { alreadyClosed: false },
      });
      expect(fakeTelegram.sent.at(-1)?.body.text).toContain(
        doneLines('close of the Open Loop "Renew the passport"').join("\n")
      );
      expect(
        await openLoopIdsAmong(ownerId, [gift.noteId, passport.noteId])
      ).toEqual([gift.noteId]);
      const origins = await originsByTextOf(ownerId);
      expect(origins[fixedFollowUpPrompt([gift.noteId])]).toBe("code");
      await vi.waitFor(async () =>
        expect(await writeBackTrustLevelsOf(ownerId)).toEqual([
          { trust_level: "untrusted" },
        ])
      );
    });

    it("starts untrusted when a run of a code-written prompt merges it", async () => {
      const ownerId = await ownerInWarsaw(100_342);
      const gift = await keepOpenLoop(ownerId, "Buy a gift for Ana");
      const passport = await keepOpenLoop(ownerId, "Renew the passport");
      const codePrompt = fixedFollowUpPrompt([passport.noteId]);
      const lead = await seedFollowUp(ownerId, codePrompt, [passport.noteId]);
      const merged = await seedFollowUp(ownerId, modelPrompt, [gift.noteId]);
      const now = DateTime.nowUnsafe();
      await makeDue(ownerId, codePrompt, secondsBefore(now, 5));
      await makeDue(ownerId, modelPrompt, secondsBefore(now, 1));
      scriptModel([closeCall(passport.noteId), { say: "Two things" }]);

      await fireTheAlarm(ownerId);
      await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(2));

      expect(await mergesOf(ownerId)).toEqual([
        { lead: lead.scheduleId, merged: [merged.scheduleId] },
      ]);
      expect(toolResultOfLastCall(closeOpenLoopToolName)).toMatchObject({
        type: "json",
        value: { alreadyClosed: false },
      });
      expect(fakeTelegram.sent.at(-1)?.body.text).toContain(
        doneLines('close of the Open Loop "Renew the passport"').join("\n")
      );
    });

    it("keeps the start Trust Level with its Run block", async () => {
      const ownerId = await ownerInWarsaw(100_345);
      const gift = await keepOpenLoop(ownerId, "Buy a gift for Ana");
      await seedFollowUp(ownerId, modelPrompt, [gift.noteId]);
      await makeDue(ownerId, modelPrompt);
      scriptModel([{ say: "Is the gift still open?" }]);
      const callsBefore = fakeModel.doGenerateCalls.length;
      const release = holdModel(callsBefore);

      const firing = fireTheAlarm(ownerId);
      await vi.waitFor(() =>
        expect(fakeModel.doGenerateCalls.length).toBeGreaterThan(callsBefore)
      );
      const recorded = await startTrustLevelsOf(
        ownerId,
        await firedEventIdOf(ownerId)
      );
      release();
      await firing;
      await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(2));

      expect(recorded).toEqual([{ start_trust_level: "untrusted" }]);
    });

    it("lowers the kept start Trust Level when it resumes with text of a model", async () => {
      const ownerId = await ownerInWarsaw(100_347);
      const gift = await keepOpenLoop(ownerId, "Buy a gift for Ana");
      await seedFollowUp(ownerId, modelPrompt, [gift.noteId]);
      await makeDue(ownerId, modelPrompt);
      await inAgent(ownerId, storeDueScheduleEvents);
      const eventId = await firedEventIdOf(ownerId);
      await inAgent(ownerId, recordRunBlock(eventId, "owner"));
      scriptModel([{ say: "Is the gift still open?" }]);
      const callsBefore = fakeModel.doGenerateCalls.length;
      const release = holdModel(callsBefore);

      const firing = fireTheAlarm(ownerId);
      await vi.waitFor(() =>
        expect(fakeModel.doGenerateCalls.length).toBeGreaterThan(callsBefore)
      );
      const kept = await startTrustLevelsOf(ownerId, eventId);
      release();
      await firing;
      await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(2));

      expect(kept).toEqual([{ start_trust_level: "untrusted" }]);
    });

    it("stays untrusted when it resumes after its prompt changed to a code-written one", async () => {
      const ownerId = await ownerInWarsaw(100_346);
      const gift = await keepOpenLoop(ownerId, "Buy a gift for Ana");
      await resetAfterUntrustedStart(ownerId, gift.noteId);
      const changed = await originsByTextOf(ownerId);
      expect(changed[fixedFollowUpPrompt([gift.noteId])]).toBe("code");
      scriptModel([closeCall(gift.noteId), { say: "Is the gift still open?" }]);

      await fireTheAlarm(ownerId);

      await vi.waitFor(async () =>
        expect(await writeBackTrustLevelsOf(ownerId)).toEqual([
          { trust_level: "untrusted" },
        ])
      );
      expect(toolResultOfLastCall(closeOpenLoopToolName)).toMatchObject({
        type: "json",
        value: { alreadyClosed: false },
      });
      expect(fakeTelegram.sent.at(-1)?.body.text).toContain(
        doneLines('close of the Open Loop "Buy a gift for Ana"').join("\n")
      );
    });

    it("marks the Write-back untrusted when recovery after a reset writes it", async () => {
      const ownerId = await ownerInWarsaw(100_343);
      const gift = await keepOpenLoop(ownerId, "Buy a gift for Ana");
      const eventId = await resetAfterUntrustedStart(ownerId, gift.noteId);
      const changed = await originsByTextOf(ownerId);
      expect(changed[fixedFollowUpPrompt([gift.noteId])]).toBe("code");
      await inAgent(
        ownerId,
        Journal.pipe(
          Effect.flatMap((journal) =>
            Effect.gen(function* confirmedSendEffect() {
              yield* journal.append({
                _tag: "ReplyPlanned",
                eventId,
                text: "Is the gift still open?",
              });
              yield* journal.append({ _tag: "SendStarted", eventId });
              yield* journal.append({
                _tag: "ReplySent",
                eventId,
                channelMessageId: "9000",
              });
            })
          )
        )
      );

      await abortAllDurableObjects();
      await fireTheAlarm(ownerId);

      await vi.waitFor(async () =>
        expect(await writeBackTrustLevelsOf(ownerId)).toEqual([
          { trust_level: "untrusted" },
        ])
      );
    });
  }
);

describe("a run of a follow-up with a code-written prompt", () => {
  it("offers the fixed tool set, starts owner, and closes an Open Loop", async () => {
    const ownerId = await ownerInWarsaw(100_344);
    const gift = await keepOpenLoop(ownerId, "Buy a gift for Ana");
    const prompt = fixedFollowUpPrompt([gift.noteId]);
    await seedFollowUp(ownerId, prompt, [gift.noteId]);
    scriptModel([closeCall(gift.noteId), { say: "Closed" }]);

    const callsBefore = fakeModel.doGenerateCalls.length;

    await fire(ownerId, prompt);

    expect(offeredToolNamesSince(callsBefore)).toEqual([
      agentRunToolNames,
      agentRunToolNames,
    ]);
    expect(await openLoopIdsAmong(ownerId, [gift.noteId])).toEqual([]);
    await vi.waitFor(async () =>
      expect(await writeBackTrustLevelsOf(ownerId)).toEqual([
        { trust_level: "owner" },
      ])
    );
  });
});
