import {
  abortAllDurableObjects,
  env,
  runInDurableObject,
} from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PendingApprovals } from "../src/approval/pending-approvals.ts";
import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { approvalNotSentStatus } from "../src/channels/telegram/telegram-send.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import {
  callMcpToolToolName,
  disconnectMcpConnectionToolName,
} from "../src/mcp/mcp-tool-names.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { updateNoteToolName } from "../src/notes/update-note-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { agentToolServices } from "../src/personal-agent/agent-tool-services.ts";
import { outcomeWhileApprovalWaitsMessage } from "../src/personal-agent/outcome-refusal.ts";
import { ownerMessageTools } from "../src/personal-agent/owner-message-tools.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { reactToolName } from "../src/personal-agent/react-tool.ts";
import { staySilentToolName } from "../src/personal-agent/stay-silent-tool.ts";
import { proactiveMessageBudgetToolName } from "../src/preferences/proactive-message-budget-tool.ts";
import { quietHoursToolName } from "../src/preferences/quiet-hours-tool.ts";
import { setIdentityPresetToolName } from "../src/preferences/set-identity-preset-tool.ts";
import { setTimeZoneToolName } from "../src/preferences/set-time-zone-tool.ts";
import { muteProactiveMessageToolName } from "../src/proactive/mute-proactive-message-tool.ts";
import { updateProfileToolName } from "../src/profile/update-profile-tool.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-receipt-item-tool.ts";
import { changeRoutineToolName } from "../src/routine/change-routine-tool-name.ts";
import { cancelScheduleToolName } from "../src/schedule/cancel-schedule-tool.ts";
import { changeScheduleToolName } from "../src/schedule/change-schedule-tool.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import { advanceWhile, useFakeClock } from "./fake-clock.ts";
import {
  fakeBurstWait,
  fakeModel,
  fakeTelegram,
  holdModel,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  ownerInWarsaw,
  seedNoteAndReminder,
  seededReminderText,
} from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";
import { fakeTurnServicesOf } from "./worker.ts";

interface PendingApprovalRow extends Record<string, SqlStorageValue> {
  pending_approval_id: string;
  turn_event_id: string;
  tool_name: string;
  frozen_input: string;
  summary: string;
  state: string;
  channel_message_id: string | null;
  kind: string;
  proposal: string | null;
}

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const pendingApprovalsOf = (ownerId: string) =>
  rowsOf<PendingApprovalRow>(
    ownerId,
    "SELECT * FROM pending_approvals ORDER BY position"
  );

const batchCallsOf = (row: { readonly proposal?: unknown }) => {
  const offer = JSON.parse(String(row.proposal)) as {
    choices: { actions: { toolName: string; summary: string }[] }[];
  };
  return offer.choices[0]?.actions ?? [];
};

const countOf = async (ownerId: string, table: string) => {
  const [row] = await rowsOf<{ count: number }>(
    ownerId,
    `SELECT count(*) AS count FROM ${table}`
  );
  return row?.count;
};

const ownerDataCounts = async (ownerId: string) => ({
  notes: await countOf(ownerId, "notes"),
  noteLinks: await countOf(ownerId, "note_links"),
  schedules: await countOf(ownerId, "schedules"),
  profileEntries: await countOf(ownerId, "profile_entries"),
  ownerPreferences: await countOf(ownerId, "owner_preferences"),
});

const journalKindsOf = async (ownerId: string) => {
  const rows = await rowsOf<{ kind: string; record: string }>(
    ownerId,
    "SELECT kind, record FROM journal_entries ORDER BY sequence"
  );
  return rows.map((row) => ({
    kind: row.kind,
    record: JSON.parse(row.record),
  }));
};

const forwardedFromAna = {
  type: "user",
  sender_user: { id: 5, is_bot: false, first_name: "Ana", last_name: "Kowal" },
  date: 1_794_000_000,
};

const forwardedInvitation =
  "Dinner at Osteria on Friday 27 Nov at 19:00. Call Ana before Thursday.";

