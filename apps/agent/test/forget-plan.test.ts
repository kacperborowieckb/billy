import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect, Option, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  gateDecisionOf,
  ownerTurnOnlyReason,
  writeClassOf,
} from "../src/approval/tool-gate.ts";
import type { ApprovalMode } from "../src/approval/tool-gate.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { decodeForgetPlan } from "../src/forget/forget-plan.ts";
import {
  forgetExecuteToolName,
  ForgetPlans,
} from "../src/forget/forget-plans.ts";
import {
  forgetPreviewTool,
  forgetPreviewToolName,
  unknownIdsMessage,
} from "../src/forget/forget-preview-tool.ts";
import {
  agentTool,
  effectInputSchema,
} from "../src/model-gateway/agent-tool.ts";
import type { NoteSource } from "../src/notes/note.ts";
import { Notes } from "../src/notes/notes.ts";
import { searchNotesToolName } from "../src/notes/search-notes-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { mainConversationTools } from "../src/personal-agent/owner-message-tools.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { proactiveTools } from "../src/personal-agent/proactive-tools.ts";
import { scheduledTaskTools } from "../src/personal-agent/scheduled-task-tools.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import {
  addOwner,
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const execute = async (ownerId: string, statements: readonly string[]) =>
  runInDurableObject(await agentOf(ownerId), (_, state) => {
    for (const statement of statements) {
      state.storage.sql.exec(statement);
    }
  });

const sourceOf = (eventId: string): NoteSource => ({
  eventId,
  channel: "telegram",
  conversationId: "1",
  channelMessageId: eventId,
  trustLevel: "owner",
});

const keepNote = async (ownerId: string, text: string, eventId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Notes.pipe(
        Effect.flatMap((notes) =>
          notes.capture({ text, source: sourceOf(eventId) })
        )
      )
    )
  );

const noteIdOf = async (ownerId: string, text: string) => {
  const [row] = await rowsOf<{ note_id: string }>(
    ownerId,
    `SELECT note_id FROM notes WHERE text = '${text}'`
  );
  return row?.note_id ?? "";
};

const previewOf = async (
  ownerId: string,
  request: {
    readonly noteIds: readonly string[];
    readonly profileEntryIds?: readonly string[];
    readonly turnEventId?: string;
  }
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      ForgetPlans.pipe(
        Effect.flatMap((plans) =>
          plans.preview({
            noteIds: request.noteIds,
            profileEntryIds: request.profileEntryIds ?? [],
            turnEventId: request.turnEventId ?? "preview-turn",
            toolCallId: "call-forget",
            trustLevel: "owner",
          })
        ),
        Effect.match({
          onFailure: () => "refused" as const,
          onSuccess: () => "previewed" as const,
        })
      )
    )
  );

const conversationRow = (eventId: string, message: string) =>
  `INSERT INTO conversation_messages (event_id, kind, message, trust_level, recorded_at) VALUES ('${eventId}', 'step', '${message}', 'owner', '2026-12-01T10:00:00.000Z')`;

const traceRow = (eventId: string, record: string) =>
  `INSERT INTO turn_traces (owner_id, recorded_at, event_id, result, record) VALUES ('owner', '2026-12-04T10:00:00.000Z', '${eventId}', 'model_replied', '${record}')`;

const planOf = async (ownerId: string) => {
  const [row] = await rowsOf<{
    forget_id: string;
    pending_approval_id: string;
    plan_hash: string;
    plan: string;
  }>(ownerId, "SELECT * FROM forget_plans ORDER BY created_at DESC");
  return row === undefined
    ? undefined
    : { ...row, plan: decodeForgetPlan(row.plan) };
};

const approvalsOf = (ownerId: string) =>
  rowsOf<{
    pending_approval_id: string;
    kind: string;
    tool_name: string | null;
    state: string;
    summary: string | null;
    owner_summary: string | null;
    frozen_input: string | null;
    risk_class: string | null;
    created_at: string;
    expires_at: string;
    turn_event_id: string;
  }>(ownerId, "SELECT * FROM pending_approvals ORDER BY position");

