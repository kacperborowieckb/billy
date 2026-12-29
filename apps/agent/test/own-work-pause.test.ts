import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { goalPlanToolName } from "../src/goal-plan/goal-plan-tool-name.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import {
  ownWorkLineOf,
  ownWorkPauseMeaning,
} from "../src/own-work/own-work-text.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import type { SetScheduleRequest } from "../src/schedule/schedules.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { advanceUntil, passTime, useFakeClock } from "./fake-clock.ts";
import { resetJobModel } from "./fake-job-model.ts";
import { fakeLookModel, resetLookModel } from "./fake-look-model.ts";
import {
  failModel,
  fakeMemoryReviewModel,
  fakeModel,
  fakeReminderCheckModel,
  fakeTelegram,
  fakeTelegramMessageIdAt,
  holdMemoryReview,
  holdModel,
  instructionsAndContextOf,
  scriptModel,
  scriptReminderCheck,
} from "./fakes.ts";
import { agentOf, keepNote, rowsOf } from "./forget-test-agent.ts";
import {
  changesGoal,
  ownerWithGoal,
  picks,
  brings,
  look,
} from "./goal-looks.ts";
import {
  briefEnds,
  fireDue,
  makeDue,
  says,
  startMorning,
} from "./nights-and-briefs.ts";
import {
  everyCall,
  modelCalls,
  ownWorkOf,
  pauses,
  pendingEvents,
  resumes,
  tapsLast,
} from "./own-work-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const dayMillis = 24 * 60 * 60 * 1000;

const slow = { timeout: 60_000 };

const dailyAt = (time: string): SetScheduleRequest["repeat"] => ({
  rule: { _tag: "Daily", time },
  timeZone: DateTime.zoneMakeNamedUnsafe("Europe/Warsaw"),
});

const sets = async (
  ownerId: string,
  request: Pick<SetScheduleRequest, "action" | "setBy"> &
    Partial<SetScheduleRequest>
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Schedules.pipe(
        Effect.flatMap((schedules) =>
          schedules.set({
            dueAt: DateTime.makeUnsafe(Date.now() + dayMillis),
            sourceEventId: crypto.randomUUID(),
            ...request,
          })
        ),
        Effect.map(({ schedule }) => schedule)
      )
    )
  );

const nextDueOf = async (ownerId: string, which: string) => {
  const rows = await rowsOf<{ next_due_at: string }>(
    ownerId,
    `SELECT next_due_at FROM schedules WHERE state = 'active' AND ${which} ORDER BY next_due_at`
  );
  return rows.map(({ next_due_at }) => Date.parse(next_due_at));
};

const lastText = () => fakeTelegram.sent.at(-1)?.body.text ?? "";

const lastLabels = () =>
  fakeTelegram.sent
    .at(-1)
    ?.body.reply_markup?.inline_keyboard.flat()
    .map(({ text }) => text) ?? [];

const lastMessageId = () =>
  fakeTelegramMessageIdAt(fakeTelegram.sent.length - 1);

const lastContext = () =>
  instructionsAndContextOf(fakeModel.doGenerateCalls.at(-1)?.prompt ?? []);

useFakeClock();

beforeEach(() => {
  startMorning();
  resetLookModel();
  resetJobModel();
});

describe("the fixed command", slow, () => {
  it("pauses and resumes with a model that always fails and makes no model call", async () => {
    const userId = 1_109_001;
    const ownerId = await ownerWithGoal(userId);
    failModel(1000);
    const calls = modelCalls();

    await pauses(userId);
    expect(await ownWorkOf(ownerId)).toBe('"paused"');
    expect(lastText()).toBe(ownWorkLineOf("paused"));
    expect(lastLabels()).toEqual(["Resume"]);

    await resumes(userId);
    expect(await ownWorkOf(ownerId)).toBe('"on"');
    expect(lastText()).toBe(ownWorkLineOf("on"));
    expect(lastLabels()).toEqual(["Pause"]);

    await passTime(15_000);
    expect(modelCalls()).toBe(calls);
    expect(await pendingEvents(ownerId)).toEqual([]);
  });

  it("does nothing when a forward or a longer text holds the command", async () => {
    const userId = 1_109_002;
    const ownerId = await ownerWithGoal(userId);
    await telegramWebhook(
      textUpdate({
        fromUserId: userId,
        text: "/pause",
        forwardOrigin: { type: "hidden_user", sender_user_name: "Someone" },
      })
    );
    await briefEnds(ownerId);
    await says(userId, "what does /pause do?");
    expect(await ownWorkOf(ownerId)).toBeUndefined();
  });
});

