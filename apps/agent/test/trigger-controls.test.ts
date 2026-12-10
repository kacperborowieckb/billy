import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { triggerToolName } from "../src/trigger/trigger-values.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import {
  agentOf,
  approvalsOf,
  press,
  pressApprove,
  say,
} from "./mcp-approval-flow.ts";
import { countOf, ownerInWarsaw, sqlIn } from "./routine-flow.ts";

const multiTurnTimeout = { timeout: 40_000 };

const scriptFor = (word: string) => `
async function run(api) {
  const notes = await api.notes({ search: "${word}" });
  return { values: notes.map((note) => ({ key: note.text, values: { note: note.text } })) };
}`;

const setUpInput = {
  op: "set_up",
  label: "Invoices",
  when: "a new invoice note arrives",
  sources: { notes: true },
  script: scriptFor("invoice"),
};

const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text ?? "");

const turn = async (
  userId: number,
  text: string,
  steps: Parameters<typeof scriptModel>[0]
) => {
  const replies = steps.filter((step) => "say" in step).length;
  const sentBefore = fakeTelegram.sent.length;
  scriptModel(steps);
  await say(userId, text, sentBefore);
  await vi.waitFor(
    () =>
      expect(fakeTelegram.sent.length).toBeGreaterThanOrEqual(
        sentBefore + replies
      ),
    { timeout: 10_000 }
  );
};

const capture = (userId: number, text: string, after: readonly string[] = []) =>
  turn(userId, `note: ${text}`, [
    { callTool: captureNoteToolName, input: { text } },
    { say: "Noted." },
    ...after.map((reply) => ({ say: reply })),
  ]);

const control = (
  userId: number,
  words: string,
  input: Record<string, unknown>
) =>
  turn(userId, words, [{ callTool: triggerToolName, input }, { say: "Done." }]);

const pendingCardOf = (ownerId: string) =>
  vi.waitFor(async () => {
    const rows = await approvalsOf(ownerId);
    const card = rows.find(
      (row) => row.state === "pending" && row.channel_message_id !== null
    );
    expect(card).toBeDefined();
    return card as NonNullable<typeof card>;
  });

const approve = async (userId: number, ownerId: string) => {
  const card = await pendingCardOf(ownerId);
  const sentBefore = fakeTelegram.sent.length;
  scriptModel([{ say: "I watch it now." }]);
  await pressApprove(userId, card);
  await vi.waitFor(() =>
    expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore)
  );
};

const watchOf = async (ownerId: string) => {
  const [watch] = await sqlIn<{
    trigger_id: string;
    state: string;
    version: number;
    ends_at: string;
  }>(
    ownerId,
    "SELECT t.trigger_id, t.state, t.version, v.ends_at FROM triggers t JOIN trigger_versions v ON v.trigger_id = t.trigger_id AND v.version = t.version"
  );
  return watch as NonNullable<typeof watch>;
};

const stateOf = async (ownerId: string) => {
  const { state } = await watchOf(ownerId);
  return state;
};

const versionOf = async (ownerId: string) => {
  const { version } = await watchOf(ownerId);
  return version;
};

const startedWatch = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  await control(userId, "tell me when a new invoice note arrives", setUpInput);
  await approve(userId, ownerId);
  const { trigger_id: watchId } = await watchOf(ownerId);
  return { ownerId, watchId };
};

const ringAlarm = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), async (instance) => {
    await instance.fireDueSchedules();
  });

const buttonDataSent = () =>
  fakeTelegram.sent.flatMap(({ body }) =>
    (body.reply_markup?.inline_keyboard ?? [])
      .flat()
      .map((button) => JSON.stringify(button))
  );

