import { runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ownerComputerStepName } from "../src/browser/owner-computer-forget-step.ts";
import { ForgetExecutor } from "../src/forget/forget-executor.ts";
import { ForgetPlans } from "../src/forget/forget-plans.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { forgetStepRetryMinutes } from "../src/forget/forget-steps.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { deviceClient } from "./device-client.ts";
import { newCode, openSocket, pair } from "./device-requests.ts";
import { runningMachineOf } from "./fake-machine.ts";
import {
  fakeForgetSteps,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  agentOf,
  conversationRow,
  everyStoreText,
  execute,
  keepNote,
  noteIdOf,
  rowsOf,
  tapApprove,
  waitForReplies,
} from "./forget-test-agent.ts";
import { messageOfTokens } from "./message-of-tokens.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";
import { forgetPlanCard } from "./trigger-forget-flow.ts";

const traceRow = (eventId: string, record: string) =>
  `INSERT INTO turn_traces (owner_id, recorded_at, event_id, result, record) VALUES ('owner', '2026-12-04T10:00:00.000Z', '${eventId}', 'model_replied', '${record}')`;

const falconText = "Project Falcon budget is 40k";

const seedFalcon = async (userId: number) => {
  const ownerId = await addOwner(userId);
  await keepNote(ownerId, falconText, "turn-capture");
  await keepNote(ownerId, "Buy milk", "turn-milk");
  await keepNote(ownerId, "Captured while reading", "turn-read");
  const falcon = await noteIdOf(ownerId, falconText);
  await execute(ownerId, [
    conversationRow("turn-capture", "Remembered the Falcon budget"),
    conversationRow("turn-read", `notes returned ${falcon}`),
    conversationRow("turn-milk", "Remembered milk"),
    conversationRow("turn-old", "An old summary of Falcon", "summary"),
    traceRow("turn-read", `{"note":"${falcon}","text":"${falconText}"}`),
    traceRow("turn-two-runs", `{"note":"${falcon}"}`),
    traceRow("turn-two-runs", '{"text":"no forgotten text"}'),
    `INSERT INTO feedback (feedback_id, sent_at, words, event_ids) VALUES ('feedback-2', '2026-12-04T10:00:00.000Z', 'Too slow', '["turn-two-runs"]')`,
    `INSERT INTO feedback (feedback_id, sent_at, words, event_ids) VALUES ('feedback-1', '2026-12-04T10:00:00.000Z', 'Wrong: ${falconText}', '["turn-read"]')`,
    "INSERT INTO trace_request_part_uses (trace_sequence, kind, task, hash) SELECT sequence, 'system', 'reply', 'h-use' FROM turn_traces WHERE event_id = 'turn-read'",
    "INSERT INTO profile_entries (entry_id, owner_id, kind, text, source, source_event_id, added_at) VALUES ('entry-1', 'owner', 'fact', 'Allergic to peanuts', 'owner', 'turn-profile', '2026-12-01T10:00:00.000Z')",
    `INSERT INTO schedules (schedule_id, owner_id, action, set_by, text, prompt_origin, note_id, next_due_at, state, source_event_id, request_key, created_at, changed_at) VALUES ('schedule-1', 'owner', 'send_text', 'owner', 'Falcon check', 'code', '${falcon}', '2099-12-10T09:00:00.000Z', 'active', 'turn-capture', 'k1', '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z')`,
    `INSERT INTO schedules (schedule_id, owner_id, action, set_by, text, prompt_origin, note_id, next_due_at, state, source_event_id, request_key, created_at, changed_at) VALUES ('schedule-text', 'owner', 'send_text', 'owner', 'Ask about ${falcon}', 'code', NULL, '2099-12-11T09:00:00.000Z', 'active', 'turn-milk', 'k2', '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z')`,
    "INSERT INTO mcp_read_ids (catalog_id, result_id, event_id) VALUES ('notion', 'old-page', NULL), ('notion', 'new-page', 'turn-read')",
    `INSERT INTO display_transcript_items (item_id, kind, channel, channel_message_id, text, event_id, recorded_at) VALUES ('item-falcon-id', 'BillyText', 'app', 'item-falcon-id', 'Saved as ${falcon}', NULL, '2026-12-01T10:00:00.000Z')`,
    "INSERT INTO trace_request_parts (kind, task, hash, content, last_used_at) VALUES ('owner_context', 'reply', 'oc1', 'Profile: - entry-1 (fact, source owner): Allergic to peanuts', '2026-12-01T10:00:00.000Z')",
  ]);
  return { ownerId, falcon };
};

