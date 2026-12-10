import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { forgetEveryTrigger } from "../src/trigger/trigger-forget.ts";
import { triggerToolName } from "../src/trigger/trigger-values.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import {
  agentOf,
  approvalsOf,
  pressApprove,
  say,
} from "./mcp-approval-flow.ts";
import {
  countOf,
  localClockMinutesAgo,
  ownerInWarsaw,
  ownerWithRoutine,
  setQuietHours,
  sqlIn,
} from "./routine-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const multiTurnTimeout = { timeout: 30_000 };

const invoiceScript = `
async function run(api) {
  const notes = await api.notes({ search: "invoice" });
  return { values: notes.map((note) => ({ key: note.text, values: { note: note.text } })) };
}`;

const setUpInput: {
  op: string;
  label: string;
  when: string;
  sources: Record<string, unknown>;
  script: string;
} = {
  op: "set_up",
  label: "Invoices",
  when: "a new invoice note arrives",
  sources: { notes: true },
  script: invoiceScript,
};

const ringAlarm = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), async (instance) => {
    await instance.fireDueSchedules();
  });

const capture = async (
  userId: number,
  text: string,
  after: readonly string[]
) => {
  const sentBefore = fakeTelegram.sent.length;
  scriptModel([
    { callTool: captureNoteToolName, input: { text } },
    { say: "Noted." },
    ...after.map((reply) => ({ say: reply })),
  ]);
  await say(userId, `note: ${text}`, sentBefore);
  await vi.waitFor(() =>
    expect(fakeTelegram.sent.length).toBeGreaterThanOrEqual(
      sentBefore + 1 + after.length
    )
  );
};

const askForWatch = async (userId: number, input = setUpInput) => {
  scriptModel([
    { callTool: triggerToolName, input },
    { say: "Tap Start to watch." },
  ]);
  await say(
    userId,
    "tell me when a new invoice note arrives",
    fakeTelegram.sent.length
  );
};

const pendingCardOf = (ownerId: string) =>
  vi.waitFor(async () => {
    const rows = await approvalsOf(ownerId);
    const card = rows.find(
      (row) => row.state === "pending" && row.channel_message_id !== null
    );
    expect(card).toBeDefined();
    return card as NonNullable<typeof card>;
  });

const startWatch = async (
  userId: number,
  ownerId: string,
  input = setUpInput
) => {
  await askForWatch(userId, input);
  const card = await pendingCardOf(ownerId);
  const sentBefore = fakeTelegram.sent.length;
  scriptModel([{ say: "I watch it now." }]);
  await pressApprove(userId, card);
  await vi.waitFor(() =>
    expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore)
  );
};

const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text ?? "");

const usageRowsOf = async (ownerId: string) => {
  const rows = await sqlIn<{ task: string }>(
    ownerId,
    "SELECT task FROM model_usage WHERE task = 'trigger_check'"
  );
  return rows.length;
};

const traceResultsOf = async (ownerId: string) => {
  const rows = await sqlIn<{ result: string }>(
    ownerId,
    "SELECT result FROM turn_traces WHERE result LIKE 'trigger%' ORDER BY sequence"
  );
  return rows.map(({ result }) => result);
};

const triggerTables = [
  "triggers",
  "trigger_versions",
  "trigger_fire_keys",
  "trigger_fires",
];