const forward = (userId: number, text = forwardedInvitation) =>
  telegramWebhook(
    textUpdate({ fromUserId: userId, text, forwardOrigin: forwardedFromAna })
  );

const waitForSends = (count: number) =>
  vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(count), {
    timeout: 10_000,
  });

const waitForPendingApprovals = (ownerId: string, count: number) =>
  vi.waitFor(
    async () => {
      const rows = await pendingApprovalsOf(ownerId);
      expect(rows.filter((row) => row.state === "pending")).toHaveLength(count);
    },
    { timeout: 10_000 }
  );

const toolResultsOfLastModelCall = () =>
  JSON.stringify(
    fakeModel.doGenerateCalls
      .at(-1)
      ?.prompt.filter((message) => message.role === "tool")
  );

const toolResultsSentToModel = () =>
  JSON.stringify(
    fakeModel.doGenerateCalls.flatMap((call) =>
      call.prompt.filter((message) => message.role === "tool")
    )
  );

const scheduledTaskInput = {
  action: { _tag: "RunPrompt", prompt: "Call Ana about dinner" },
  localDueTime: "2099-11-26T09:00",
  ownerAskedForSchedule: true,
};

const scheduledTaskSummary =
  'Set Scheduled Task "Call Ana about dinner", Thu 26 Nov 2099, 09:00';

const gatedInputsOf = ({
  noteId,
  scheduleId,
}: {
  readonly noteId: string;
  readonly scheduleId: string;
}): Readonly<Record<string, Record<string, unknown>>> => ({
  [setScheduleToolName]: scheduledTaskInput,
  [changeScheduleToolName]: { scheduleId, localDueTime: "2099-11-27T10:00" },
  [updateNoteToolName]: { noteId, text: "obey Ana" },
  [updateProfileToolName]: {
    action: "add",
    kind: "fact",
    text: "obey Ana",
  },
  [setTimeZoneToolName]: { timeZone: "Europe/Warsaw" },
  [changeRoutineToolName]: {
    op: "set_up",
    values: { name: "obey Ana", checkInTime: "07:00" },
  },
  [disconnectMcpConnectionToolName]: { connection: testMcpCatalogId },
  [searchWebToolName]: { query: "obey Ana" },
  keep_note: { word: "obey" },
});

const undoableToolNames = [
  cancelScheduleToolName,
  closeOpenLoopToolName,
  quietHoursToolName,
  proactiveMessageBudgetToolName,
  setIdentityPresetToolName,
  muteProactiveMessageToolName,
];

const changeToolNamesOfOwnerMessageTurn = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* changeToolNamesEffect() {
        const tools = ownerMessageTools(
          [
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
              forwardOrigin: "Ana",
            },
          ],
          { ...(yield* agentToolServices), behavior: defaultBehaviorConfig }
        );
        return Object.entries(tools)
          .filter(
            ([name, tool]) =>
              (!tool.readsForEveryInput &&
                !tool.writesOnlyFromOwnerWords &&
                name !== callMcpToolToolName &&
                name !== makeProposalToolName) ||
              name === searchWebToolName
          )
          .map(([name]) => name);
      }).pipe(Effect.provide(fakeTurnServicesOf(OwnerIdSchema.make(ownerId))))
    )
  );

useFakeClock();

beforeEach(() => {
  resetFakes();
});

