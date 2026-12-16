import { runInDurableObject } from "cloudflare:test";
import { Effect, Option } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { ForgetPlans } from "../src/forget/forget-plans.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { storageManifest } from "../src/storage-manifest/storage-manifest.ts";
import { Triggers } from "../src/trigger/triggers.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import {
  everyStoreText,
  keepNote,
  noteIdOf,
  tapApprove,
} from "./forget-test-agent.ts";
import { agentOf, approvalsOf, say } from "./mcp-approval-flow.ts";
import {
  countOf,
  localClockMinutesAgo,
  ownerInWarsaw,
  ownerWithRoutine,
  routineIdNamed,
  routineName,
  setQuietHours,
  sqlIn,
} from "./routine-flow.ts";
import {
  capture,
  multiTurnTimeout,
  ringAlarm,
  sentTexts,
  setUpInput,
  startWatch,
} from "./trigger-flow.ts";

const triggerTables = [
  "triggers",
  "trigger_versions",
  "trigger_fire_keys",
  "trigger_fires",
  "trigger_notices",
] as const;

const triggerRowCounts = (ownerId: string) =>
  Promise.all(triggerTables.map((table) => countOf(ownerId, table)));

const noTriggerRows = triggerTables.map(() => 0);

const watchIdOf = async (ownerId: string) => {
  const [row] = await sqlIn<{ trigger_id: string }>(
    ownerId,
    "SELECT trigger_id FROM triggers"
  );
  return row?.trigger_id ?? "";
};

const usageCountOf = async (ownerId: string) => {
  const [row] = await sqlIn<{ total: number }>(
    ownerId,
    "SELECT count(*) AS total FROM model_usage WHERE task = 'trigger_check'"
  );
  return row?.total ?? 0;
};

const forgetPlanCard = (ownerId: string) =>
  vi.waitFor(async () => {
    const rows = await sqlIn<{
      pending_approval_id: string;
      channel_message_id: string;
      owner_summary: string;
    }>(
      ownerId,
      "SELECT pending_approval_id, channel_message_id, owner_summary FROM pending_approvals WHERE kind = 'forget_plan' AND state = 'pending' AND channel_message_id IS NOT NULL"
    );
    expect(rows).toHaveLength(1);
    return rows[0] as NonNullable<(typeof rows)[number]>;
  });

const askToForget = async (
  userId: number,
  ownerId: string,
  input: Record<string, unknown>
) => {
  scriptModel([
    {
      callTool: forgetPreviewToolName,
      input: { noteIds: [], profileEntryIds: [], ...input },
    },
    { say: "Tap Approve to delete it." },
  ]);
  await say(userId, "forget it", fakeTelegram.sent.length);
  return forgetPlanCard(ownerId);
};

const approveForget = async (
  userId: number,
  card: { pending_approval_id: string; channel_message_id: string }
) => {
  await tapApprove(userId, {
    pendingApprovalId: card.pending_approval_id,
    messageId: Number(card.channel_message_id),
  });
  await vi.waitFor(
    () => expect(sentTexts().at(-1)).toContain("I emptied my records"),
    { timeout: 10_000 }
  );
};

const storedTexts = async (ownerId: string) => {
  const rows = await everyStoreText(ownerId);
  return rows.join("\n");
};

const cachingScript = `
const seen = new Set();
async function run(api) {
  for (const note of await api.notes({ search: "invoice" })) { seen.add(note.text); }
  return { values: [...seen].map((text) => ({ key: text, values: { note: text } })) };
}`;

const previewedWatchIds = async (
  ownerId: string,
  pick: Partial<
    Record<"noteIds" | "routineIds" | "fileIds" | "triggerIds", string[]>
  >
) => {
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      ForgetPlans.pipe(
        Effect.flatMap((plans) =>
          plans.preview({
            noteIds: [],
            profileEntryIds: [],
            routineIds: [],
            fileIds: [],
            triggerIds: [],
            goalPlanIds: [],
            ...pick,
            turnEventId: "turn-preview",
            toolCallId: crypto.randomUUID(),
            trustLevel: "owner",
          })
        )
      )
    )
  );
  const [row] = await sqlIn<{ plan: string }>(
    ownerId,
    "SELECT plan FROM forget_plans"
  );
  return (JSON.parse(row?.plan ?? "{}") as { scope: { triggerIds: string[] } })
    .scope.triggerIds;
};