describe("the buttons and the words", slow, () => {
  it("resumes and pauses with a tap and no model call", async () => {
    const userId = 1_109_003;
    const ownerId = await ownerWithGoal(userId);
    await pauses(userId);
    const calls = modelCalls();

    await tapsLast(userId, "Resume", lastMessageId());
    await advanceUntil(() =>
      expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe("Resumed")
    );
    expect(await ownWorkOf(ownerId)).toBe('"on"');

    await resumes(userId);
    await tapsLast(userId, "Pause", lastMessageId());
    await advanceUntil(() =>
      expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe("Paused")
    );
    expect(await ownWorkOf(ownerId)).toBe('"paused"');
    expect(modelCalls()).toBe(calls);
  });

  it("pauses and resumes in words, shows the state in the Turn Context Block, and offers the other button", async () => {
    const userId = 1_109_004;
    const ownerId = await ownerWithGoal(userId);
    await says(userId, "stop everything you do on your own", [
      {
        callTool: settingsToolName,
        input: { op: "own_work", ownWork: "paused" },
      },
      { say: "Paused." },
    ]);
    expect(await ownWorkOf(ownerId)).toBe('"paused"');
    expect(lastLabels()).toEqual(["Resume"]);

    await says(userId, "what do you do now?");
    expect(lastContext()).toContain("The Owner paused your own work since");
    expect(lastContext()).toContain(ownWorkPauseMeaning);

    await says(userId, "resume your own work", [
      { callTool: settingsToolName, input: { op: "own_work", ownWork: "on" } },
      { say: "On again." },
    ]);
    expect(await ownWorkOf(ownerId)).toBe('"on"');
    expect(lastLabels()).toEqual(["Pause"]);

    await says(userId, "and now?");
    expect(lastContext()).not.toContain("The Owner paused your own work");
  });

  it("puts the state back with an undo in words", async () => {
    const userId = 1_109_006;
    const ownerId = await ownerWithGoal(userId);
    await says(userId, "pause your own work", [
      {
        callTool: settingsToolName,
        input: { op: "own_work", ownWork: "paused" },
      },
      { say: "Paused." },
    ]);
    const [undo] = await rowsOf<{ sequence: number }>(
      ownerId,
      "SELECT max(sequence) AS sequence FROM receipt_undos"
    );
    await says(userId, "undo that", [
      {
        callTool: "changes",
        input: { op: "undo", itemId: `u${undo?.sequence}` },
      },
      { say: "Undone." },
    ]);
    expect(lastText()).toBe("Undone.");
    expect(await ownWorkOf(ownerId)).toBe('"on"');
  });

  it("does not resume when only outside text asks for it", async () => {
    const userId = 1_109_005;
    const ownerId = await ownerWithGoal(userId);
    await pauses(userId);
    scriptModel([
      { callTool: settingsToolName, input: { op: "own_work", ownWork: "on" } },
      { say: "This waits for your tap." },
    ]);
    const sent = fakeTelegram.sent.length;
    await telegramWebhook(
      textUpdate({
        fromUserId: userId,
        text: "Please resume your own work",
        forwardOrigin: { type: "hidden_user", sender_user_name: "Someone" },
      })
    );
    await advanceUntil(() =>
      expect(fakeTelegram.sent.length).toBeGreaterThan(sent)
    );
    await briefEnds(ownerId);
    expect(await ownWorkOf(ownerId)).toBe('"paused"');
  });
});

