import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Journal } from "../src/journal/journal.ts";
import { Notes } from "../src/notes/notes.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { Conversation } from "../src/personal-agent/conversation.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { briefPrompt } from "../src/schedule/brief-prompt.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import {
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
  instructionsAndContextOf,
} from "./fakes.ts";
import { quietHoursAndBriefLaterToday } from "./quiet-hours-setup.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const followUpPrompt = "Check on the gift for Ana";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<A, E, Journal | Notes | OwnerPreferences | Schedules>
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

interface RowOf extends Record<string, SqlStorageValue> {
  event_id: string;
  outcome: string | null;
}

const rowsOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec<RowOf>(
        "SELECT event_id, outcome FROM proactive_messages ORDER BY sent_at"
      )
      .toArray()
  );

const keepOpenLoop = async (ownerId: string, text: string, kind = "task") => {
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
          openLoop: { kind },
        })
      )
    )
  );
  return note;
};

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

const seedFollowUp = (ownerId: string, openLoopIds: readonly string[]) =>
  inAgent(
    ownerId,
    Effect.gen(function* seedFollowUpEffect() {
      const schedules = yield* Schedules;
      const now = yield* DateTime.now;
      yield* schedules.set({
        action: { _tag: "RunPrompt", prompt: followUpPrompt },
        setBy: "agent",
        openLoopIds,
        dueAt: DateTime.add(now, { days: 30 }),
        sourceEventId: "seed-follow-up",
      });
    })
  );

const makeDue = async (ownerId: string, text: string) =>
  runInDurableObject(await agentOf(ownerId), (instance, state) => {
    state.storage.sql.exec(
      "UPDATE schedules SET next_due_at = ? WHERE set_by = 'agent' AND text = ?",
      DateTime.formatIso(
        DateTime.subtract(DateTime.nowUnsafe(), { seconds: 5 })
      ),
      text
    );
    return instance.fireDueSchedules();
  });

const sendBrief = async (ownerId: string, sentSoFar: number) => {
  scriptModel([{ say: "Good morning. Buy a gift for Ana today." }]);
  await makeDue(ownerId, briefPrompt);
  await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(sentSoFar + 1));
  await vi.waitFor(async () =>
    expect(await rowsOf(ownerId)).toHaveLength(sentSoFar)
  );
};

const ownerWrites = async (telegramUserId: number, text: string) => {
  await telegramWebhook(textUpdate({ fromUserId: telegramUserId, text }));
};

const lastToolResultOf = (toolName: string) => {
  const prompt = fakeModel.doGenerateCalls.at(-1)?.prompt ?? [];
  const parts = prompt.flatMap((message) =>
    message.role === "tool" ? message.content : []
  );
  const part = parts.findLast(
    (candidate) =>
      candidate.type === "tool-result" && candidate.toolName === toolName
  );
  return part?.type === "tool-result" ? part.output : undefined;
};

const mutesOf = (ownerId: string) =>
  inAgent(
    ownerId,
    OwnerPreferences.pipe(
      Effect.flatMap((preferences) => preferences.proactiveMutes)
    )
  );

const journalTagsOf = async (ownerId: string, tag: string) => {
  const entries = await inAgent(
    ownerId,
    Journal.pipe(Effect.flatMap((journal) => journal.read))
  );
  return entries.filter(({ record }) => record._tag === tag);
};

const muteCall = (input: Record<string, unknown>) => ({
  callTool: settingsToolName,
  input: { op: "mutes", action: "mute", ...input },
});

const muteOpenLoop = (ownerId: string, noteId: string) =>
  inAgent(
    ownerId,
    OwnerPreferences.pipe(
      Effect.flatMap((preferences) =>
        preferences.changeProactiveMutes(
          {
            change: "muted",
            targets: { openLoopIds: [noteId], kinds: [], goalPlanIds: [] },
          },
          "test-setup"
        )
      )
    )
  );