const previewWithLaterSteps =
  (
    laterSteps: readonly { readonly say: string }[],
    ownerMessage = "Forget project Falcon"
  ) =>
  async (userId: number, ownerId: string, falcon: string) => {
    const sentBefore = fakeTelegram.sent.length;
    scriptModel([
      {
        callTool: forgetPreviewToolName,
        input: { noteIds: [falcon], profileEntryIds: ["entry-1"] },
      },
      { say: "Tap Approve to delete it." },
      ...laterSteps,
    ]);
    await telegramWebhook(
      textUpdate({ fromUserId: userId, text: ownerMessage })
    );
    await waitForReplies(sentBefore + 2);
    const approval = await forgetPlanCard(ownerId);
    return {
      pendingApprovalId: approval.pending_approval_id,
      messageId: Number(approval.channel_message_id),
    };
  };

const previewAndGetApproval = previewWithLaterSteps([]);

const chatBelowTheCompactionLimit = async (userId: number) => {
  scriptModel([{ say: "First answer" }, { say: "Second answer" }]);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: messageOfTokens("first", 14_000) })
  );
  await waitForReplies(1);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: messageOfTokens("second", 14_000) })
  );
  await waitForReplies(2);
};

const waitForCompaction = (ownerId: string) =>
  vi.waitFor(
    async () => {
      expect(
        await rowsOf(
          ownerId,
          "SELECT * FROM conversation_messages WHERE kind = 'summary' AND event_id GLOB 'compaction-*'"
        )
      ).toHaveLength(1);
    },
    { timeout: 10_000 }
  );

beforeEach(() => {
  resetFakes();
});

afterEach(() => {
  resetFakes();
});