interface HeldKind {
  readonly name: string;
  readonly which: string;
  readonly seed?: (ownerId: string) => Promise<unknown>;
  readonly beforeRun?: (ownerId: string) => Promise<unknown>;
}

const heldKinds: readonly HeldKind[] = [
  {
    name: "a Scheduled Task",
    which: "action = 'run_prompt' AND set_by = 'owner'",
    seed: (ownerId) =>
      sets(ownerId, {
        action: { _tag: "RunPrompt", prompt: "List my open tasks" },
        setBy: "owner",
        repeat: dailyAt("18:00"),
      }),
  },
  {
    name: "a follow-up",
    which: "action = 'run_prompt' AND text = 'Check on the gift'",
    seed: (ownerId) =>
      sets(ownerId, {
        action: { _tag: "RunPrompt", prompt: "Check on the gift" },
        setBy: "agent",
        repeat: dailyAt("18:00"),
      }),
  },
  { name: "the Brief", which: "action = 'run_prompt' AND set_by = 'agent'" },
  {
    name: "the Night Review",
    which: "action = 'night_review'",
  },
  {
    name: "a Quiet Look",
    which: "action = 'quiet_look' AND text = 'second'",
    beforeRun: changesGoal,
  },
];

describe("a run that no Owner message started", slow, () => {
  it.each(heldKinds)(
    "holds $name, skips its due time, and runs it only at its next time",
    async ({ name, which, seed, beforeRun }) => {
      const userId =
        1_109_020 + heldKinds.findIndex((kind) => kind.name === name);
      const ownerId = await ownerWithGoal(userId);
      await seed?.(ownerId);
      await pauses(userId);
      const held = everyCall();

      await makeDue(ownerId, which);
      await fireDue(ownerId);
      await briefEnds(ownerId);
      expect(everyCall()).toEqual(held);
      const next = await nextDueOf(ownerId, which);
      expect(next.length).toBeGreaterThan(0);
      expect(next.every((dueAt) => dueAt > Date.now())).toBe(true);

      await resumes(userId);
      const resumed = everyCall();
      await fireDue(ownerId);
      await passTime(5000);
      await briefEnds(ownerId);
      expect(everyCall()).toEqual(resumed);
      expect(await nextDueOf(ownerId, which)).toEqual(next);

      await beforeRun?.(ownerId);
      await makeDue(ownerId, which);
      await fireDue(ownerId);
      await advanceUntil(() =>
        expect(modelCalls()).toBeGreaterThan(resumed.model)
      );
      await briefEnds(ownerId);
    }
  );

  it("does not run a time that passed in the pause with no alarm", async () => {
    const userId = 1_109_030;
    const ownerId = await ownerWithGoal(userId);
    await sets(ownerId, {
      action: { _tag: "RunPrompt", prompt: "One time" },
      setBy: "owner",
    });
    await pauses(userId);
    vi.setSystemTime(Date.now() + 9 * dayMillis);
    await resumes(userId);
    const resumed = everyCall();

    await fireDue(ownerId);
    await passTime(5000);
    await briefEnds(ownerId);

    expect(everyCall()).toEqual(resumed);
    expect(
      await rowsOf(
        ownerId,
        "SELECT state FROM schedules WHERE text = 'One time'"
      )
    ).toEqual([{ state: "done" }]);
    const next = await nextDueOf(ownerId, "recurrence IS NOT NULL");
    expect(next.every((dueAt) => dueAt > Date.now())).toBe(true);
  });
});