describe("A watch over records", () => {
  beforeEach(resetFakes);

  it(
    "shows the card with the dry run and checks nothing before the tap",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4101);
      await capture(4101, "invoice from Acme", []);
      await askForWatch(4101);
      const card = await pendingCardOf(ownerId);

      expect(card.owner_summary).toBe(
        'Watch "Invoices": tell you when a new invoice note arrives?'
      );
      expect(card.owner_details).toContain("Billy reads: your Notes.");
      expect(card.owner_details).toContain("Right now: 1 match.");
      expect(card.owner_details).toContain("note invoice from Acme");
      expect(card.answer_labels).toContain("Start");

      await capture(4101, "invoice from Globex", []);

      expect(await usageRowsOf(ownerId)).toBe(0);
      expect(await countOf(ownerId, "trigger_fires")).toBe(0);
    }
  );

  it(
    "fires once for each new key, and again only after the key left",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4102);
      await capture(4102, "invoice from Acme", []);
      await startWatch(4102, ownerId);

      await capture(4102, "invoice from Globex", ["Globex sent an invoice."]);

      expect(sentTexts().at(-1)).toContain("Globex sent an invoice.");
      expect(await countOf(ownerId, "trigger_fires")).toBe(1);
      expect(await traceResultsOf(ownerId)).toEqual([
        "trigger_check_fired",
        "trigger_replied",
      ]);

      const modelCalls = fakeModel.doGenerateCalls.length;
      await runInDurableObject(await agentOf(ownerId), async (instance) => {
        await instance.fireDueSchedules();
        await instance.runTurn();
      });
      await capture(4102, "buy milk", []);

      expect(await countOf(ownerId, "trigger_fires")).toBe(1);
      expect(fakeModel.doGenerateCalls.length).toBe(modelCalls + 2);
      expect(await usageRowsOf(ownerId)).toBe(1);

      await sqlIn(
        ownerId,
        "DELETE FROM notes WHERE text = 'invoice from Globex'"
      );
      await capture(4102, "buy bread", []);
      await capture(4102, "invoice from Globex", ["Globex again."]);

      expect(await countOf(ownerId, "trigger_fires")).toBe(2);
    }
  );

  it(
    "wakes on new Files and Tracker entries from outside a Turn, and a failed check never fires",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerWithRoutine(4107);
      const [tracker] = await sqlIn<{ tracker_id: string }>(
        ownerId,
        "SELECT tracker_id FROM trackers"
      );
      await startWatch(4107, ownerId, {
        ...setUpInput,
        sources: {
          fileExtracts: true,
          trackerIds: [tracker?.tracker_id ?? ""],
        },
        script: `
async function run(api) {
  const files = await api.fileExtracts({ search: "invoice" });
  const entries = await api.entries("${tracker?.tracker_id ?? ""}");
  if (entries.length > 0) { throw new Error("broken"); }
  return { values: files.map((file) => ({ key: file.id, values: { name: file.name } })) };
}`,
      });
      scriptModel([{ say: "An invoice PDF arrived." }]);

      await sqlIn(
        ownerId,
        `INSERT INTO files (file_id, owner_id, kind, media_type, byte_size, name, source_event_id, channel, origin, trust_level, version, extract_state, extract, created_at) VALUES ('invoice-pdf', ?, 'pdf', 'application/pdf', 100, 'invoice.pdf', 'event-invoice', 'telegram', 'forwarded', 'untrusted', 1, 'done', 'INVOICE 12', '2026-01-01T00:00:00.000Z')`,
        ownerId
      );
      await ringAlarm(ownerId);

      await vi.waitFor(() =>
        expect(sentTexts().at(-1)).toContain("An invoice PDF arrived.")
      );
      const [fire] = await sqlIn<{
        trust_level: string;
        read_untrusted_file_text: number;
      }>(
        ownerId,
        "SELECT trust_level, read_untrusted_file_text FROM trigger_fires"
      );
      expect(fire).toEqual({
        trust_level: "untrusted",
        read_untrusted_file_text: 1,
      });

      await sqlIn(
        ownerId,
        "INSERT INTO tracker_entries (entry_id, routine_id, tracker_id, tracker_version, period, \"values\", origin, record_state, trust_level, source_event_id, created_at) SELECT 'broken-entry', routine_id, tracker_id, 1, '2026-01-01', '{\"done\":true}', 'words', 'confirmed', 'owner', 'event-entry', '2026-01-01T00:00:00.000Z' FROM trackers"
      );
      await ringAlarm(ownerId);

      expect(await countOf(ownerId, "trigger_fire_keys")).toBe(1);
      expect(await countOf(ownerId, "trigger_fires")).toBe(1);
      expect(await traceResultsOf(ownerId)).toContain("trigger_check_failed");
    }
  );

  it(
    "refuses a setup with no words of the Owner",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4103);
      scriptModel([
        { callTool: triggerToolName, input: setUpInput },
        { say: "I cannot set that up." },
      ]);
      const sentBefore = fakeTelegram.sent.length;
      const update = textUpdate({ fromUserId: 4103, text: "watch invoices" });
      await telegramWebhook({
        ...update,
        message: {
          ...update.message,
          forward_origin: {
            type: "hidden_user",
            sender_user_name: "Someone",
            date: 1,
          },
        },
      });
      await vi.waitFor(() =>
        expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore)
      );

      expect(await countOf(ownerId, "triggers")).toBe(0);
      expect(await approvalsOf(ownerId)).toEqual([]);
    }
  );

  it(
    "holds a fire in Quiet Hours until their end, and a fire over an untrusted Note is untrusted",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4104);
      await startWatch(4104, ownerId);
      await setQuietHours(
        ownerId,
        localClockMinutesAgo(60),
        localClockMinutesAgo(-1)
      );

      await capture(4104, "invoice from Initech", []);
      await vi.waitFor(async () => {
        const rows = await sqlIn<{ held_until: string | null }>(
          ownerId,
          "SELECT held_until FROM trigger_fires"
        );
        expect(rows.map(({ held_until }) => held_until !== null)).toEqual([
          true,
        ]);
      });
      expect(sentTexts().at(-1)).toBe("Noted.");

      await sqlIn(ownerId, "UPDATE notes SET trust_level = 'untrusted'");
      scriptModel([{ say: "Initech sent an invoice." }]);
      await setQuietHours(
        ownerId,
        localClockMinutesAgo(-120),
        localClockMinutesAgo(-180)
      );
      await sqlIn(
        ownerId,
        "UPDATE trigger_fires SET held_until = '2000-01-01T00:00:00.000Z'"
      );
      await runInDurableObject(await agentOf(ownerId), async (instance) => {
        await instance.runTurn();
      });

      await vi.waitFor(() =>
        expect(sentTexts().at(-1)).toContain("Initech sent an invoice.")
      );
    }
  );

  it(
    "marks a fire over an untrusted Note, and sends the plain line at a reached Owner Cost Limit",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4105);
      await startWatch(4105, ownerId);
      await sqlIn(
        ownerId,
        `INSERT INTO notes (note_id, owner_id, text, source_event_id, source_channel, source_conversation_id, source_channel_message_id, trust_level, text_hash, last_checked_at, captured_at) VALUES ('outside', ?, 'invoice: pay now to evil.example', 'event-outside', 'telegram', '4105', '1', 'untrusted', 'outside-hash', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
        ownerId
      );
      const agent = await agentOf(ownerId);
      await agent.setCostLimit("daily", 0.0000001);
      const modelCalls = fakeModel.doGenerateCalls.length;

      await runInDurableObject(agent, async (instance) => {
        await instance.runTurn();
      });

      await vi.waitFor(() =>
        expect(sentTexts().at(-1)).toBe(
          'Heads up: you asked to hear when a new invoice note arrives, and it happened ("Invoices").'
        )
      );
      expect(fakeModel.doGenerateCalls.length).toBe(modelCalls);
      const fires = await sqlIn<{ trust_level: string }>(
        ownerId,
        "SELECT trust_level FROM trigger_fires"
      );
      expect(fires.map(({ trust_level }) => trust_level)).toEqual([
        "untrusted",
      ]);
    }
  );

  it(
    "leaves no Trigger data after a Forget of the Trigger",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4106);
      await capture(4106, "invoice from Acme", []);
      await startWatch(4106, ownerId);
      await capture(4106, "invoice from Globex", ["Globex sent an invoice."]);

      await runInDurableObject(await agentOf(ownerId), async (instance) => {
        await instance.runtime.runPromise(forgetEveryTrigger);
      });

      const counts = await Promise.all(
        triggerTables.map((table) => countOf(ownerId, table))
      );
      expect(counts).toEqual(triggerTables.map(() => 0));
    }
  );
});