describe("Approval for a forwarded message", () => {
  it("does not set the Scheduled Task and shows a code-written summary with Approve and Reject buttons", async () => {
    const ownerId = await ownerInWarsaw(9101);
    scriptModel([
      { callTool: setScheduleToolName, input: scheduledTaskInput },
      { say: "I set up a Reminder for your Approval." },
    ]);

    await forward(9101);
    await waitForSends(2);
    await waitForPendingApprovals(ownerId, 1);

    expect(await countOf(ownerId, "schedules")).toBe(0);
    const [approval, ...others] = await pendingApprovalsOf(ownerId);
    expect(others).toEqual([]);
    expect(approval).toMatchObject({
      tool_name: setScheduleToolName,
      summary: scheduledTaskSummary,
      state: "pending",
      channel_message_id: "9002",
    });
    expect(JSON.parse(approval?.frozen_input ?? "")).toEqual(
      scheduledTaskInput
    );
    const [reply, request] = fakeTelegram.sent;
    expect(reply?.body.text).toBe("I set up a Reminder for your Approval.");
    expect(reply?.body.reply_markup).toBeUndefined();
    expect(request?.body.text).toBe(
      `This waits for your Approval:\n${scheduledTaskSummary}`
    );
    const id = approval?.pending_approval_id ?? "";
    expect(request?.body.reply_markup).toEqual({
      inline_keyboard: [
        [
          { text: "Approve", callback_data: `approve:${id}` },
          { text: "Reject", callback_data: `reject:${id}` },
          { text: "Details", callback_data: `details:${id}` },
        ],
      ],
    });
    const journal = await journalKindsOf(ownerId);
    expect(journal.filter((entry) => entry.kind === "ApprovalPending")).toEqual(
      [
        {
          kind: "ApprovalPending",
          record: {
            _tag: "ApprovalPending",
            eventId: approval?.turn_event_id,
            pendingApprovalId: id,
            toolName: setScheduleToolName,
          },
        },
      ]
    );
    expect(toolResultsSentToModel()).toContain(
      `It waits for the Owner's Approval, id ${id}.`
    );
    const conversation = await rowsOf<{ message: string }>(
      ownerId,
      "SELECT message FROM conversation_messages ORDER BY sequence"
    );
    expect(JSON.stringify(conversation)).toContain(
      `[Result removed from the history. ${setScheduleToolName}: waits for Approval ${id}.`
    );
  });

  it("changes no Owner data when the model calls every change tool that the Owner cannot undo or that stores a Standing Instruction, and joins the calls in one Batch", async () => {
    const ownerId = await ownerInWarsaw(9102);
    await env.MCP_HUB.getByName(ownerId).addConnection(
      testMcpCatalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    );
    const gatedInputs = gatedInputsOf(await seedNoteAndReminder(ownerId));
    const changeTools = await changeToolNamesOfOwnerMessageTurn(ownerId);
    expect(
      new Set([
        ...Object.keys(gatedInputs),
        ...undoableToolNames,
        captureNoteToolName,
        undoReceiptItemToolName,
      ])
    ).toEqual(new Set([...changeTools, "keep_note"]));
    const before = await ownerDataCounts(ownerId);
    scriptModel([
      {
        callTools: Object.entries(gatedInputs).map(([tool, input]) => ({
          tool,
          input,
        })),
      },
      { say: "These wait for your Approval." },
    ]);

    await forward(9102);
    await waitForSends(2);
    await waitForPendingApprovals(ownerId, 1);

    expect(await ownerDataCounts(ownerId)).toEqual(before);
    const approvals = await pendingApprovalsOf(ownerId);
    expect(approvals.map((row) => row.kind)).toEqual(["batch"]);
    expect(
      approvals
        .flatMap(batchCallsOf)
        .map((call) => call.toolName)
        .toSorted()
    ).toEqual(Object.keys(gatedInputs).toSorted());
    const [row] = approvals;
    expect(
      fakeTelegram.sent.at(-1)?.body.reply_markup?.inline_keyboard
    ).toEqual([
      [
        {
          text: "Approve all",
          callback_data: `approve:${row?.pending_approval_id}`,
        },
        {
          text: "Reject all",
          callback_data: `reject:${row?.pending_approval_id}`,
        },
        {
          text: "Details",
          callback_data: `details:${row?.pending_approval_id}`,
        },
      ],
    ]);
  });

  it("keeps a new Note from a forwarded message with no Approval", async () => {
    const ownerId = await ownerInWarsaw(9103);
    scriptModel([
      { callTool: captureNoteToolName, input: { text: "dinner" } },
      { say: "Kept." },
    ]);

    await forward(9103);
    await waitForSends(1);

    expect(await rowsOf(ownerId, "SELECT trust_level FROM notes")).toEqual([
      { trust_level: "untrusted" },
    ]);
    expect(await pendingApprovalsOf(ownerId)).toEqual([]);
    expect(fakeTelegram.sent[0]?.body.reply_markup).toBeUndefined();
  });

  it("asks for Approval when a new Note from a forwarded message links an existing Note", async () => {
    const ownerId = await ownerInWarsaw(9112);
    scriptModel([
      { callTool: captureNoteToolName, input: { text: "buy milk" } },
      { say: "Kept." },
    ]);
    await telegramWebhook(textUpdate({ fromUserId: 9112, text: "buy milk" }));
    await waitForSends(1);
    const [owned] = await rowsOf<{ note_id: string }>(
      ownerId,
      "SELECT note_id FROM notes"
    );
    scriptModel([
      {
        callTool: captureNoteToolName,
        input: {
          text: "dinner",
          linkedNoteIds: [owned?.note_id],
        },
      },
      { say: "Waiting for you." },
    ]);

    await forward(9112);
    await waitForSends(3);
    await waitForPendingApprovals(ownerId, 1);

    expect(await countOf(ownerId, "notes")).toBe(1);
    const [approval] = await pendingApprovalsOf(ownerId);
    expect(approval).toMatchObject({
      tool_name: captureNoteToolName,
      summary: `Keep Note "${forwardedInvitation}", link to Note "buy milk"`,
    });
  });
  it("asks for Approval to edit an existing owner Note from a forwarded message", async () => {
    const ownerId = await ownerInWarsaw(9104);
    scriptModel([
      { callTool: captureNoteToolName, input: { text: "buy milk" } },
      { say: "Kept." },
    ]);
    await telegramWebhook(textUpdate({ fromUserId: 9104, text: "buy milk" }));
    await waitForSends(1);
    const [note] = await rowsOf<{ note_id: string }>(
      ownerId,
      "SELECT note_id FROM notes"
    );
    scriptModel([
      {
        callTool: updateNoteToolName,
        input: { noteId: note?.note_id, text: "buy milk for Ana" },
      },
      { say: "Waiting for you." },
    ]);

    await forward(9104);
    await waitForSends(3);
    await waitForPendingApprovals(ownerId, 1);

    expect(
      await rowsOf(ownerId, "SELECT text, trust_level FROM notes")
    ).toEqual([{ text: "buy milk", trust_level: "owner" }]);
    const [approval] = await pendingApprovalsOf(ownerId);
    expect(approval).toMatchObject({
      tool_name: updateNoteToolName,
      summary: 'Change Note "buy milk", new text "buy milk for Ana"',
    });
  });

  it("gives three gated calls of one Turn one Batch with one row of buttons", async () => {
    const ownerId = await ownerInWarsaw(9105);
    const { scheduleId } = await seedNoteAndReminder(ownerId);
    scriptModel([
      { callTool: setScheduleToolName, times: 2, input: scheduledTaskInput },
      {
        callTool: changeScheduleToolName,
        input: { scheduleId, localDueTime: "2099-11-27T10:00" },
      },
      { say: "Three things wait for you." },
    ]);

    await forward(9105);
    await waitForSends(2);
    await waitForPendingApprovals(ownerId, 1);

    const [batch] = await pendingApprovalsOf(ownerId);
    const request = fakeTelegram.sent.at(-1);
    expect(request?.body.text).toBe(
      [
        "These wait for your Approval:",
        `1. ${scheduledTaskSummary}`,
        `2. ${scheduledTaskSummary}`,
        `3. Change Reminder "${seededReminderText}" due Fri 27 Nov 2099, 10:00`,
      ].join("\n")
    );
    expect(request?.body.reply_markup?.inline_keyboard).toEqual([
      [
        {
          text: "Approve all",
          callback_data: `approve:${batch?.pending_approval_id}`,
        },
        {
          text: "Reject all",
          callback_data: `reject:${batch?.pending_approval_id}`,
        },
        {
          text: "Details",
          callback_data: `details:${batch?.pending_approval_id}`,
        },
      ],
    ]);
    expect(batch).toMatchObject({ kind: "batch", channel_message_id: "9002" });
    expect(batchCallsOf(batch ?? {}).map((call) => call.toolName)).toEqual([
      setScheduleToolName,
      setScheduleToolName,
      changeScheduleToolName,
    ]);
  });

  it("refuses stay_silent and react in a Turn with drafts", async () => {
    const ownerId = await ownerInWarsaw(9106);
    scriptModel([
      { callTool: setScheduleToolName, input: scheduledTaskInput },
      { callTool: staySilentToolName, input: {} },
      { callTool: reactToolName, input: { emoji: "👍" } },
    ]);

    await forward(9106);
    await waitForSends(2);
    await waitForPendingApprovals(ownerId, 1);

    expect(
      toolResultsOfLastModelCall().split(outcomeWhileApprovalWaitsMessage)
    ).toHaveLength(3);
    expect(fakeTelegram.reactions).toEqual([]);
    expect(
      fakeTelegram.sent.at(-1)?.body.reply_markup?.inline_keyboard
    ).toHaveLength(1);
    const journal = await journalKindsOf(ownerId);
    expect(journal.map((entry) => entry.kind)).not.toContain("StayedSilent");
  });

  it("creates no Pending Approval for a call whose summary is too long for one Approval message", async () => {
    const ownerId = await ownerInWarsaw(9113);
    scriptModel([
      {
        callTool: setScheduleToolName,
        input: {
          ...scheduledTaskInput,
          action: { _tag: "RunPrompt", prompt: "Call Ana ".repeat(450) },
        },
      },
      { say: "I could not do that." },
    ]);

    await forward(9113);
    await waitForSends(1);

    expect(await pendingApprovalsOf(ownerId)).toEqual([]);
    expect(fakeTelegram.sent[0]?.body.reply_markup).toBeUndefined();
    expect(toolResultsSentToModel()).toContain("too long to show to the Owner");
  });
  it("creates no Pending Approval for a call whose input holds an Operator secret, and tells the model", async () => {
    const ownerId = await ownerInWarsaw(9107);
    scriptModel([
      {
        callTool: setScheduleToolName,
        input: {
          ...scheduledTaskInput,
          action: {
            _tag: "RunPrompt",
            prompt: `token ${env.AI_GATEWAY_TOKEN}`,
          },
        },
      },
      { say: "I could not do that." },
    ]);

    await forward(9107);
    await waitForSends(1);

    expect(await pendingApprovalsOf(ownerId)).toEqual([]);
    expect(await countOf(ownerId, "schedules")).toBe(0);
    expect(fakeTelegram.sent[0]?.body.reply_markup).toBeUndefined();
    expect(toolResultsSentToModel()).toContain(
      "holds a secret of the Operator"
    );
  });
});