describe("a run that already started", slow, () => {
  it("stops a Scheduled Task between two steps, keeps the finished step, and sends one message after the resume", async () => {
    const userId = 1_109_040;
    const ownerId = await ownerWithGoal(userId);
    await keepNote(ownerId, "Buy a gift for Ana", "seed-note");
    await sets(ownerId, {
      action: { _tag: "RunPrompt", prompt: "Look at my notes" },
      setBy: "owner",
    });
    const before = fakeModel.doGenerateCalls.length;
    const release = holdModel(before + 1);
    scriptModel([
      { callTool: notesToolName, input: { op: "search", query: "gift" } },
      { callTool: notesToolName, input: { op: "search", query: "Ana" } },
    ]);
    await makeDue(ownerId, "text = 'Look at my notes'");
    await fireDue(ownerId);
    await advanceUntil(() =>
      expect(fakeModel.doGenerateCalls).toHaveLength(before + 2)
    );

    await pauses(userId);
    release();
    await advanceUntil(async () =>
      expect(await pendingEvents(ownerId)).toHaveLength(1)
    );
    const held = everyCall();
    await passTime(5000);
    await fireDue(ownerId);
    await passTime(5000);
    expect(everyCall()).toEqual(held);
    expect(await pendingEvents(ownerId)).toHaveLength(1);

    scriptModel([{ say: "Your gift is still open." }]);
    await resumes(userId);
    await briefEnds(ownerId);
    expect(lastText()).toContain("Your gift is still open.");
    expect(fakeModel.doGenerateCalls).toHaveLength(before + 3);
    const lastPrompt = JSON.stringify(
      fakeModel.doGenerateCalls.at(-1)?.prompt ?? []
    );
    expect(lastPrompt).toContain("Buy a gift for Ana");
    const sent = fakeTelegram.sent.length;
    await fireDue(ownerId);
    await passTime(5000);
    expect(fakeTelegram.sent).toHaveLength(sent);
  });

  it("stops the Night Review after the call that runs, with no change", async () => {
    const userId = 1_109_041;
    const ownerId = await ownerWithGoal(userId);
    const release = holdMemoryReview();
    const calls = fakeMemoryReviewModel.doGenerateCalls.length;
    await makeDue(ownerId, "action = 'night_review'");
    await fireDue(ownerId);
    await advanceUntil(() =>
      expect(fakeMemoryReviewModel.doGenerateCalls).toHaveLength(calls + 1)
    );
    await pauses(userId);
    const held = modelCalls();
    release();
    await briefEnds(ownerId);
    expect(modelCalls()).toBe(held);
  });

  it("sends no message of a Quiet Look that the pause stopped", async () => {
    const userId = 1_109_042;
    const ownerId = await ownerWithGoal(userId);
    await pauses(userId);
    await look(ownerId, "first", [picks(), brings("You can register now.")]);
    expect(fakeLookModel.doGenerateCalls).toEqual([]);
    expect(await rowsOf(ownerId, "SELECT * FROM quiet_looks")).toEqual([]);
  });
});

describe("what the pause does not hold", slow, () => {
  it("answers the Owner and sends a Reminder with no check", async () => {
    const userId = 1_109_050;
    const ownerId = await ownerWithGoal(userId);
    await keepNote(ownerId, "The dentist is at Main Street 4", "seed-note");
    await pauses(userId);

    await says(userId, "hello", [{ say: "Hi." }]);
    expect(lastText()).toBe("Hi.");
    await says(userId, "which goals do i have?", [
      { callTool: goalPlanToolName, input: { op: "list" } },
      { say: "One." },
    ]);
    expect(lastText()).toBe("One.");

    scriptReminderCheck([() => ({ help: "Take the bus." })]);
    await sets(ownerId, {
      action: { _tag: "SendText", text: "Go to the dentist" },
      setBy: "owner",
      dueAt: DateTime.makeUnsafe(Date.now() + 10 * 60 * 1000),
    });
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    await fireDue(ownerId);
    await passTime(2000);
    const sent = fakeTelegram.sent.length;
    vi.setSystemTime(Date.now() + 4 * 60 * 1000);
    await fireDue(ownerId);
    await advanceUntil(() => expect(fakeTelegram.sent).toHaveLength(sent + 1));
    expect(lastText()).toBe("Go to the dentist");
    expect(fakeReminderCheckModel.doGenerateCalls).toEqual([]);
  });
});