describe("the Forget executor", () => {
  it("deletes all with one tap when a Compaction wrote a Summary that names a forgotten id after the preview", async () => {
    const { ownerId, falcon } = await seedFalcon(300_009);
    await chatBelowTheCompactionLimit(300_009);
    const approval = await previewWithLaterSteps(
      [{ say: `The Owner asked to forget the Note ${falcon}.` }],
      messageOfTokens("Forget project Falcon", 3000)
    )(300_009, ownerId, falcon);
    await waitForCompaction(ownerId);

    await tapApprove(300_009, approval);
    await waitForReplies(5);

    const storedTexts = await everyStoreText(ownerId);
    expect(storedTexts.join("\n")).not.toContain(falcon);
    expect(
      await rowsOf(
        ownerId,
        "SELECT * FROM pending_approvals WHERE kind = 'forget_plan' AND state = 'pending'"
      )
    ).toHaveLength(0);
    expect(
      await rowsOf(
        ownerId,
        "SELECT * FROM journal_entries WHERE kind = 'Forgotten'"
      )
    ).toHaveLength(1);
  }, 20_000);

  it("raises the transcript revision when it deletes Display transcript items, tells each open socket, and gives it to a Device that connects later", async () => {
    const { ownerId, falcon } = await seedFalcon(300_017);
    const approval = await previewAndGetApproval(300_017, ownerId, falcon);
    const app = await deviceClient(ownerId);
    const before = await app.read({ _tag: "ReadNewest" });
    expect(before.items.map(({ itemId }) => itemId)).toContain(
      "item-falcon-id"
    );

    await tapApprove(300_017, approval);
    await waitForReplies(3);

    const [forgotten] = await rowsOf<{ forget_id: string }>(
      ownerId,
      "SELECT json_extract(record, '$.forgetId') AS forget_id FROM journal_entries WHERE kind = 'Forgotten'"
    );
    const transcriptRevision = forgotten?.forget_id;
    expect(transcriptRevision).toBeDefined();
    await vi.waitFor(() => {
      expect(app.frames).toContainEqual({
        _tag: "TranscriptChanged",
        transcriptRevision,
      });
    });
    const after = await app.read({ _tag: "ReadNewest" });
    expect(after.items.map(({ itemId }) => itemId)).not.toContain(
      "item-falcon-id"
    );
    const offline = await openSocket(await pair(await newCode(ownerId)));
    expect(await offline.connected).toMatchObject({
      _tag: "Connected",
      transcriptRevision,
    });
    app.socket.close();
    offline.socket.close();
  }, 20_000);

  it("leaves no store with a forgotten id or its text, writes the Tombstone, and answers with a reply that names what stays", async () => {
    const { ownerId, falcon } = await seedFalcon(300_001);
    await execute(ownerId, [
      `INSERT INTO forget_plans (forget_id, pending_approval_id, plan_hash, plan, created_at) VALUES ('rejected-forget', 'rejected-approval', 'old-hash', '{"scope":{"noteIds":["${falcon}"]}}', '2026-12-01T10:00:00.000Z')`,
      `INSERT INTO pending_approvals (pending_approval_id, kind, position, turn_event_id, tool_call_id, tool_name, frozen_input, summary, trust_level, state, created_at, expires_at, call_class, owner_summary) VALUES ('rejected-approval', 'forget_plan', 903, 'old-preview-turn', 'c4', 'forget_execute', '{"forgetId":"rejected-forget","planHash":"old-hash"}', 'Forget 1 Note', 'owner', 'withdrawn', '2026-12-01T10:00:00.000Z', '2026-12-01T10:10:00.000Z', 'AlwaysAsk', 'I will delete: Project Falcon budget is 40k')`,
      `INSERT INTO pending_approvals (pending_approval_id, kind, position, turn_event_id, tool_call_id, tool_name, frozen_input, summary, trust_level, state, created_at, expires_at, call_class, result) VALUES ('done-approval', 'approval', 904, 'turn-done', 'c5', 'notes', '{"op":"change","noteId":"other"}', 'Update a note', 'owner', 'approved', '2026-12-01T10:00:00.000Z', '2099-01-01T00:00:00.000Z', 'Undoable', '{"updated":"${falcon}"}')`,
      traceRow("turn-block", '{"step":"weather"}'),
      "INSERT INTO trace_request_part_uses (trace_sequence, kind, task, hash) SELECT sequence, 'owner_context', 'reply', 'oc1' FROM turn_traces WHERE event_id = 'turn-block'",
      conversationRow("turn-block", "Talked about the weather"),
    ]);
    const approval = await previewAndGetApproval(300_001, ownerId, falcon);

    const usesBefore = await rowsOf<{ total: number }>(
      ownerId,
      "SELECT count(*) AS total FROM trace_request_part_uses"
    );

    await tapApprove(300_001, approval);
    await waitForReplies(3);
    expect(fakeModel.doGenerateCalls).toHaveLength(2);
    const usesAfter = await rowsOf<{ total: number }>(
      ownerId,
      "SELECT count(*) AS total FROM trace_request_part_uses"
    );
    const [session] = await rowsOf<{ history_break: string | null }>(
      ownerId,
      "SELECT history_break FROM prefix_cache_sessions WHERE task = 'reply'"
    );
    expect(session?.history_break).toBe("stub_in_turn_before");

    const storedTexts = await everyStoreText(ownerId);
    const stored = storedTexts.join("\n");
    expect(stored).not.toContain(falcon);
    expect(stored).not.toContain("Falcon");
    expect(stored).not.toContain("peanuts");
    expect(stored).not.toContain("schedule-1");
    expect(stored).not.toContain("entry-1");
    expect(await rowsOf(ownerId, "SELECT * FROM notes")).toHaveLength(2);
    scriptModel([
      { callTool: notesToolName, input: { op: "search", query: "Falcon" } },
      { say: "I do not know." },
    ]);
    await telegramWebhook(
      textUpdate({ fromUserId: 300_001, text: "What was the Falcon budget?" })
    );
    await waitForReplies(4);
    const searchResult = JSON.stringify(
      fakeModel.doGenerateCalls.at(-1)?.prompt.at(-1)
    );
    expect(searchResult).toContain('"notes":[]');
    expect(searchResult).not.toContain(falconText);
    const [indexed] = await rowsOf<{ total: number }>(
      ownerId,
      "SELECT count(*) AS total FROM notes_fts_data WHERE instr(lower(CAST(block AS TEXT)), 'falcon') > 0"
    );
    expect(indexed?.total).toBe(0);
    expect(await rowsOf(ownerId, "SELECT * FROM forget_guard")).toHaveLength(0);
    expect(await rowsOf(ownerId, "SELECT * FROM forget_plans")).toHaveLength(0);
    expect(await rowsOf(ownerId, "SELECT * FROM schedules")).toHaveLength(0);
    expect(
      await rowsOf(
        ownerId,
        "SELECT * FROM conversation_messages WHERE kind = 'summary'"
      )
    ).toHaveLength(0);
    expect(await rowsOf(ownerId, "SELECT * FROM mcp_read_ids")).toHaveLength(0);
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id FROM turn_traces WHERE event_id = 'turn-block'"
      )
    ).toHaveLength(1);
    expect(
      await rowsOf(
        ownerId,
        "SELECT message FROM conversation_messages WHERE event_id = 'turn-block' AND instr(message, 'Talked about the weather') > 0"
      )
    ).toHaveLength(1);
    expect(
      await rowsOf(
        ownerId,
        "SELECT content, removed_by_forget FROM trace_request_parts WHERE hash = 'oc1'"
      )
    ).toEqual([{ content: "Forgotten", removed_by_forget: 1 }]);
    const tombstones = await rowsOf<{ record: string }>(
      ownerId,
      "SELECT record FROM journal_entries WHERE kind = 'Forgotten'"
    );
    expect(tombstones).toHaveLength(1);
    const [first] = tombstones;
    const tombstone = JSON.parse(first?.record ?? "{}");
    expect(tombstone.noteIds).toEqual([falcon]);
    expect(tombstone.profileEntryIds).toEqual(["entry-1"]);
    expect(tombstone.scheduleIds).toEqual(["schedule-1", "schedule-text"]);
    expect(tombstone.openSteps).toEqual([ownerComputerStepName]);
    expect(await rowsOf(ownerId, "SELECT * FROM forget_runs")).toEqual([]);
    const counted = (store: string) =>
      tombstone.storeCounts
        .filter((count: { store: string }) => count.store === store)
        .reduce(
          (total: number, count: { rows: number }) => total + count.rows,
          0
        );
    expect(counted("conversation_messages")).toBeGreaterThanOrEqual(2);
    expect(counted("mcp_read_ids")).toBe(2);
    expect(counted("forget_plans")).toBe(2);
    expect(counted("feedback")).toBe(2);
    expect(counted("trace_request_part_uses")).toBe(
      (usesBefore[0]?.total ?? 0) - (usesAfter[0]?.total ?? 0)
    );

    const reply = fakeTelegram.sent[2]?.body.text ?? "";
    expect(reply).toContain("I deleted 1 Note and 1 Profile entry");
    expect(reply).toContain("This stays:");
    expect(reply).toContain("Telegram chat");
    expect(reply).toContain("connected service");
    expect(reply).toContain("Logs of the model provider");
    expect(reply).toContain("Copies that hold no id");
    expect(reply).not.toContain("everything");
    const receipts = await rowsOf<{ message: string }>(
      ownerId,
      "SELECT message FROM conversation_messages WHERE kind = 'receipt'"
    );
    expect(receipts.map(({ message }) => message).join("")).toContain(
      "I deleted 1 Note"
    );
  });

  it("refuses with a new preview when the scope grew after the preview", async () => {
    const { ownerId, falcon } = await seedFalcon(300_002);
    const approval = await previewWithLaterSteps([
      { say: "The set grew, a new preview waits." },
    ])(300_002, ownerId, falcon);
    await execute(ownerId, [
      conversationRow("turn-later", `the Owner read ${falcon} again`),
    ]);

    await tapApprove(300_002, approval);
    await waitForReplies(4);
    await forgetPlanCard(ownerId);

    expect(await rowsOf(ownerId, "SELECT * FROM notes")).toHaveLength(3);
    expect(
      await rowsOf(
        ownerId,
        "SELECT * FROM journal_entries WHERE kind = 'Forgotten'"
      )
    ).toHaveLength(0);
    const approvals = await rowsOf<{ state: string; kind: string }>(
      ownerId,
      "SELECT state, kind FROM pending_approvals ORDER BY position"
    );
    expect(approvals.map(({ kind }) => kind)).toEqual([
      "forget_plan",
      "forget_plan",
    ]);
    expect(approvals.at(-1)?.state).toBe("pending");
    const plans = await rowsOf<{ plan: string }>(
      ownerId,
      "SELECT plan FROM forget_plans"
    );
    expect(plans).toHaveLength(1);
    expect(plans[0]?.plan).toContain("turn-later");
    const replyTools = fakeModel.doGenerateCalls
      .at(-1)
      ?.tools?.map((offered) => offered.name);
    expect(replyTools).toContain("forget_preview");
    expect(replyTools).not.toContain("forget_execute");
  });

  it("cancels an open Approval that holds a forgotten id", async () => {
    const { ownerId, falcon } = await seedFalcon(300_003);
    await execute(ownerId, [
      `INSERT INTO pending_approvals (pending_approval_id, kind, position, turn_event_id, tool_call_id, tool_name, frozen_input, summary, trust_level, state, created_at, expires_at, call_class, owner_details, grant_target) VALUES ('open-approval', 'approval', 900, 'turn-approval', 'c', 'notes', '{"op":"change","noteId":"${falcon}","text":"Falcon secret"}', 'Update Falcon', 'owner', 'pending', '2026-12-04T10:00:00.000Z', '2099-01-01T00:00:00.000Z', 'Undoable', 'Details: Falcon secret', 'falcon@example.com')`,
      conversationRow("turn-approval", "Falcon update asked"),
      `INSERT INTO pending_approvals (pending_approval_id, kind, position, turn_event_id, tool_call_id, trust_level, state, created_at, expires_at, proposal) VALUES ('open-proposal', 'choice_proposal', 902, 'turn-unrelated-proposal', 'c3', 'owner', 'pending', '2026-12-04T10:00:00.000Z', '2099-01-01T00:00:00.000Z', '{"choices":[{"name":"Update","actions":[{"toolName":"notes","summary":"s","quick":false,"frozenInput":{"op":"change","noteId":"${falcon}"}}]}]}')`,
      `INSERT INTO pending_approvals (pending_approval_id, kind, position, turn_event_id, tool_call_id, tool_name, frozen_input, summary, trust_level, state, created_at, expires_at, call_class, server_question) VALUES ('open-question', 'server_question', 901, 'turn-approval', 'c2', 'notion_update', '{"noteId":"${falcon}"}', 'Which Falcon page', 'owner', 'pending', '2026-12-04T10:00:00.000Z', '2099-01-01T00:00:00.000Z', 'Undoable', '{"catalogId":"notion","tool":"update","serviceName":"Notion","form":{"inputKey":"k","message":"Pick ${falcon}","field":"f","choices":[{"value":"${falcon}","label":"Falcon"}]},"sentArguments":{},"round":0}')`,
    ]);
    const approval = await previewAndGetApproval(300_003, ownerId, falcon);

    await tapApprove(300_003, approval);
    await waitForReplies(3);

    const [open] = await rowsOf<{
      state: string;
      frozen_input: string;
      summary: string;
      owner_details: string;
      grant_target: string | null;
    }>(
      ownerId,
      "SELECT state, frozen_input, summary, owner_details, grant_target FROM pending_approvals WHERE pending_approval_id = 'open-approval'"
    );
    expect(open?.state).toBe("withdrawn");
    expect(open?.frozen_input).toBe("{}");
    expect(open?.summary).toBe("Forgotten");
    expect(open?.owner_details).toBe("Forgotten");
    expect(open?.grant_target).toBeNull();
    const [question] = await rowsOf<{ server_question: string }>(
      ownerId,
      "SELECT server_question FROM pending_approvals WHERE pending_approval_id = 'open-question'"
    );
    expect(question?.server_question).not.toContain(falcon);
    expect(question?.server_question).not.toContain("Falcon");
    const [proposal] = await rowsOf<{ state: string; proposal: string }>(
      ownerId,
      "SELECT state, proposal FROM pending_approvals WHERE pending_approval_id = 'open-proposal'"
    );
    expect(proposal?.state).toBe("withdrawn");
    expect(proposal?.proposal).not.toContain(falcon);
  }, 20_000);

  it("cancels a pending message that holds a forgotten id, so it keeps no text", async () => {
    const { ownerId, falcon } = await seedFalcon(300_006);
    await execute(ownerId, [
      `INSERT INTO inbox_events (event_id, kind, channel, channel_update_id, conversation_id, channel_message_id, text, sent_at, received_at, state) VALUES ('late-message', 'OwnerMessage', 'telegram', 'u-late', '300006', 'm-late', 'also forget ${falcon}', '2026-12-04T10:00:00.000Z', '2026-12-04T10:00:00.000Z', 'pending')`,
      `INSERT INTO turn_progress (event_id, message, recorded_at) VALUES ('late-message', '{"role":"assistant","content":"Read ${falcon}"}', '2026-12-04T10:00:00.000Z')`,
    ]);

    const result = await runInDurableObject(
      await agentOf(ownerId),
      (instance) =>
        instance.runtime.runPromise(
          Effect.gen(function* forgetDirectly() {
            const plans = yield* ForgetPlans;
            const executor = yield* ForgetExecutor;
            const previewed = yield* plans.preview({
              noteIds: [falcon],
              profileEntryIds: [],
              contactDetailNames: [],
              routineIds: [],
              fileIds: [],
              triggerIds: [],
              goalPlanIds: [],
              turnEventId: "preview-turn",
              toolCallId: "call-forget",
              trustLevel: "owner",
            });
            const planRows = yield* Effect.promise(() =>
              rowsOf<{ plan_hash: string }>(
                ownerId,
                "SELECT plan_hash FROM forget_plans"
              )
            );
            return yield* executor.execute({
              forgetId: previewed.forgetId,
              planHash: planRows[0]?.plan_hash ?? "",
              pressEventId: "press-event",
              toolCallId: "call-forget",
            });
          })
        )
    );

    expect(result.status).toBe("forgotten");
    const [late] = await rowsOf<{ state: string; text: string }>(
      ownerId,
      "SELECT state, text FROM inbox_events WHERE event_id = 'late-message'"
    );
    expect(late).toEqual({ state: "done", text: "Forgotten" });
    expect(
      await rowsOf(
        ownerId,
        "SELECT * FROM turn_progress WHERE event_id = 'late-message'"
      )
    ).toEqual([]);
  });

  it("redacts a Journal Entry with a fixed text and keeps its kind, ids, and times", async () => {
    const { ownerId, falcon } = await seedFalcon(300_004);
    await execute(ownerId, [
      `INSERT INTO journal_entries (owner_id, recorded_at, kind, event_id, record) VALUES ('owner', '2026-12-01T10:00:00.000Z', 'ReplyPlanned', 'turn-read', '{"_tag":"ReplyPlanned","eventId":"turn-read","text":"Your Falcon budget is 40k"}')`,
    ]);
    const approval = await previewAndGetApproval(300_004, ownerId, falcon);

    await tapApprove(300_004, approval);
    await waitForReplies(3);

    const [entry] = await rowsOf<{
      kind: string;
      event_id: string;
      recorded_at: string;
      record: string;
    }>(
      ownerId,
      "SELECT kind, event_id, recorded_at, record FROM journal_entries WHERE kind = 'ReplyPlanned' AND event_id = 'turn-read'"
    );
    expect(entry?.recorded_at).toBe("2026-12-01T10:00:00.000Z");
    expect(JSON.parse(entry?.record ?? "{}")).toEqual({
      _tag: "ReplyPlanned",
      eventId: "turn-read",
      text: "Forgotten",
    });
  });

  it("keeps a step outside the Personal Agent open, tells the Owner, and closes it with ForgetStepDone after a retry", async () => {
    const { ownerId, falcon } = await seedFalcon(300_005);
    let attempts = 0;
    fakeForgetSteps.push({
      name: "directory-copy",
      run: () =>
        Effect.suspend(() => {
          attempts += 1;
          return attempts === 1 ? Effect.fail("not yet") : Effect.void;
        }),
    });
    const approval = await previewAndGetApproval(300_005, ownerId, falcon);

    await tapApprove(300_005, approval);
    await waitForReplies(3);

    expect(fakeTelegram.sent.at(-1)?.body.text).toContain("directory-copy");
    expect(await rowsOf(ownerId, "SELECT * FROM forget_runs")).toHaveLength(1);
    await runInDurableObject(await agentOf(ownerId), async (instance) => {
      await instance.fireDueSchedules();
    });
    expect(await rowsOf(ownerId, "SELECT * FROM forget_runs")).toHaveLength(0);
    const done = await rowsOf<{ record: string }>(
      ownerId,
      "SELECT record FROM journal_entries WHERE kind = 'ForgetStepDone' AND json_extract(record, '$.step') = 'directory-copy'"
    );
    expect(done).toHaveLength(1);
    expect(forgetStepRetryMinutes).toBeGreaterThan(0);
  }, 20_000);

  it("destroys the Owner Computer of the Owner and no other one, and tries again while it does not stop", async () => {
    const { ownerId, falcon } = await seedFalcon(300_010);
    const machine = runningMachineOf(ownerId);
    const otherMachine = runningMachineOf("another-owner");
    machine.stops = false;
    const approval = await previewAndGetApproval(300_010, ownerId, falcon);

    await tapApprove(300_010, approval);
    await waitForReplies(3);

    expect(fakeTelegram.sent.at(-1)?.body.text).toContain(
      ownerComputerStepName
    );
    expect(await rowsOf(ownerId, "SELECT * FROM forget_runs")).toHaveLength(1);

    machine.stops = true;
    await runInDurableObject(await agentOf(ownerId), async (instance) => {
      await instance.fireDueSchedules();
    });
    expect(await rowsOf(ownerId, "SELECT * FROM forget_runs")).toHaveLength(0);
    expect(machine.running).toBe(false);
    expect(otherMachine.running).toBe(true);
  }, 20_000);
});
