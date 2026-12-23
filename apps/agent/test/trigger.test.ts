import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { triggerToolName } from "../src/trigger/trigger-values.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { agentOf, approvalsOf, press } from "./mcp-approval-flow.ts";
import { everyCall, pauses, resumes } from "./own-work-flow.ts";
import {
  countOf,
  localClockMinutesAgo,
  ownerInWarsaw,
  ownerWithRoutine,
  setQuietHours,
  sqlIn,
} from "./routine-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";
import {
  askForWatch,
  capture,
  multiTurnTimeout,
  pendingCardOf,
  ringAlarm,
  sentTexts,
  setUpInput,
  startWatch,
} from "./trigger-flow.ts";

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
    "pauses with OK when a watched Tracker is deleted",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerWithRoutine(4110);
      const [tracker] = await sqlIn<{ tracker_id: string }>(
        ownerId,
        "SELECT tracker_id FROM trackers"
      );
      await startWatch(4110, ownerId, {
        ...setUpInput,
        sources: { trackerIds: [tracker?.tracker_id ?? ""] },
        script: "async function run() { return { values: [] }; }",
      });

      await sqlIn(ownerId, "DELETE FROM trackers");
      await ringAlarm(ownerId);
      await ringAlarm(ownerId);

      const line =
        'I stopped watching "Invoices": a Tracker it watches was deleted.';
      await vi.waitFor(() => expect(sentTexts()).toContain(line));
      expect(
        JSON.stringify(fakeTelegram.sent.at(-1)?.body.reply_markup)
      ).toContain('"OK"');
      const [watch] = await sqlIn<{ state: string; trigger_id: string }>(
        ownerId,
        "SELECT state, trigger_id FROM triggers"
      );
      expect(watch?.state).toBe("paused");

      await press(4110, `undo:n${watch?.trigger_id ?? ""}`, 1);
      await vi.waitFor(async () => {
        const [pressed] = await sqlIn<{ paused_for: string | null }>(
          ownerId,
          "SELECT paused_for FROM triggers"
        );
        expect(pressed?.paused_for).toBeNull();
      });
    }
  );

  it(
    "retries a record watch after a temporary failure only after one hour, each time",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4111);
      await startWatch(4111, ownerId);
      const retryAtOf = async () => {
        const [watch] = await sqlIn<{ next_poll_at: string | null }>(
          ownerId,
          "SELECT next_poll_at FROM triggers"
        );
        return watch?.next_poll_at ?? null;
      };
      await sqlIn(
        ownerId,
        "UPDATE trigger_versions SET script = 'async function run() { await scheduler.wait(600000); }'"
      );

      await capture(4111, "invoice from Acme", []);
      await vi.waitFor(async () => expect(await retryAtOf()).not.toBeNull(), {
        timeout: 20_000,
      });
      await sqlIn(
        ownerId,
        "UPDATE triggers SET next_poll_at = '2000-01-01T00:00:00.000Z'"
      );
      await ringAlarm(ownerId);

      const retryAt = await retryAtOf();
      expect(Date.parse(retryAt ?? "")).toBeGreaterThan(Date.now() + 3_000_000);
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
});

describe("A watch over records while the own work of Billy is paused", () => {
  beforeEach(resetFakes);

  it(
    "drops a fire that waited, and fires only for a record that is new after the resume",
    multiTurnTimeout,
    async () => {
      const userId = 4190;
      const ownerId = await ownerInWarsaw(userId);
      await startWatch(userId, ownerId);
      await setQuietHours(
        ownerId,
        localClockMinutesAgo(60),
        localClockMinutesAgo(-1)
      );
      await capture(userId, "invoice from Acme", []);
      await vi.waitFor(async () =>
        expect(await countOf(ownerId, "trigger_fires")).toBe(1)
      );

      await pauses(userId);
      await setQuietHours(
        ownerId,
        localClockMinutesAgo(-120),
        localClockMinutesAgo(-180)
      );
      await capture(userId, "invoice from Globex", []);
      expect(await countOf(ownerId, "trigger_fires")).toBe(1);

      await resumes(userId);
      await sqlIn(
        ownerId,
        "UPDATE trigger_fires SET held_until = '2000-01-01T00:00:00.000Z'"
      );
      const { sent } = everyCall();
      await ringAlarm(ownerId);
      await vi.waitFor(async () =>
        expect(
          await sqlIn(
            ownerId,
            "SELECT event_id FROM inbox_events WHERE state = 'pending'"
          )
        ).toEqual([])
      );
      expect(everyCall().sent).toBe(sent);
      expect(await countOf(ownerId, "trigger_fires")).toBe(1);

      await capture(userId, "invoice from Initech", ["Initech is new."]);
      expect(sentTexts().at(-1)).toContain("Initech is new.");
      expect(await countOf(ownerId, "trigger_fires")).toBe(2);
    }
  );
});