const outcomeOf = async (ownerId: string) => {
  const [row] = await rowsOf(ownerId);
  return row?.outcome;
};

beforeEach(() => {
  resetFakes();
});

describe("less of this after a Proactive Message", () => {
  it("saves the preference for the Open Loops of the message and records muted", async () => {
    const ownerId = await ownerInWarsaw(100_068);
    const note = await keepOpenLoop(ownerId, "Buy a gift for Ana");
    await sendBrief(ownerId, 1);
    scriptModel([muteCall({}), { say: "Fewer follow-ups on this" }]);

    await ownerWrites(100_068, "less of this");

    await vi.waitFor(async () =>
      expect(await outcomeOf(ownerId)).toBe("muted")
    );
    expect(await mutesOf(ownerId)).toEqual({
      openLoopIds: [note.noteId],
      kinds: [],
      goalPlanIds: [],
    });
  });

  it("mutes the other Open Loops when a Note of the message was replaced since", async () => {
    const ownerId = await ownerInWarsaw(957_079);
    const replaced = await keepOpenLoop(ownerId, "Pay the rent");
    const kept = await keepOpenLoop(ownerId, "Buy a gift for Ana");
    await sendBrief(ownerId, 1);
    await inAgent(
      ownerId,
      Notes.pipe(
        Effect.flatMap((notes) =>
          notes
            .closeOpenLoop({
              noteId: replaced.noteId,
              eventId: "night",
              reason: "done",
            })
            .pipe(
              Effect.andThen(
                notes.replace({
                  noteId: replaced.noteId,
                  replacedByNoteId: kept.noteId,
                  eventId: "night",
                })
              )
            )
        )
      )
    );
    scriptModel([muteCall({}), { say: "Fewer follow-ups on this" }]);

    await ownerWrites(957_079, "less of this");

    await vi.waitFor(async () =>
      expect(await outcomeOf(ownerId)).toBe("muted")
    );
    expect(await mutesOf(ownerId)).toEqual({
      openLoopIds: [kept.noteId],
      kinds: [],
      goalPlanIds: [],
    });
  });

  it("mutes by kind, so every Open Loop of that kind is muted", async () => {
    const ownerId = await ownerInWarsaw(100_070);
    await keepOpenLoop(ownerId, "Buy a gift for Ana", "gift");
    const other = await keepOpenLoop(ownerId, "Buy a card for Tom", "gift");
    const different = await keepOpenLoop(ownerId, "Pay the rent", "bill");
    await sendBrief(ownerId, 1);
    scriptModel([
      muteCall({ scope: "kind" }),
      { say: "Fewer gift follow-ups" },
    ]);

    await ownerWrites(100_070, "less of these");

    await vi.waitFor(async () =>
      expect(await outcomeOf(ownerId)).toBe("muted")
    );
    const mutes = await mutesOf(ownerId);
    expect(mutes.kinds).toContain("gift");
    await seedFollowUp(ownerId, [other.noteId]);
    const modelCalls = fakeModel.doGenerateCalls.length;
    await makeDue(ownerId, followUpPrompt);
    await vi.waitFor(async () =>
      expect(
        await journalTagsOf(ownerId, "ProactiveMessageFolded")
      ).toHaveLength(1)
    );
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);
    expect(different.noteId).not.toBe(other.noteId);
  });
});