const seedWatch = async (
  ownerId: string,
  triggerId: string,
  { script = "async function run() {}", sources = "{}" }
) => {
  await sqlIn(
    ownerId,
    `INSERT INTO triggers (trigger_id, owner_id, state, version, trust_level, source_event_id, created_at, watched_tracker_ids, watches_notes, watches_file_extracts) VALUES (?, ?, 'active', 1, 'owner', 'setup', '2026-12-10T10:00:00.000Z', '[]', 0, 0)`,
    triggerId,
    ownerId
  );
  await sqlIn(
    ownerId,
    `INSERT INTO trigger_versions (trigger_id, version, label, when_line, goal, script, sources, dry_run_matches, ends_at, created_at) VALUES (?, 1, 'Seeded', 'something happens', 'tell me', ?, ?, '[]', '2099-01-01T00:00:00.000Z', '2026-12-10T10:00:00.000Z')`,
    triggerId,
    script,
    sources
  );
};

describe("Forget of Trigger data", () => {
  beforeEach(resetFakes);

  it(
    "stops and deletes the watch of a watched Note, and runs no check after it",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4601);
      await capture(4601, "passport expires soon", []);
      const noteId = await noteIdOf(ownerId, "passport expires soon");
      await startWatch(4601, ownerId, {
        ...setUpInput,
        label: "Passport",
        script: `
async function run(api) {
  const notes = await api.notes();
  return { values: notes.filter((note) => note.id === "${noteId}").map((note) => ({ key: note.text, values: {} })) };
}`,
      });

      const card = await askToForget(4601, ownerId, { noteIds: [noteId] });

      expect(card.owner_summary).toContain('1 watch: "Passport"');

      await approveForget(4601, card);

      expect(sentTexts().at(-1)).toContain("I deleted 1 watch");
      expect(await triggerRowCounts(ownerId)).toEqual(noTriggerRows);
      expect(await storedTexts(ownerId)).not.toContain("passport expires");

      const checksBefore = await usageCountOf(ownerId);
      await capture(4601, "buy milk", []);
      await ringAlarm(ownerId);

      expect(await usageCountOf(ownerId)).toBe(checksBefore);
    }
  );

  it(
    "cancels the open Proposal and the held message of a forgotten watch",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4602);
      await startWatch(4602, ownerId);
      scriptModel([
        { callTool: captureNoteToolName, input: { text: "invoice from Acme" } },
        { say: "Noted." },
        {
          callTool: makeProposalToolName,
          input: {
            choices: [
              {
                name: "Keep a task",
                actions: [
                  {
                    tool: setScheduleToolName,
                    input: {
                      action: { _tag: "SendText", text: "Pay Acme" },
                      localDueTime: "2099-11-26T09:00",
                      ownerAskedForSchedule: false,
                    },
                  },
                ],
              },
              { name: "No", actions: [] },
            ],
          },
        },
        { say: "Acme sent an invoice." },
      ]);
      await say(4602, "note: invoice from Acme", fakeTelegram.sent.length);
      await vi.waitFor(async () => {
        const rows = await approvalsOf(ownerId);
        expect(rows.map(({ state }) => state)).toContain("pending");
      });
      await setQuietHours(
        ownerId,
        localClockMinutesAgo(60),
        localClockMinutesAgo(-60)
      );
      await capture(4602, "invoice from Globex", []);
      await vi.waitFor(async () =>
        expect(await countOf(ownerId, "trigger_fires")).toBe(2)
      );
      const watchId = await watchIdOf(ownerId);

      const card = await askToForget(4602, ownerId, { watchIds: [watchId] });
      await sqlIn(
        ownerId,
        `INSERT INTO turn_traces (owner_id, recorded_at, result, event_id, record) VALUES (?, '2026-12-10T10:00:00.000Z', 'trigger_check_failed', ?, ?)`,
        ownerId,
        `trigger-check:${watchId}:99`,
        JSON.stringify({ triggerId: watchId, script: "later check" })
      );
      await approveForget(4602, card);

      expect(await triggerRowCounts(ownerId)).toEqual(noTriggerRows);
      const approvals = await approvalsOf(ownerId);
      expect(approvals.filter(({ state }) => state === "pending")).toHaveLength(
        0
      );
      const waiting = await sqlIn(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      );
      expect(waiting).toEqual([]);
      const traces = await sqlIn(
        ownerId,
        "SELECT event_id FROM turn_traces WHERE result LIKE 'trigger%'"
      );
      expect(traces).toEqual([]);
      const texts = await storedTexts(ownerId);
      expect(texts).not.toContain("Acme sent an invoice");
      expect(texts).not.toContain("Pay Acme");
    }
  );

  it(
    "keeps a watch that only read a forgotten Note, with no copy of it, and sends a held alert again",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4603);
      await capture(4603, "invoice from Acme", []);
      await startWatch(4603, ownerId, {
        ...setUpInput,
        script: cachingScript,
      });
      await setQuietHours(
        ownerId,
        localClockMinutesAgo(60),
        localClockMinutesAgo(-60)
      );
      await capture(4603, "invoice from Initech", []);
      await vi.waitFor(async () =>
        expect(await countOf(ownerId, "trigger_fires")).toBe(1)
      );
      const noteId = await noteIdOf(ownerId, "invoice from Acme");

      const card = await askToForget(4603, ownerId, { noteIds: [noteId] });
      await approveForget(4603, card);
      await ringAlarm(ownerId);

      await vi.waitFor(async () =>
        expect(await countOf(ownerId, "trigger_fires")).toBe(2)
      );
      expect(await countOf(ownerId, "triggers")).toBe(1);
      const keys = await sqlIn<{ fire_key: string }>(
        ownerId,
        "SELECT fire_key FROM trigger_fire_keys"
      );
      expect(keys).toEqual([{ fire_key: "invoice from Initech" }]);
      const fires = await sqlIn<{ record_ids: string; match_values: string }>(
        ownerId,
        "SELECT record_ids, match_values FROM trigger_fires ORDER BY fired_at"
      );
      expect(fires[0]?.match_values).toBe("{}");
      expect(fires.map(({ record_ids }) => record_ids).join(",")).not.toContain(
        noteId
      );
      expect(await storedTexts(ownerId)).not.toContain("invoice from Acme");
    }
  );

  it("finds a watch by each id kind that it stores", async () => {
    const ownerId = await ownerWithRoutine(4604);
    const routineId = await routineIdNamed(ownerId, routineName);
    const [tracker] = await sqlIn<{ tracker_id: string }>(
      ownerId,
      "SELECT tracker_id FROM trackers"
    );
    await keepNote(ownerId, "lease", "event-lease");
    const noteId = await noteIdOf(ownerId, "lease");
    await sqlIn(
      ownerId,
      `INSERT INTO files (file_id, owner_id, kind, media_type, byte_size, name, source_event_id, channel, origin, trust_level, version, extract_state, extract, created_at) VALUES ('lease-pdf', ?, 'pdf', 'application/pdf', 100, 'lease.pdf', 'event-pdf', 'telegram', 'owner_sent', 'owner', 1, 'done', 'LEASE', '2026-01-01T00:00:00.000Z')`,
      ownerId
    );
    await seedWatch(ownerId, "watch-note", { script: `"${noteId}"` });
    await seedWatch(ownerId, "watch-tracker", {
      sources: JSON.stringify({ trackerIds: [tracker?.tracker_id] }),
    });
    await seedWatch(ownerId, "watch-file", { script: '"lease-pdf"' });
    await seedWatch(ownerId, "watch-other", {});

    expect(await previewedWatchIds(ownerId, { noteIds: [noteId] })).toEqual([
      "watch-note",
    ]);
    expect(
      await previewedWatchIds(ownerId, { routineIds: [routineId] })
    ).toEqual(["watch-tracker"]);
    expect(
      await previewedWatchIds(ownerId, { fileIds: ["lease-pdf"] })
    ).toEqual(["watch-file"]);
    expect(
      await previewedWatchIds(ownerId, { triggerIds: ["watch-other"] })
    ).toEqual(["watch-other"]);
  });

  it("drops the result of a check that started before a Forget", async () => {
    const ownerId = await ownerInWarsaw(4605);
    await seedWatch(ownerId, "watch-stale", {});

    const committed = await runInDurableObject(
      await agentOf(ownerId),
      (instance) =>
        instance.runtime.runPromise(
          Triggers.pipe(
            Effect.flatMap((triggers) =>
              triggers.commitCheck({
                triggerId: "watch-stale",
                version: 1,
                wakeSequence: 1,
                forgetCount: -1,
                matches: [{ key: "forgotten text", values: {} }],
                trustLevel: "owner",
                readUntrustedFileText: false,
                recordIds: [],
              })
            )
          )
        )
    );

    expect(Option.isNone(committed)).toBe(true);
    expect(await countOf(ownerId, "trigger_fires")).toBe(0);
  });

  it("exports each Trigger store that holds Owner data", () => {
    const exported = storageManifest.flatMap((entry) =>
      entry.store.kind === "table" && entry.store.name.startsWith("trigger")
        ? [[entry.store.name, entry.export.kind]]
        : []
    );

    expect(exported).toEqual([
      ["triggers", "rows"],
      ["trigger_versions", "rows"],
      ["trigger_fire_keys", "rows"],
      ["trigger_fires", "rows"],
      ["trigger_notices", "none"],
    ]);
  });
});
