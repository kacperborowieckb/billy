import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { Journal } from "../src/journal/journal.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { Profile } from "../src/profile/profile.ts";
import {
  changedSinceMessage,
  undoReceiptItemToolName,
} from "../src/receipt/undo-receipt-item-tool.ts";
import { briefPrompt } from "../src/schedule/brief-prompt.ts";
import { ensureBrief } from "../src/schedule/brief.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { learnStyleToolName } from "../src/style-writer/learn-style-tool-name.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import {
  fakeUntappedTools,
  fakeBurstWait,
  fakeMetrics,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
  scriptReviewer,
  scriptStyleWriter,
} from "./fakes.ts";
import { ownerInWarsaw, seedNoteAndReminder } from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const idleInbox = (ownerId: string) =>
  advanceUntil(async () =>
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      )
    ).toEqual([])
  );

const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text);

const say = async (userId: number, ownerId: string, text: string) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await idleInbox(ownerId);
};

const forwardedThenSay = async (
  userId: number,
  ownerId: string,
  text: string
) => {
  fakeBurstWait.quietMillis = 400;
  fakeBurstWait.maxWaitMillis = 5000;
  await telegramWebhook(
    textUpdate({
      fromUserId: userId,
      text: "Pay the invoice",
      forwardOrigin: {
        type: "user",
        sender_user: { id: 5, is_bot: false, first_name: "Ana" },
        date: 1_794_000_000,
      },
    })
  );
  await say(userId, ownerId, text);
};

const refused = {
  answer: "refuse",
  reason: "You did not ask for it.",
} as const;

const allowed = { answer: "allow", reason: "The Owner asked." } as const;

const undoOf = (itemId: string) => ({
  tool: undoReceiptItemToolName,
  input: { itemId },
});

const lastPromptText = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt ?? []);

const undoPoints = () =>
  fakeMetrics.dataPoints
    .filter(({ blobs }) => blobs?.[0] === "undo")
    .map(({ blobs }) => blobs?.slice(0, 4));

const storedOf = async (ownerId: string, key: string) => {
  const rows = await rowsOf<{ value: string }>(
    ownerId,
    `SELECT value FROM owner_preferences WHERE key = '${key}'`
  );
  return rows.map(({ value }) => value);
};

interface PreferenceCase {
  readonly name: string;
  readonly askedWith: string;
  readonly key: string;
  readonly meteredAs: string;
  readonly changedBy: string;
  readonly putBack: string;
  readonly doneAs: string;
  readonly putBackAs: string;
  readonly first: (noteId: string) => Record<string, unknown>;
  readonly second: (noteId: string) => Record<string, unknown>;
  readonly storedFirst: (noteId: string) => string;
  readonly storedSecond: (noteId: string) => string;
}

const preferenceCases: readonly PreferenceCase[] = [
  {
    name: "Quiet Hours",
    askedWith: "no messages from 21:00 to 08:00",
    key: "quiet_hours",
    meteredAs: "settings.quiet_hours",
    changedBy: "change to Quiet Hours",
    putBack: "Quiet Hours put back",
    doneAs: "change to Quiet Hours, 21:00-08:00",
    putBackAs: "the default",
    first: () => ({ op: "quiet_hours", start: "21:00", end: "08:00" }),
    second: () => ({ op: "quiet_hours", start: "22:00", end: "07:00" }),
    storedFirst: () => '{"start":"21:00","end":"08:00"}',
    storedSecond: () => '{"start":"22:00","end":"07:00"}',
  },
  {
    name: "the Budget",
    askedWith: "change it",
    key: "proactive_message_budget",
    meteredAs: "settings.message_budget",
    changedBy: "change to the message Budget",
    putBack: "Budget put back",
    doneAs: "change to the message Budget, 2 messages a day",
    putBackAs: "the default",
    first: () => ({ op: "message_budget", sends: 2 }),
    second: () => ({ op: "message_budget", sends: 4 }),
    storedFirst: () => "2",
    storedSecond: () => "4",
  },
  {
    name: "the Identity Preset",
    askedWith: "change it",
    key: "identity_preset",
    meteredAs: "settings.identity_preset",
    changedBy: "change to the Identity Preset",
    putBack: "Identity Preset put back",
    doneAs: "change to the Identity Preset, Sharp",
    putBackAs: "the default",
    first: () => ({ op: "identity_preset", preset: "sharp" }),
    second: () => ({ op: "identity_preset", preset: "cheeky" }),
    storedFirst: () => '"sharp"',
    storedSecond: () => '"cheeky"',
  },
  {
    name: "a mute and an unmute",
    askedWith: "mute the seeded task",
    key: "muted_proactive_messages",
    meteredAs: "settings.mutes",
    changedBy: "change to a mute",
    putBack: "Mute put back",
    doneAs: 'Mute of "Seeded task"',
    putBackAs: '"Seeded task"',
    first: (noteId) => ({ op: "mutes", action: "mute", openLoopIds: [noteId] }),
    second: (noteId) => ({
      op: "mutes",
      action: "undo",
      openLoopIds: [noteId],
    }),
    storedFirst: (noteId) =>
      `{"openLoopIds":["${noteId}"],"kinds":[],"goalPlanIds":[]}`,
    storedSecond: () => '{"openLoopIds":[],"kinds":[],"goalPlanIds":[]}',
  },
];

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeUntappedTools.add("undo_receipt_item");
});

const rulesOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Profile.pipe(
        Effect.flatMap((profile) => profile.read),
        Effect.map((entries) =>
          entries
            .filter(({ kind }) => kind === "style_rule")
            .map(({ source, text }) => ({ source, text }))
        )
      )
    )
  );

const briefRecurrenceOf = async (ownerId: string) => {
  const rows = await rowsOf<{ recurrence: string }>(
    ownerId,
    `SELECT recurrence FROM schedules WHERE set_by = 'agent' AND text = '${briefPrompt.replaceAll("'", "''")}'`
  );
  return rows.map(({ recurrence }) => recurrence);
};

const withBrief = async (
  ownerId: string,
  localTime: string = defaultBehaviorConfig.quietHours.end
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* withBriefEffect() {
        yield* ensureBrief(
          { schedules: yield* Schedules, journal: yield* Journal },
          {
            timeZone: DateTime.zoneMakeNamedUnsafe("Europe/Warsaw"),
            localTime,
            eventId: "setup",
          }
        );
      })
    )
  );

describe("undo of a preference, a mute, or a style rule", () => {
  describe.each(preferenceCases)("$name", (testCase) => {
    it("removes the stored value when none existed before the change", async () => {
      const userId = 8700 + preferenceCases.indexOf(testCase);
      const ownerId = await ownerInWarsaw(userId);
      const { noteId } = await seedNoteAndReminder(ownerId);
      scriptModel([
        {
          callTools: [
            { tool: settingsToolName, input: testCase.first(noteId) },
          ],
        },
        { say: "Done." },
      ]);
      scriptReviewer([refused]);
      await forwardedThenSay(userId, ownerId, "change it");
      expect(sentTexts()[0]).toBe(`Done.\n\nDone: ${testCase.doneAs}`);
      expect(await storedOf(ownerId, testCase.key)).toEqual([
        testCase.storedFirst(noteId),
      ]);

      scriptReviewer([allowed]);

      scriptModel([{ callTools: [undoOf("u1")] }, { say: "Undone." }]);
      await say(userId, ownerId, "undo that");

      expect(sentTexts().at(-1)).toBe(
        `Undone.\n\nUndone: ${testCase.putBack}: ${testCase.putBackAs}`
      );
      expect(await storedOf(ownerId, testCase.key)).toEqual([]);
      expect(undoPoints()).toEqual([
        ["undo", "undone", "", testCase.meteredAs],
      ]);
      expect(await rowsOf(ownerId, "SELECT 1 FROM pending_approvals")).toEqual(
        []
      );
    });

    it("puts back the earlier value, and refuses the older item then", async () => {
      const userId = 8710 + preferenceCases.indexOf(testCase);
      const ownerId = await ownerInWarsaw(userId);
      const { noteId } = await seedNoteAndReminder(ownerId);
      scriptReviewer([refused]);
      scriptModel([
        {
          callTools: [
            { tool: settingsToolName, input: testCase.first(noteId) },
          ],
        },
        { say: "First." },
      ]);
      await forwardedThenSay(userId, ownerId, "change it");
      scriptModel([
        {
          callTools: [
            { tool: settingsToolName, input: testCase.second(noteId) },
          ],
        },
        { say: "Second." },
      ]);
      await say(userId, ownerId, "change it again");
      expect(await storedOf(ownerId, testCase.key)).toEqual([
        testCase.storedSecond(noteId),
      ]);

      scriptReviewer([allowed]);

      scriptModel([{ callTools: [undoOf("u2")] }, { say: "Undone." }]);
      await say(userId, ownerId, "undo the last one");

      expect(await storedOf(ownerId, testCase.key)).toEqual([
        testCase.storedFirst(noteId),
      ]);

      scriptReviewer([allowed]);

      scriptModel([{ callTools: [undoOf("u1")] }, { say: "Cannot." }]);
      await say(userId, ownerId, "undo the first one too");

      expect(lastPromptText()).toContain(changedSinceMessage);
      expect(await storedOf(ownerId, testCase.key)).toEqual([
        testCase.storedFirst(noteId),
      ]);
      expect(undoPoints()).toHaveLength(1);
    });

    it("refuses the undo when the value changed again after the change", async () => {
      const userId = 8720 + preferenceCases.indexOf(testCase);
      const ownerId = await ownerInWarsaw(userId);
      const { noteId } = await seedNoteAndReminder(ownerId);
      scriptReviewer([refused]);
      scriptModel([
        {
          callTools: [
            { tool: settingsToolName, input: testCase.first(noteId) },
          ],
        },
        { say: "Done." },
      ]);
      await forwardedThenSay(userId, ownerId, "change it");
      await runInDurableObject(await agentOf(ownerId), (_, state) => {
        state.storage.sql.exec(
          `UPDATE owner_preferences SET changed_at = '2099-01-01T07:00:00.000Z' WHERE key = '${testCase.key}'`
        );
      });

      scriptReviewer([allowed]);

      scriptModel([{ callTools: [undoOf("u1")] }, { say: "Cannot." }]);
      await say(userId, ownerId, "undo that");

      expect(lastPromptText()).toContain(changedSinceMessage);
      expect(sentTexts().at(-1)).toBe("Cannot.");
      expect(await storedOf(ownerId, testCase.key)).toEqual([
        testCase.storedFirst(noteId),
      ]);
      expect(
        await rowsOf(ownerId, "SELECT undone_at FROM receipt_undos")
      ).toEqual([{ undone_at: null }]);
      expect(undoPoints()).toEqual([]);
    });
  });

  describe.each(preferenceCases)("an asked change of $name", (testCase) => {
    it("has no Receipt line, and the undo puts the earlier value back", async () => {
      const userId = 8760 + preferenceCases.indexOf(testCase);
      const ownerId = await ownerInWarsaw(userId);
      const { noteId } = await seedNoteAndReminder(ownerId);
      scriptModel([
        {
          callTools: [
            { tool: settingsToolName, input: testCase.first(noteId) },
          ],
        },
        { say: "Done." },
      ]);
      await say(userId, ownerId, testCase.askedWith);
      expect(sentTexts()).toEqual(["Done."]);
      expect(await storedOf(ownerId, testCase.key)).toEqual([
        testCase.storedFirst(noteId),
      ]);

      scriptReviewer([allowed]);

      scriptModel([{ callTools: [undoOf("u1")] }, { say: "Undone." }]);
      await say(userId, ownerId, "undo that");

      expect(lastPromptText()).toContain(`- u1: Done: 1 ${testCase.changedBy}`);
      expect(sentTexts().at(-1)).toBe(
        `Undone.\n\nUndone: ${testCase.putBack}: ${testCase.putBackAs}`
      );
      expect(await storedOf(ownerId, testCase.key)).toEqual([]);
      expect(undoPoints()).toEqual([
        ["undo", "undone", "", testCase.meteredAs],
      ]);
    });
  });

  it("moves the Brief back with the Quiet Hours", async () => {
    const userId = 8740;
    const ownerId = await ownerInWarsaw(userId);
    await withBrief(ownerId);
    const [original] = await briefRecurrenceOf(ownerId);
    scriptReviewer([refused]);
    scriptModel([
      {
        callTools: [
          {
            tool: settingsToolName,
            input: { op: "quiet_hours", start: "21:00", end: "09:30" },
          },
        ],
      },
      { say: "Done." },
    ]);
    await forwardedThenSay(userId, ownerId, "change it");
    expect(await briefRecurrenceOf(ownerId)).not.toEqual([original]);

    scriptReviewer([allowed]);

    scriptModel([{ callTools: [undoOf("u1")] }, { say: "Undone." }]);
    await say(userId, ownerId, "undo that");

    expect(await briefRecurrenceOf(ownerId)).toEqual([original]);
  });

  it("leaves a Brief that the change did not move", async () => {
    const userId = 8741;
    const ownerId = await ownerInWarsaw(userId);
    await withBrief(ownerId, "09:30");
    const [original] = await briefRecurrenceOf(ownerId);
    scriptReviewer([refused]);
    scriptModel([
      {
        callTools: [
          {
            tool: settingsToolName,
            input: { op: "quiet_hours", start: "21:00", end: "09:30" },
          },
        ],
      },
      { say: "Done." },
    ]);
    await forwardedThenSay(userId, ownerId, "change it");
    expect(await briefRecurrenceOf(ownerId)).toEqual([original]);

    scriptReviewer([allowed]);

    scriptModel([{ callTools: [undoOf("u1")] }, { say: "Undone." }]);
    await say(userId, ownerId, "undo that");

    expect(await storedOf(ownerId, "quiet_hours")).toEqual([]);
    expect(await briefRecurrenceOf(ownerId)).toEqual([original]);
  });

  describe("a style rule change of the style writer", () => {
    const limit = defaultBehaviorConfig.maxLearnedStyleRules;
    const signal = { callTool: learnStyleToolName, input: {} };

    const seedRule = async (ownerId: string, text: string) =>
      runInDurableObject(await agentOf(ownerId), (instance) =>
        instance.runtime.runPromise(
          Profile.pipe(
            Effect.flatMap((profile) =>
              profile.add({
                kind: "style_rule",
                source: "agent",
                text,
                eventId: "seed",
                limits: { characters: 2000, learnedStyleRules: limit },
              })
            )
          )
        )
      );

    it("removes a new rule and puts back a replaced one", async () => {
      const userId = 8730;
      const ownerId = await ownerInWarsaw(userId);
      const { entry } = await seedRule(ownerId, "Replies are short");
      scriptStyleWriter([
        {
          changes: [
            { action: "add", text: "No emoji", source: "agent" },
            {
              action: "replace",
              id: entry.entryId,
              text: "Replies are one line",
              source: "agent",
            },
          ],
        },
      ]);
      scriptModel([signal, { say: "Noted." }]);
      await say(userId, ownerId, "keep it short and no emoji");
      expect(await rulesOf(ownerId)).toEqual(
        expect.arrayContaining([
          { source: "agent", text: "No emoji" },
          { source: "agent", text: "Replies are one line" },
        ])
      );
      expect(await rulesOf(ownerId)).toHaveLength(2);

      scriptReviewer([allowed]);

      scriptModel([{ callTools: [undoOf("u1")] }, { say: "Undone." }]);
      await say(userId, ownerId, "undo that");

      expect(await rulesOf(ownerId)).toEqual([
        { source: "agent", text: "Replies are short" },
      ]);
      const entryRows = await rowsOf<{ entry_id: string }>(
        ownerId,
        "SELECT entry_id FROM profile_entries WHERE kind = 'style_rule'"
      );
      expect(entryRows.map(({ entry_id }) => entry_id)).toEqual([
        entry.entryId,
      ]);
      expect(sentTexts().at(-1)).toBe(
        'Undone.\n\nUndone: Style rules put back: "No emoji", "Replies are one line", "Replies are short"'
      );
      expect(undoPoints()).toEqual([
        ["undo", "undone", "", learnStyleToolName],
      ]);
    });

    it("refuses the undo when the style rules changed again", async () => {
      const userId = 8732;
      const ownerId = await ownerInWarsaw(userId);
      scriptStyleWriter([
        { changes: [{ action: "add", text: "No emoji", source: "agent" }] },
      ]);
      scriptModel([signal, { say: "Noted." }]);
      await say(userId, ownerId, "no emoji");
      await seedRule(ownerId, "Replies are short");

      scriptReviewer([allowed]);

      scriptModel([{ callTools: [undoOf("u1")] }, { say: "Cannot." }]);
      await say(userId, ownerId, "undo that");

      expect(lastPromptText()).toContain(changedSinceMessage);
      expect(await rulesOf(ownerId)).toHaveLength(2);
      expect(undoPoints()).toEqual([]);
    });
  });
});