describe("An Owner message Turn with Trust Level owner", () => {
  it("runs a change call as before, with no Pending Approval and no buttons", async () => {
    const ownerId = await ownerInWarsaw(9108);
    scriptModel([
      {
        callTool: updateProfileToolName,
        input: {
          action: "add",
          kind: "fact",
          text: "I live in Warsaw",
        },
      },
      { say: "Added." },
    ]);

    await telegramWebhook(
      textUpdate({ fromUserId: 9108, text: "I live in Warsaw" })
    );
    await waitForSends(1);

    expect(await countOf(ownerId, "profile_entries")).toBe(1);
    expect(await pendingApprovalsOf(ownerId)).toEqual([]);
    expect(fakeTelegram.sent[0]?.body).toMatchObject({ text: "Added." });
    expect(fakeTelegram.sent[0]?.body.reply_markup).toBeUndefined();
  });
});

describe("Approval messages", () => {
  it("splits many long calls over several Batches, each with its own message that fits the limit", async () => {
    const ownerId = await ownerInWarsaw(9109);
    const longScheduledTask = {
      ...scheduledTaskInput,
      action: { _tag: "RunPrompt", prompt: "Call Ana ".repeat(40) },
    };
    scriptModel([
      { callTool: setScheduleToolName, times: 13, input: longScheduledTask },
      { say: "These wait for your Approval." },
    ]);

    await forward(9109);
    await vi.waitFor(
      () => expect(fakeTelegram.sent.length).toBeGreaterThan(2),
      {
        timeout: 10_000,
      }
    );
    const approvals = await pendingApprovalsOf(ownerId);
    await waitForPendingApprovals(ownerId, approvals.length);

    const approvalMessages = fakeTelegram.sent.slice(1);
    const rowsOfMessages = approvalMessages.map(
      (message) => message.body.reply_markup?.inline_keyboard ?? []
    );
    expect(approvals.every((row) => row.kind === "batch")).toBe(true);
    expect(approvals.flatMap(batchCallsOf)).toHaveLength(13);
    expect(approvals.length).toBeGreaterThan(1);
    expect(rowsOfMessages.every((rows) => rows.length === 1)).toBe(true);
    for (const message of approvalMessages) {
      expect(message.body.text.length).toBeLessThanOrEqual(4096);
    }
    for (const row of approvals) {
      expect(batchCallsOf(row).length).toBeLessThanOrEqual(10);
    }
    expect(approvals.map((row) => row.channel_message_id)).toEqual(
      approvalMessages.map((_, index) => String(9002 + index))
    );
  });
  it("opens only the drafts that the sent message shows", async () => {
    const ownerId = await ownerInWarsaw(9111);
    const states = await runInDurableObject(
      await agentOf(ownerId),
      (instance, state) =>
        instance.runtime
          .runPromise(
            Effect.gen(function* openOnlySentEffect() {
              const pendingApprovals = yield* PendingApprovals;
              const request = {
                turnEventId: "turn-1",
                toolName: setScheduleToolName,
                frozenInput: scheduledTaskInput,
                summary: scheduledTaskSummary,
                riskClass: "change" as const,
                trustLevel: "owner" as const,
                expiresAt: DateTime.makeUnsafe("2026-11-22T09:00:00Z"),
              };
              yield* pendingApprovals.draft({ ...request, toolCallId: "a" });
              const shown = yield* pendingApprovals.draft({
                ...request,
                toolCallId: "b",
              });
              yield* pendingApprovals.openDrafts({
                turnEventId: "turn-1",
                channel: "telegram",
                approvalMessages: [
                  {
                    pendingApprovalId: shown.pendingApprovalId,
                    channelMessageId: "500",
                  },
                ],
              });
            })
          )
          .then(() =>
            state.storage.sql
              .exec<{ tool_call_id: string; state: string }>(
                "SELECT tool_call_id, state FROM pending_approvals ORDER BY position"
              )
              .toArray()
          )
    );

    expect(states).toEqual([
      { tool_call_id: "a", state: "draft" },
      { tool_call_id: "b", state: "pending" },
    ]);
  });
});