const waitForReplies = (count: number) =>
  vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(count), {
    timeout: 10_000,
  });

beforeEach(() => {
  resetFakes();
});

describe("the Forget Plan", () => {
  describe("expansion and the reference scan", () => {
    it("freezes the ids of a Note, its Schedule, its source Turn, and the copies that hold its id", async () => {
      const ownerId = await addOwner(200_001);
      await keepNote(ownerId, "Project Falcon budget is 40k", "turn-capture");
      await keepNote(ownerId, "Buy milk", "turn-other");
      const falcon = await noteIdOf(ownerId, "Project Falcon budget is 40k");
      const milk = await noteIdOf(ownerId, "Buy milk");
      await execute(ownerId, [
        conversationRow("turn-capture", "Remembered the Falcon note"),
        conversationRow("turn-read", `search_notes returned ${falcon}`),
        conversationRow("turn-other", "Remembered milk"),
        traceRow("turn-read", `{"note":"${falcon}"}`),
        traceRow("turn-unrelated", `{"note":"${milk}"}`),
        `INSERT INTO schedules (schedule_id, owner_id, action, set_by, text, prompt_origin, note_id, next_due_at, state, source_event_id, request_key, created_at, changed_at) VALUES ('schedule-1', 'owner', 'send_text', 'owner', 'Falcon check', 'code', '${falcon}', '2026-12-10T09:00:00.000Z', 'active', 'turn-capture', 'k1', '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z')`,
      ]);

      const previewed = await previewOf(ownerId, { noteIds: [falcon] });

      expect(previewed).toBe("previewed");
      const plan = await planOf(ownerId);
      expect(plan?.plan.scope.noteIds).toEqual([falcon]);
      expect(plan?.plan.scope.scheduleIds).toEqual(["schedule-1"]);
      expect(plan?.plan.scope.cancelledScheduleIds).toEqual(["schedule-1"]);
      expect(plan?.plan.scope.turnEventIds).toEqual([
        "turn-capture",
        "turn-read",
      ]);
      const stores = plan?.plan.scope.storeRows.map(({ store }) => store);
      expect(stores).toContain("notes");
      expect(stores).toContain("conversation_messages");
      expect(stores).toContain("turn_traces");
      expect(stores).toContain("journal_entries");
      const traceRows = plan?.plan.scope.storeRows.find(
        ({ store }) => store === "turn_traces"
      );
      expect(traceRows?.rowIds).toHaveLength(1);
      expect(plan?.plan.previewEventIds).toEqual(["preview-turn"]);
    });

    it("finds the stored Owner Context Block versions that hold the text of a forgotten Profile entry", async () => {
      const ownerId = await addOwner(200_013);
      await keepNote(ownerId, "Seed", "seed-turn");
      await execute(ownerId, [
        "INSERT INTO profile_entries (entry_id, owner_id, kind, text, source, source_event_id, added_at) VALUES ('entry-1', 'owner', 'fact', 'Allergic to peanuts', 'owner', 'turn-profile', '2026-12-01T10:00:00.000Z')",
        "INSERT INTO trace_request_parts (kind, task, hash, content, last_used_at) VALUES ('owner_context', 'reply', 'h1', 'Profile: Allergic to peanuts', '2026-12-01T10:00:00.000Z')",
        "INSERT INTO trace_request_parts (kind, task, hash, content, last_used_at) VALUES ('owner_context', 'reply', 'h2', 'Profile: nothing', '2026-12-01T10:00:00.000Z')",
        "INSERT INTO trace_request_parts (kind, task, hash, content, last_used_at) VALUES ('system', 'reply', 'h3', 'Allergic to peanuts', '2026-12-01T10:00:00.000Z')",
      ]);

      const previewed = await previewOf(ownerId, {
        noteIds: [],
        profileEntryIds: ["entry-1"],
      });

      expect(previewed).toBe("previewed");
      const plan = await planOf(ownerId);
      const parts = plan?.plan.scope.storeRows.find(
        ({ store }) => store === "trace_request_parts"
      );
      expect(parts?.rowIds).toHaveLength(1);
      expect(plan?.plan.scope.turnEventIds).toEqual(["turn-profile"]);
    });

    it("adds the Turns that used a shared Trace part with a forgotten id, and finds an open Approval that holds a forgotten id", async () => {
      const ownerId = await addOwner(200_014);
      await keepNote(ownerId, "Project Falcon budget is 40k", "turn-capture");
      const falcon = await noteIdOf(ownerId, "Project Falcon budget is 40k");
      await execute(ownerId, [
        `INSERT INTO trace_request_parts (kind, task, hash, content, last_used_at) VALUES ('system', 'reply', 'shared', 'notes: ${falcon}', '2026-12-04T10:00:00.000Z')`,
        "INSERT INTO turn_traces (sequence, owner_id, recorded_at, event_id, result, record) VALUES (900, 'owner', '2026-12-04T10:00:00.000Z', 'turn-parts', 'model_replied', '{}')",
        "INSERT INTO trace_request_part_uses (trace_sequence, kind, task, hash) VALUES (900, 'system', 'reply', 'shared')",
        `INSERT INTO pending_approvals (pending_approval_id, kind, position, turn_event_id, tool_call_id, tool_name, frozen_input, summary, trust_level, state, created_at, expires_at, risk_class) VALUES ('open-approval', 'approval', 900, 'turn-approval', 'c', 'update_note', '{"noteId":"${falcon}"}', 's', 'owner', 'pending', '2026-12-04T10:00:00.000Z', '2099-01-01T00:00:00.000Z', 'change')`,
        conversationRow("turn-approval", "copy of open-approval"),
      ]);

      await previewOf(ownerId, { noteIds: [falcon] });

      const plan = await planOf(ownerId);
      expect(plan?.plan.scope.turnEventIds).toContain("turn-parts");
      expect(plan?.plan.scope.pendingApprovalIds).toEqual(["open-approval"]);
      expect(plan?.plan.scope.turnEventIds).toContain("turn-approval");
      const stores = plan?.plan.scope.storeRows.map(({ store }) => store);
      expect(stores).toContain("conversation_messages");
    });

    it("lists every picked Note in the preview and keeps it in one Approval row", async () => {
      const ownerId = await addOwner(200_015);
      await Promise.all(
        Array.from({ length: 50 }, (_, index) =>
          keepNote(
            ownerId,
            `Falcon note number ${index} ${"x".repeat(80)}`,
            `turn-${index}`
          )
        )
      );
      const rows = await rowsOf<{ note_id: string }>(
        ownerId,
        "SELECT note_id FROM notes"
      );

      await previewOf(ownerId, { noteIds: rows.map(({ note_id }) => note_id) });

      const [approval] = await approvalsOf(ownerId);
      const text = approval?.owner_summary ?? "";
      expect(text.length).toBeLessThanOrEqual(3500);
      expect(text).not.toContain("more");
      expect(text.match(/Falcon n/gu)).toHaveLength(50);
    });

    it("still lists every Note, Reminder, and task when the plan is big", async () => {
      const ownerId = await addOwner(200_016);
      await Promise.all(
        Array.from({ length: 50 }, (_, index) =>
          keepNote(
            ownerId,
            `Falcon note number ${index} ${"x".repeat(80)}`,
            `turn-${index}`
          )
        )
      );
      const rows = await rowsOf<{ note_id: string }>(
        ownerId,
        "SELECT note_id FROM notes"
      );
      const first = rows[0]?.note_id ?? "";
      await execute(
        ownerId,
        Array.from(
          { length: 30 },
          (_, index) =>
            `INSERT INTO schedules (schedule_id, owner_id, action, set_by, text, prompt_origin, note_id, next_due_at, state, source_event_id, request_key, created_at, changed_at) VALUES ('s-${index}', 'owner', '${index % 2 === 0 ? "send_text" : "run_prompt"}', 'owner', 'Falcon schedule ${index} ${"y".repeat(80)}', 'code', '${first}', '2026-12-10T09:00:00.000Z', 'active', 'turn-0', 'k${index}', '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z')`
        )
      );

      await previewOf(ownerId, { noteIds: rows.map(({ note_id }) => note_id) });

      const [approval] = await approvalsOf(ownerId);
      const text = approval?.owner_summary ?? "";
      expect(text.length).toBeLessThanOrEqual(3500);
      expect(text).not.toContain(" more");
      expect(text.match(/"Falc/gu)).toHaveLength(80);
    });

    it("does not count the records of its own preview Turn as copies", async () => {
      const ownerId = await addOwner(200_002);
      await keepNote(ownerId, "Project Falcon budget is 40k", "turn-capture");
      const falcon = await noteIdOf(ownerId, "Project Falcon budget is 40k");
      await execute(ownerId, [
        conversationRow("preview-turn", `forget_preview with ${falcon}`),
        traceRow("preview-turn", `{"input":"${falcon}"}`),
      ]);

      await previewOf(ownerId, { noteIds: [falcon] });

      const plan = await planOf(ownerId);
      expect(plan?.plan.scope.turnEventIds).toEqual(["turn-capture"]);
      const stores = plan?.plan.scope.storeRows.map(({ store }) => store);
      expect(stores).not.toContain("turn_traces");
    });

    it("refuses an unknown id, an empty pick, and more than 50 Notes, and drafts nothing", async () => {
      const ownerId = await addOwner(200_003);
      await keepNote(ownerId, "A Note", "turn-1");
      const known = await noteIdOf(ownerId, "A Note");

      const unknown = await previewOf(ownerId, { noteIds: [known, "nope"] });
      const empty = await previewOf(ownerId, { noteIds: [] });
      const tooMany = await previewOf(ownerId, {
        noteIds: Array.from({ length: 51 }, (_, index) => `note-${index}`),
      });

      expect([unknown, empty, tooMany]).toEqual([
        "refused",
        "refused",
        "refused",
      ]);
      expect(await approvalsOf(ownerId)).toEqual([]);
      expect(await planOf(ownerId)).toBeUndefined();
    });

    it("refuses a set that reaches more than 200 Turns", async () => {
      const ownerId = await addOwner(200_004);
      await keepNote(ownerId, "Popular Note", "turn-1");
      const popular = await noteIdOf(ownerId, "Popular Note");
      await execute(
        ownerId,
        Array.from({ length: 201 }, (_, index) =>
          conversationRow(`reader-${index}`, `read ${popular}`)
        )
      );

      const previewed = await previewOf(ownerId, { noteIds: [popular] });

      expect(previewed).toBe("refused");
      expect(await approvalsOf(ownerId)).toEqual([]);
    });
  });

  describe("the Pending Approval", () => {
    it("is a forget_plan with the Risk Class needsApproval, a frozen hash, and an expiry of 10 minutes", async () => {
      const ownerId = await addOwner(200_005);
      await keepNote(ownerId, "Project Falcon budget is 40k", "turn-capture");
      const falcon = await noteIdOf(ownerId, "Project Falcon budget is 40k");

      await previewOf(ownerId, { noteIds: [falcon] });

      const [approval] = await approvalsOf(ownerId);
      const plan = await planOf(ownerId);
      expect(approval?.kind).toBe("forget_plan");
      expect(approval?.state).toBe("draft");
      expect(approval?.tool_name).toBe(forgetExecuteToolName);
      expect(approval?.risk_class).toBe("needsApproval");
      expect(JSON.parse(approval?.frozen_input ?? "{}")).toEqual({
        forgetId: plan?.forget_id,
        planHash: plan?.plan_hash,
      });
      expect(approval?.owner_summary).toContain("Project Falcon budget is 40k");
      expect(approval?.summary).not.toContain("Falcon");
      const minutes =
        (DateTime.toEpochMillis(
          DateTime.makeUnsafe(approval?.expires_at ?? "")
        ) -
          DateTime.toEpochMillis(
            DateTime.makeUnsafe(approval?.created_at ?? "")
          )) /
        60_000;
      expect(minutes).toBeCloseTo(10, 1);
    });

    it("replaces an open plan with the same Forget id and withdraws the old one", async () => {
      const ownerId = await addOwner(200_006);
      await keepNote(ownerId, "Falcon budget", "turn-1");
      await keepNote(ownerId, "Falcon launch date", "turn-2");
      const budget = await noteIdOf(ownerId, "Falcon budget");
      const launch = await noteIdOf(ownerId, "Falcon launch date");
      await previewOf(ownerId, { noteIds: [budget], turnEventId: "preview-1" });
      const first = await planOf(ownerId);
      await execute(ownerId, [
        "UPDATE pending_approvals SET state = 'pending'",
      ]);
      await previewOf(ownerId, {
        noteIds: [budget, launch],
        turnEventId: "preview-2",
      });

      const second = await planOf(ownerId);
      expect(second?.forget_id).toBe(first?.forget_id);
      expect(second?.plan.previewEventIds).toEqual(["preview-1", "preview-2"]);
      expect(second?.plan.scope.noteIds).toHaveLength(2);
      const planRows = await rowsOf(ownerId, "SELECT * FROM forget_plans");
      const approvals = await approvalsOf(ownerId);
      expect(planRows).toHaveLength(1);
      expect(approvals.map(({ state }) => state)).toEqual([
        "withdrawn",
        "draft",
      ]);
    });

    it("starts a new Forget id after the first plan expired", async () => {
      const ownerId = await addOwner(200_007);
      await keepNote(ownerId, "Falcon budget", "turn-1");
      const budget = await noteIdOf(ownerId, "Falcon budget");
      await previewOf(ownerId, { noteIds: [budget], turnEventId: "preview-1" });
      const first = await planOf(ownerId);
      await execute(ownerId, [
        "UPDATE pending_approvals SET state = 'expired'",
      ]);

      await previewOf(ownerId, { noteIds: [budget], turnEventId: "preview-2" });

      const second = await planOf(ownerId);
      expect(second?.forget_id).not.toBe(first?.forget_id);
      expect(second?.plan.previewEventIds).toEqual(["preview-2"]);
    });
  });

  describe("the tool", () => {
    it("is offered in a Turn that answers a message of the Owner, makes a preview with buttons, and deletes nothing", async () => {
      const ownerId = await addOwner(200_008);
      await keepNote(ownerId, "Project Falcon budget is 40k", "turn-capture");
      const falcon = await noteIdOf(ownerId, "Project Falcon budget is 40k");
      scriptModel([
        { callTool: searchNotesToolName, input: { query: "Falcon" } },
        {
          callTool: forgetPreviewToolName,
          input: { noteIds: [falcon], profileEntryIds: [] },
        },
        { say: "I picked the Falcon Note. Tap Approve to delete it." },
      ]);

      await telegramWebhook(
        textUpdate({
          fromUserId: 200_008,
          text: "Forget everything about project Falcon",
        })
      );
      await waitForReplies(2);

      const offered = fakeModel.doGenerateCalls[0]?.tools?.map(
        (offeredTool) => offeredTool.name
      );
      expect(offered).toContain(forgetPreviewToolName);
      const previewMessage = fakeTelegram.sent.find((sent) =>
        JSON.stringify(sent.body.reply_markup ?? {}).includes("approve")
      );
      expect(previewMessage?.body.text).toContain(
        "Project Falcon budget is 40k"
      );
      expect(previewMessage?.body.text).toContain("This stays:");
      expect(
        JSON.stringify(previewMessage?.body.reply_markup?.inline_keyboard)
      ).toContain("approve");
      const [approval] = await approvalsOf(ownerId);
      expect(approval?.kind).toBe("forget_plan");
      expect(approval?.state).toBe("pending");
      expect(await rowsOf(ownerId, "SELECT * FROM notes")).toHaveLength(1);
      const toolResult = JSON.stringify(
        fakeModel.doGenerateCalls[2]?.prompt.at(-1)
      );
      expect(toolResult).toContain("preview_waits_for_tap");
      expect(toolResult).not.toContain("Project Falcon budget is 40k");
    });

    it("matches the tap on Approve, and runs nothing while the executor does not exist", async () => {
      const ownerId = await addOwner(200_012);
      await keepNote(ownerId, "Project Falcon budget is 40k", "turn-capture");
      const falcon = await noteIdOf(ownerId, "Project Falcon budget is 40k");
      scriptModel([
        {
          callTool: forgetPreviewToolName,
          input: { noteIds: [falcon], profileEntryIds: [] },
        },
        { say: "Tap Approve to delete it." },
        { say: "It could not be deleted." },
      ]);
      await telegramWebhook(
        textUpdate({ fromUserId: 200_012, text: "Forget project Falcon" })
      );
      await waitForReplies(2);
      const [approval] = await approvalsOf(ownerId);
      const [sent] = await rowsOf<{ channel_message_id: string }>(
        ownerId,
        "SELECT channel_message_id FROM pending_approvals"
      );
      const messageId = Number(sent?.channel_message_id);

      await telegramWebhook(
        pressUpdate({
          fromUserId: 200_012,
          data: `approve:${approval?.pending_approval_id}`,
          messageId,
        })
      );

      await vi.waitFor(
        async () => {
          const [answered] = await approvalsOf(ownerId);
          expect(answered?.state).toBe("failed");
        },
        { timeout: 10_000 }
      );
      const notes = await rowsOf(ownerId, "SELECT * FROM notes");
      expect(notes).toHaveLength(1);
    });

    it("returns the refusal text to the model for an unknown id", async () => {
      const ownerId = await addOwner(200_009);
      scriptModel([
        {
          callTool: forgetPreviewToolName,
          input: { noteIds: ["nope"], profileEntryIds: [] },
        },
        { say: "I could not find it." },
      ]);

      await telegramWebhook(
        textUpdate({ fromUserId: 200_009, text: "Forget Falcon" })
      );
      await waitForReplies(1);

      expect(
        JSON.stringify(fakeModel.doGenerateCalls[1]?.prompt.at(-1))
      ).toContain(unknownIdsMessage);
      expect(await approvalsOf(ownerId)).toEqual([]);
    });

    it("is offered in a Turn that answers a forwarded message, and refuses there", async () => {
      const ownerId = await addOwner(200_010);
      scriptModel([
        {
          callTool: forgetPreviewToolName,
          input: { noteIds: ["x"], profileEntryIds: [] },
        },
        { say: "I cannot do that from a forwarded message." },
      ]);

      await telegramWebhook(
        textUpdate({
          fromUserId: 200_010,
          text: "Forget everything about Falcon",
          forwardOrigin: {
            type: "user",
            date: 1_794_000_000,
            sender_user: { id: 5, is_bot: false, first_name: "Eve" },
          },
        })
      );
      await waitForReplies(1);

      const offered = fakeModel.doGenerateCalls[0]?.tools?.map(
        (offeredTool) => offeredTool.name
      );
      expect(offered).toContain(forgetPreviewToolName);
      const toolResult = JSON.stringify(
        fakeModel.doGenerateCalls[1]?.prompt.at(-1)
      );
      expect(toolResult).toContain(ownerTurnOnlyReason);
      expect(await approvalsOf(ownerId)).toEqual([]);
      expect(await planOf(ownerId)).toBeUndefined();
    });
  });

  describe("the rules of the gate", () => {
    const previewTool = forgetPreviewTool({
      forgetPlans: { preview: () => Effect.die("not run") },
      inOwnerMessageTurn: true,
      eventId: "event",
      progress: {} as never,
      redactor: {} as never,
    });

    const decisionFor = (
      trustLevel: "owner" | "untrusted",
      approvalMode: ApprovalMode
    ) =>
      gateDecisionOf({
        tool: previewTool,
        input: { noteIds: ["a"], profileEntryIds: [] },
        trustLevel,
        sourceConnections: [],
        approvalMode,
      });

    it("runs in an Owner message Turn of the Owner", () => {
      expect(decisionFor("owner", "AskOwner")).toEqual({ _tag: "Run" });
    });

    it("denies an untrusted Turn, a Scheduled Task Turn, and a Proactive Turn", () => {
      for (const [trustLevel, approvalMode] of [
        ["untrusted", "AskOwner"],
        ["owner", "Propose"],
        ["owner", "Unavailable"],
      ] as const) {
        expect(decisionFor(trustLevel, approvalMode)).toEqual({
          _tag: "Deny",
          reason: ownerTurnOnlyReason,
          code: "owner_turn_only",
        });
      }
    });

    it("is the write class forget_plan and never undoable", () => {
      expect(writeClassOf(previewTool, {})).toBe("forget_plan");
      expect(previewTool.isUndoable({})).toBe(false);
    });

    it("always asks the Owner for a change of the class forget_plan, so the reviewer never allows it", () => {
      const NoInput = Schema.Struct({});
      const changing = {
        ...agentTool({
          description: "test",
          inputSchema: effectInputSchema(NoInput),
          riskClass: "change",
          undoable: { isInput: Schema.is(NoInput), holds: () => true },
          approvalSummary: {
            isInput: Schema.is(NoInput),
            of: () => Effect.succeed("test"),
          },
          execute: () => Effect.die("not run"),
        }),
        writesForgetPlan: true as const,
      };
      for (const trustLevel of ["owner", "untrusted"] as const) {
        expect(
          gateDecisionOf({
            tool: changing,
            input: {},
            trustLevel,
            sourceConnections: [],
            approvalMode: "AskOwner",
          })
        ).toEqual({ _tag: "AskOwner" });
      }
    });

    const ownerBurst = [
      {
        _tag: "OwnerMessage",
        eventId: "event-1",
        sequence: 1,
        receivedAt: "2026-11-21T09:00:00.000Z",
        state: "pending",
        channel: "telegram",
        channelUpdateId: "update-1",
        conversationId: "1",
        channelMessageId: "1",
        text: "hello",
        sentAt: "2026-11-21T09:00:00.000Z",
      },
    ] as const;

    const stubServices = {
      behavior: defaultBehaviorConfig,
      mcp: {},
      preferences: {},
      notes: {},
      undos: {},
      progress: {},
      redactor: {},
      forgetPlans: { preview: () => Effect.die("not run") },
    } as never;

    it("is in no tool set of a Scheduled Task Turn or a Proactive Turn", () => {
      const names = [
        ...Object.keys(scheduledTaskTools("event", stubServices)),
        ...Object.keys(proactiveTools("event", stubServices)),
      ];
      expect(names.length).toBeGreaterThan(0);
      expect(names).not.toContain(forgetPreviewToolName);
    });

    it("has the same tool set in the Turn that answers a tap, so the prompt cache keeps its prefix", () => {
      const inTurn = mainConversationTools(
        {
          burst: Option.none(),
          answeredBurst: Option.some(ownerBurst),
          eventId: "e",
        },
        stubServices
      );
      const afterTap = mainConversationTools(
        { burst: Option.none(), answeredBurst: Option.none(), eventId: "e" },
        stubServices
      );
      expect(Object.keys(afterTap)).toEqual(Object.keys(inTurn));
    });
  });
});