describe("Owner controls of a watch", () => {
  beforeEach(resetFakes);

  it(
    "pauses and stops in words with no card, and resumes only after the tap",
    multiTurnTimeout,
    async () => {
      const { ownerId, watchId } = await startedWatch(4201);

      await control(4201, "pause my invoice watch", { op: "pause", watchId });
      await capture(4201, "invoice from Acme");

      expect(await stateOf(ownerId)).toBe("paused");
      expect(await countOf(ownerId, "trigger_fires")).toBe(0);
      const approvals = await approvalsOf(ownerId);
      expect(approvals.filter((row) => row.state === "pending")).toEqual([]);

      await control(4201, "resume my invoice watch", { op: "resume", watchId });
      const card = await pendingCardOf(ownerId);

      expect(card.answer_labels).toContain("Resume");
      expect(await stateOf(ownerId)).toBe("paused");

      scriptModel([{ say: "I watch it now." }, { say: "Acme sent one." }]);
      await pressApprove(4201, card);
      await vi.waitFor(() => expect(sentTexts()).toContain("Acme sent one."), {
        timeout: 10_000,
      });

      await control(4201, "stop it", { op: "stop", watchId });
      await capture(4201, "invoice from Globex");

      expect(await stateOf(ownerId)).toBe("stopped");
      expect(await countOf(ownerId, "trigger_fires")).toBe(1);
    }
  );

  it(
    "keeps the old version until the tap of a change, and shows what changes",
    multiTurnTimeout,
    async () => {
      const { ownerId, watchId } = await startedWatch(4202);

      await control(4202, "only tell me about receipts", {
        op: "change",
        watchId,
        when: "a new receipt note arrives",
        script: scriptFor("receipt"),
      });
      const card = await pendingCardOf(ownerId);

      expect(card.owner_summary).toBe(
        'Change the watch "Invoices": tell you when a new receipt note arrives?'
      );
      expect(card.owner_details).toContain(
        '- Tells you when: was "a new invoice note arrives", now "a new receipt note arrives".'
      );
      expect(card.owner_details).toContain("- The check itself is new.");
      expect(card.owner_details).toContain("Right now: no match.");

      await capture(4202, "receipt from Acme");
      expect(await versionOf(ownerId)).toBe(1);
      expect(await countOf(ownerId, "trigger_fires")).toBe(0);

      scriptModel([{ say: "Changed." }, { say: "A receipt arrived." }]);
      await pressApprove(4202, card);
      await vi.waitFor(
        () => expect(sentTexts()).toContain("A receipt arrived."),
        { timeout: 10_000 }
      );
      await capture(4202, "invoice from Acme");

      expect(await versionOf(ownerId)).toBe(2);
      expect(await countOf(ownerId, "trigger_fires")).toBe(1);
    }
  );

  it(
    "tells a match only once when the old version told it while a change waited",
    multiTurnTimeout,
    async () => {
      const { ownerId, watchId } = await startedWatch(4205);
      await control(4205, "call it Bills", {
        op: "change",
        watchId,
        label: "Bills",
      });
      const card = await pendingCardOf(ownerId);
      await capture(4205, "invoice from Acme", ["Acme sent an invoice."]);

      scriptModel([{ say: "Renamed." }, { say: "Acme again." }]);
      await pressApprove(4205, card);
      await vi.waitFor(() => expect(sentTexts()).toContain("Renamed."));
      await capture(4205, "buy milk");

      expect(await versionOf(ownerId)).toBe(2);
      expect(await countOf(ownerId, "trigger_fires")).toBe(1);
    }
  );

  it(
    "stops a watch with the Stop button of a fire message, once",
    multiTurnTimeout,
    async () => {
      const { ownerId, watchId } = await startedWatch(4203);
      await capture(4203, "invoice from Acme", ["Acme sent an invoice."]);
      const data = `undo:x${watchId}`;

      expect(buttonDataSent().join(" ")).toContain(data);
      expect(buttonDataSent().join(" ")).toContain('"Stop"');

      await press(4203, data, 1);
      await vi.waitFor(async () =>
        expect(await stateOf(ownerId)).toBe("stopped")
      );
      await press(4203, data, 1);
      await vi.waitFor(() =>
        expect(JSON.stringify(fakeTelegram.pressAnswers)).toContain(
          "This watch is already stopped"
        )
      );
      await capture(4203, "invoice from Globex");

      expect(await stateOf(ownerId)).toBe("stopped");
      expect(await countOf(ownerId, "trigger_fires")).toBe(1);
    }
  );

  it(
    "sends the end line once, and Keep watching sets a new end date",
    multiTurnTimeout,
    async () => {
      const { ownerId, watchId } = await startedWatch(4204);
      await sqlIn(
        ownerId,
        "UPDATE trigger_versions SET ends_at = '2000-01-31T00:00:00.000Z'"
      );
      await sqlIn(
        ownerId,
        "UPDATE triggers SET watched_since = '2000-01-01T00:00:00.000Z'"
      );
      const modelCalls = fakeModel.doGenerateCalls.length;

      await ringAlarm(ownerId);
      await ringAlarm(ownerId);

      const line = 'I stopped watching "Invoices" after 30 days.';
      expect(sentTexts().filter((text) => text === line)).toHaveLength(1);
      expect(buttonDataSent().join(" ")).toContain("Keep watching");
      expect(await stateOf(ownerId)).toBe("ended");
      expect(fakeModel.doGenerateCalls.length).toBe(modelCalls);

      await press(4204, `undo:e${watchId}`, 1);
      await vi.waitFor(async () =>
        expect(await stateOf(ownerId)).toBe("active")
      );
      const { ends_at: endsAt, version } = await watchOf(ownerId);

      expect(endsAt > new Date().toISOString()).toBe(true);
      expect(version).toBe(1);

      await capture(4204, "invoice from Acme", ["Acme sent an invoice."]);
      expect(await countOf(ownerId, "trigger_fires")).toBe(1);
    }
  );
});