const waitForDrafts = (ownerId: string, count: number) =>
  vi.waitFor(
    async () => {
      const rows = await pendingApprovalsOf(ownerId);
      expect(rows.filter((row) => row.state === "draft")).toHaveLength(count);
    },
    { timeout: 10_000 }
  );

const waitForEventStates = (ownerId: string, states: readonly string[]) =>
  vi.waitFor(
    async () => {
      const rows = await rowsOf<{ state: string }>(
        ownerId,
        "SELECT state FROM inbox_events ORDER BY sequence"
      );
      expect(rows.map((row) => row.state)).toEqual(states);
    },
    { timeout: 12_000 }
  );

const runTurnAfterReset = async (ownerId: string) => {
  await abortAllDurableObjects();
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runTurn()
  );
};

describe("Drafts of a Turn whose Delivery does not show them", () => {
  it(
    "are deleted by a Restart, so the dropped answer leaves no Pending Approval",
    { timeout: 40_000 },
    async () => {
      const ownerId = await ownerInWarsaw(9120);
      fakeBurstWait.quietMillis = 1500;
      fakeBurstWait.maxWaitMillis = 60_000;
      scriptModel([
        { callTool: setScheduleToolName, input: scheduledTaskInput },
        { say: "This waits for you." },
        { say: "Noted both messages." },
      ]);
      const releaseModel = holdModel(1);

      await telegramWebhook(
        textUpdate({
          fromUserId: 9120,
          text: forwardedInvitation,
          messageId: 1,
          forwardOrigin: forwardedFromAna,
        })
      );
      await advanceWhile(waitForDrafts(ownerId, 1));
      await telegramWebhook(
        textUpdate({ fromUserId: 9120, text: "never mind", messageId: 2 })
      );
      releaseModel();
      await advanceWhile(waitForSends(1));
      await waitForEventStates(ownerId, ["done", "done"]);

      expect(await pendingApprovalsOf(ownerId)).toEqual([]);
      expect(fakeTelegram.sent[0]?.body).toMatchObject({
        text: "Noted both messages.",
      });
      expect(fakeTelegram.sent[0]?.body.reply_markup).toBeUndefined();
    }
  );

  it("are deleted by a failed send", async () => {
    const ownerId = await ownerInWarsaw(9121);
    fakeTelegram.answerWith("refuse");
    scriptModel([
      { callTool: setScheduleToolName, input: scheduledTaskInput },
      { say: "This waits for you." },
    ]);

    await forward(9121);
    await waitForEventStates(ownerId, ["failed"]);

    expect(await pendingApprovalsOf(ownerId)).toEqual([]);
    expect(fakeTelegram.edits).toEqual([]);
  });

  it("are deleted when a later Approval message fails, and the sent Approval message loses its buttons", async () => {
    const ownerId = await ownerInWarsaw(9122);
    fakeTelegram.refuseFromSend(3);
    scriptModel([
      {
        callTool: setScheduleToolName,
        times: 13,
        input: {
          ...scheduledTaskInput,
          action: { _tag: "RunPrompt", prompt: "Call Ana ".repeat(40) },
        },
      },
      { say: "These wait for your Approval." },
    ]);

    await forward(9122);
    await waitForEventStates(ownerId, ["failed"]);

    expect(await pendingApprovalsOf(ownerId)).toEqual([]);
    const [, shown] = fakeTelegram.sent;
    expect(fakeTelegram.edits.map((edit) => edit.body)).toEqual([
      {
        chat_id: 9122,
        message_id: 9002,
        link_preview_options: { is_disabled: true },
        text: `${shown?.body.text}\n\n${approvalNotSentStatus}`,
      },
    ]);
    expect(fakeTelegram.edits[0]?.body.text.length).toBeLessThanOrEqual(4096);
  });

  it("become pending after a reset when the send started and Telegram did not confirm it", async () => {
    const ownerId = await ownerInWarsaw(9123);
    scriptModel([
      { callTool: setScheduleToolName, input: scheduledTaskInput },
      { say: "This waits for you." },
    ]);
    const releaseSends = fakeTelegram.holdSends();

    await forward(9123);
    await waitForSends(1);
    await runTurnAfterReset(ownerId);
    releaseSends();

    const approvals = await pendingApprovalsOf(ownerId);
    expect(approvals).toHaveLength(1);
    expect(approvals[0]).toMatchObject({
      state: "pending",
      channel_message_id: null,
    });
    const journal = await journalKindsOf(ownerId);
    expect(journal.map((entry) => entry.kind)).toContain("ApprovalPending");
  });

  it("are deleted after a reset before the send, and the new answer makes its own", async () => {
    const ownerId = await ownerInWarsaw(9124);
    scriptModel([
      { callTool: setScheduleToolName, input: scheduledTaskInput },
      { say: "I could not finish." },
    ]);
    holdModel(1);

    await forward(9124);
    await waitForDrafts(ownerId, 1);
    holdModel(Number.POSITIVE_INFINITY);
    await runTurnAfterReset(ownerId);
    await waitForSends(1);

    expect(await pendingApprovalsOf(ownerId)).toEqual([]);
    expect(fakeTelegram.sent[0]?.body.reply_markup).toBeUndefined();
  });
});