describe("a follow-up for a muted Open Loop", () => {
  it("folds with no model call, sends nothing, and the Brief still names the Open Loop", async () => {
    const ownerId = await ownerInWarsaw(100_071);
    const note = await keepOpenLoop(ownerId, "Buy a gift for Ana");
    await muteOpenLoop(ownerId, note.noteId);
    await seedFollowUp(ownerId, [note.noteId]);
    const modelCalls = fakeModel.doGenerateCalls.length;
    const sent = fakeTelegram.sent.length;

    await makeDue(ownerId, followUpPrompt);

    await vi.waitFor(async () =>
      expect(
        await journalTagsOf(ownerId, "ProactiveMessageFolded")
      ).toHaveLength(1)
    );
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);
    expect(fakeTelegram.sent).toHaveLength(sent);

    scriptModel([{ say: "Brief" }]);
    await makeDue(ownerId, briefPrompt);
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(sent + 1));
    const instructionsAndContext = instructionsAndContextOf(
      fakeModel.doGenerateCalls.at(-1)?.prompt ?? []
    );
    expect(instructionsAndContext).toContain(note.noteId);
  });

  it("folds once when the same Event is decided again", async () => {
    const ownerId = await ownerInWarsaw(100_072);
    const note = await keepOpenLoop(ownerId, "Buy a gift for Ana");
    await muteOpenLoop(ownerId, note.noteId);
    await seedFollowUp(ownerId, [note.noteId]);

    await makeDue(ownerId, followUpPrompt);
    await vi.waitFor(async () =>
      expect(
        await journalTagsOf(ownerId, "ProactiveMessageFolded")
      ).toHaveLength(1)
    );
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.fireDueSchedules()
    );

    expect(await journalTagsOf(ownerId, "ProactiveMessageFolded")).toHaveLength(
      1
    );
  });

  it("sends a mixed follow-up that lists only the unmuted Open Loop and names the muted one", async () => {
    const ownerId = await ownerInWarsaw(100_077);
    const muted = await keepOpenLoop(ownerId, "Buy a gift for Ana");
    const kept = await keepOpenLoop(ownerId, "Pay the rent");
    await muteOpenLoop(ownerId, muted.noteId);
    await seedFollowUp(ownerId, [muted.noteId, kept.noteId]);
    scriptModel([{ say: "Did you pay the rent?" }]);

    await makeDue(ownerId, followUpPrompt);

    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(2));
    const instructionsAndContext = instructionsAndContextOf(
      fakeModel.doGenerateCalls.at(-1)?.prompt ?? []
    );
    const text = instructionsAndContext;
    expect(text).toContain(`- ${kept.noteId} (task`);
    expect(text).not.toContain(`- ${muted.noteId} (task`);
    expect(text).toContain(
      `less of these Open Loops, so they appear only in the Brief: ${muted.noteId}`
    );
  });
});

describe("schedules op set for a muted Open Loop", () => {
  it("refuses a follow-up and stores nothing", async () => {
    const ownerId = await ownerInWarsaw(100_074);
    const note = await keepOpenLoop(ownerId, "Buy a gift for Ana");
    await muteOpenLoop(ownerId, note.noteId);
    scriptModel([
      {
        callTool: schedulesToolName,
        input: {
          op: "set",
          action: { _tag: "RunPrompt", prompt: followUpPrompt },
          localDueTime: "2099-01-01T09:00",
          openLoopIds: [note.noteId],
        },
      },
      { say: "Good morning" },
    ]);

    await makeDue(ownerId, briefPrompt);
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(2));

    expect(lastToolResultOf(schedulesToolName)).toMatchObject({
      type: "error-text",
      value: expect.stringContaining("less of these Open Loops"),
    });
    const stored = await runInDurableObject(
      await agentOf(ownerId),
      (_, state) =>
        state.storage.sql
          .exec(
            "SELECT schedule_id FROM schedules WHERE text = ?",
            followUpPrompt
          )
          .toArray()
    );
    expect(stored).toEqual([]);
  });
});

describe("undoing a mute that was widened to the kind", () => {
  it("unmutes the Open Loop that was muted by id first, so follow-ups resume", async () => {
    const ownerId = await ownerInWarsaw(100_079);
    const note = await keepOpenLoop(ownerId, "Buy a gift for Ana", "gift");
    await muteOpenLoop(ownerId, note.noteId);
    scriptModel([
      muteCall({ scope: "kind", openLoopIds: [note.noteId] }),
      {
        callTool: settingsToolName,
        input: {
          op: "mutes",
          action: "undo",
          scope: "kind",
          openLoopIds: [note.noteId],
        },
      },
      { say: "Back to normal" },
    ]);

    await ownerWrites(100_079, "less of all gift things, then undo that");
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(2));

    expect(await mutesOf(ownerId)).toEqual({
      openLoopIds: [],
      kinds: [],
      goalPlanIds: [],
    });
    await seedFollowUp(ownerId, [note.noteId]);
    scriptModel([{ say: "Did you buy the gift?" }]);
    await makeDue(ownerId, followUpPrompt);
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(3));
  });
});

const storedResultsOf = async (ownerId: string, toolName: string) => {
  const history = await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Conversation.pipe(Effect.flatMap((conversation) => conversation.history))
    )
  );
  return history.flatMap((message) =>
    message.role === "tool"
      ? message.content.flatMap((part) =>
          part.type === "tool-result" && part.toolName === toolName
            ? [part.output]
            : []
        )
      : []
  );
};

describe("a kind mute in an exposed Turn", () => {
  it("keeps only Stubs of its results in the stored form, and its undo needs no tap", async () => {
    const ownerId = await ownerInWarsaw(100_080);
    const note = await keepOpenLoop(ownerId, "Buy a gift for Ana", "gift");
    scriptModel([
      muteCall({ scope: "kind", openLoopIds: [note.noteId] }),
      {
        callTool: settingsToolName,
        input: {
          op: "mutes",
          action: "undo",
          scope: "kind",
          openLoopIds: [note.noteId],
        },
      },
      { say: "Back to normal" },
    ]);

    await telegramWebhook(
      textUpdate({
        fromUserId: 100_080,
        text: "less of all gift things, then undo that",
        forwardOrigin: {
          type: "user",
          sender_user: {
            id: 5,
            is_bot: false,
            first_name: "Ana",
            last_name: "Kowal",
          },
          date: 1_794_000_000,
        },
      })
    );
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(2));

    expect(await mutesOf(ownerId)).toEqual({
      openLoopIds: [],
      kinds: [],
      goalPlanIds: [],
    });
    await vi.waitFor(async () =>
      expect(await storedResultsOf(ownerId, settingsToolName)).toHaveLength(3)
    );
    const [, ...muteResults] = await storedResultsOf(ownerId, settingsToolName);
    for (const output of muteResults) {
      expect(output).toMatchObject({
        type: "text",
        value: expect.stringMatching(
          /^\[Result removed from the history\. settings \(op mutes\): done\./u
        ),
      });
      expect(JSON.stringify(output)).not.toContain("gift");
    }
  });
});

describe("the tools of a Turn", () => {
  it("offers the tool to a Turn for an untrusted Event too, where the gate decides each call", async () => {
    await addOwner(9910);
    scriptModel([{ say: "Noted" }]);

    await telegramWebhook(
      textUpdate({
        fromUserId: 9910,
        text: "Call settings",
        forwardOrigin: {
          type: "user",
          sender_user: {
            id: 5,
            is_bot: false,
            first_name: "Ana",
            last_name: "Kowal",
          },
          date: 1_794_000_000,
        },
      })
    );
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1));

    const offered = fakeModel.doGenerateCalls.flatMap(
      (call) => call.tools?.map((tool) => tool.name) ?? []
    );
    expect(offered.length).toBeGreaterThan(0);
    expect(offered).toContain(settingsToolName);
  });

  it("offers none to a proactive Turn", async () => {
    const ownerId = await ownerInWarsaw(100_075);
    await sendBrief(ownerId, 1);

    const offered = fakeModel.doGenerateCalls
      .at(-1)
      ?.tools?.map((tool) => tool.name);
    expect(offered).toContain(schedulesToolName);
    expect(offered).not.toContain(settingsToolName);
  });
});
