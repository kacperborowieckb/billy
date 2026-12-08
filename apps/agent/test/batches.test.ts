import {
  abortAllDurableObjects,
  env,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import {
  alreadyAnsweredNotice,
  withdrawnNotice,
} from "../src/approval/approval-status.ts";
import { unknownLinesNotice } from "../src/approval/line-selection.ts";
import { PendingApprovals } from "../src/approval/pending-approvals.ts";
import {
  makeProposalToolName,
  withdrawProposalToolName,
} from "../src/approval/proposal-tool-names.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import {
  secondTestMcpCatalogId,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import {
  skippedActionsOpening,
  unrunActionsOpening,
} from "../src/personal-agent/approval-result-turn.ts";
import { proposalWithdrawalRule } from "../src/personal-agent/open-approvals-section.ts";
import { rejectReplyText } from "../src/personal-agent/reject-reply.ts";
import { updateProfileToolName } from "../src/profile/update-profile-tool.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { deviceClient, newClientMessageId } from "./device-client.ts";
import { fakeApp } from "./fake-app-channel.ts";
import { advanceUntil, advanceWhile, useFakeClock } from "./fake-clock.ts";
import {
  fakeBurstWait,
  fakeMcpLimits,
  fakeMcpServer,
  fakeMetrics,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import {
  agentOf,
  ownerWithConnection,
  press,
  say,
  waitForSentAfter,
} from "./mcp-approval-flow.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeMcpServer.speakModernEra(true);
});

interface StoredApproval extends Record<string, SqlStorageValue> {
  readonly pending_approval_id: string;
  readonly kind: string;
  readonly state: string;
  readonly channel_message_id: string | null;
  readonly proposal: string | null;
  readonly expires_at: string;
}

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string,
  ...bindings: SqlStorageValue[]
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query, ...bindings).toArray()
  );

const approvalsOf = (ownerId: string) =>
  rowsOf<StoredApproval>(
    ownerId,
    "SELECT * FROM pending_approvals ORDER BY position"
  );

const runStatesOf = async (ownerId: string) => {
  const rows = await rowsOf<{ state: string }>(
    ownerId,
    "SELECT state FROM proposal_action_runs ORDER BY pending_approval_id, action_index"
  );
  return rows.map(({ state }) => state);
};

interface StoredCall {
  readonly toolName: string;
  readonly frozenInput: { readonly arguments: { readonly title?: string } };
  readonly summary: string;
}

const callsOfBatch = (row: StoredApproval): readonly StoredCall[] =>
  (
    JSON.parse(row.proposal ?? "{}") as {
      choices?: { actions: StoredCall[] }[];
    }
  ).choices?.[0]?.actions ?? [];

const serviceCall = (tool: string, args: Record<string, string> = {}) => ({
  tool: callMcpToolToolName,
  input: { connection: testMcpCatalogId, tool, arguments: args },
});

const pageCalls = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    serviceCall("create_page", { title: `Page ${index + 1}` })
  );

const calledTools = () => fakeMcpServer.calls.map(({ tool }) => tool);

const pendingBatches = (ownerId: string, count: number) =>
  vi.waitFor(
    async () => {
      const rows = await approvalsOf(ownerId);
      expect(rows.filter(({ state }) => state === "pending")).toHaveLength(
        count
      );
      return rows;
    },
    { timeout: 10_000 }
  );

const askForBatch = async (
  userId: number,
  calls: readonly ReturnType<typeof serviceCall>[],
  rows = 1
) => {
  const ownerId = await ownerWithConnection(userId);
  scriptModel([
    { callTools: [...calls] },
    { say: "These wait for your Approval." },
  ]);
  await say(userId, "do these", 0);
  const approvals = await pendingBatches(ownerId, rows);
  return { ownerId, approvals };
};

const titles = () =>
  fakeMcpServer.calls.map(
    ({ arguments: args }) => (args as { title: string }).title
  );

const tap = (
  userId: number,
  answer: "approve" | "reject",
  row: StoredApproval
) =>
  press(
    userId,
    `${answer}:${row.pending_approval_id}`,
    Number(row.channel_message_id)
  );

const lineLabelsOf = (text: string) =>
  text
    .split("\n")
    .filter((line) => /^\d+\. /u.test(line))
    .map((line) => line.replace(/^\d+\. (?<label>[^:]+):.*$/u, "$<label>"));

describe("a Batch of the waiting calls of one run", { timeout: 30_000 }, () => {
  it("shows five calls as one message with one row of buttons, runs them in order with one tap, and answers once", async () => {
    const { ownerId, approvals } = await askForBatch(100_703, pageCalls(5));
    const [batch] = approvals;
    expect(batch?.kind).toBe("batch");
    expect(fakeMcpServer.calls).toEqual([]);
    const message = fakeTelegram.sent.at(-1)?.body;
    expect(message?.text.split("\n")[0]).toBe("These wait for your Approval:");
    expect(message?.text.split("\n")).toHaveLength(7);
    expect(message?.text.split("\n")[1]).toBe("Test server");
    expect(message?.reply_markup?.inline_keyboard).toEqual([
      [
        {
          text: "Approve all",
          callback_data: `approve:${batch?.pending_approval_id}`,
        },
        {
          text: "Choose",
          callback_data: `pick:1f:${batch?.pending_approval_id}`,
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
    scriptModel([{ say: "All five pages are in." }]);

    const sentBefore = fakeTelegram.sent.length;
    const modelCallsBefore = fakeModel.doGenerateCalls.length;
    await tap(100_703, "approve", batch as StoredApproval);
    await waitForSentAfter(sentBefore);
    await vi.waitFor(async () => {
      const rows = await approvalsOf(ownerId);
      expect(rows.map(({ state }) => state)).toEqual(["executed"]);
    });

    expect(fakeMcpServer.calls.map(({ arguments: args }) => args)).toEqual(
      callsOfBatch(batch as StoredApproval).map(
        (call) => call.frozenInput.arguments
      )
    );
    expect(calledTools()).toEqual(
      Array.from({ length: 5 }, () => "create_page")
    );
    expect(
      fakeTelegram.sent.slice(sentBefore).map(({ body }) => body.text)
    ).toEqual(["All five pages are in."]);
    expect(fakeTelegram.edits).toHaveLength(1);
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCallsBefore + 1);
    const edited = fakeTelegram.edits.at(-1)?.body;
    expect(lineLabelsOf(edited?.text ?? "")).toEqual(
      Array.from({ length: 5 }, () => "Done")
    );
    expect(edited?.reply_markup).toEqual({ inline_keyboard: [] });
    expect(
      fakeMetrics.frictionDataPoints.map(({ blobs, doubles }) => [
        blobs?.slice(0, 4),
        doubles,
      ])
    ).toEqual([
      [["approval_answer", "approved", "button", "create_page"], [5]],
    ]);
    await tap(100_703, "approve", batch as StoredApproval);
    await vi.waitFor(() =>
      expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(alreadyAnsweredNotice)
    );
    expect(fakeMcpServer.calls).toHaveLength(5);
    expect(fakeTelegram.sent).toHaveLength(sentBefore + 1);
  });

  it("runs only the lines that the Owner keeps ticked, and a toggle stores nothing", async () => {
    const { ownerId, approvals } = await askForBatch(3_891_672, pageCalls(4));
    const [batch] = approvals;
    const { pending_approval_id: id, channel_message_id: messageId } =
      batch as StoredApproval;
    const keyboardAfter = async (data: string) => {
      const editsBefore = fakeTelegram.edits.length;
      await press(3_891_672, data, Number(messageId));
      await vi.waitFor(() =>
        expect(fakeTelegram.edits).toHaveLength(editsBefore + 1)
      );
      const buttons =
        fakeTelegram.edits.at(-1)?.body.reply_markup?.inline_keyboard ?? [];
      return buttons.flat().map(({ text }) => text);
    };
    const storedBefore = await approvalsOf(ownerId);
    const journalBefore = await rowsOf(
      ownerId,
      "SELECT * FROM journal_entries"
    );
    const eventsBefore = await rowsOf(ownerId, "SELECT * FROM inbox_events");

    expect(await keyboardAfter(`pick:f:${id}`)).toEqual([
      "✓ 1",
      "✓ 2",
      "✓ 3",
      "✓ 4",
      "Run 4",
      "Back",
    ]);
    expect(await keyboardAfter(`back:${id}`)).toEqual([
      "Approve all",
      "Choose",
      "Reject all",
      "Details",
    ]);
    expect(await keyboardAfter(`pick:d:${id}`)).toEqual([
      "✓ 1",
      "2",
      "✓ 3",
      "✓ 4",
      "Run 3",
      "Back",
    ]);
    expect(await approvalsOf(ownerId)).toEqual(storedBefore);
    expect(await rowsOf(ownerId, "SELECT * FROM journal_entries")).toEqual(
      journalBefore
    );
    expect(await rowsOf(ownerId, "SELECT * FROM inbox_events")).toEqual(
      eventsBefore
    );

    scriptModel([{ say: "Three pages are in." }]);
    const sentBefore = fakeTelegram.sent.length;
    await press(3_891_672, `rund:${id}`, Number(messageId));
    await waitForSentAfter(sentBefore);
    await vi.waitFor(async () => {
      const rows = await approvalsOf(ownerId);
      expect(rows.map(({ state }) => state)).toEqual(["executed"]);
    });

    expect(titles()).toEqual(["Page 1", "Page 3", "Page 4"]);
    const edited = fakeTelegram.edits.at(-1)?.body;
    expect(lineLabelsOf(edited?.text ?? "")).toEqual([
      "Done",
      "Skipped",
      "Done",
      "Done",
    ]);
    expect(edited?.text).toMatch(/Approved 3 of 4, done$/u);
    expect(edited?.reply_markup).toEqual({ inline_keyboard: [] });
    expect(JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)).toContain(
      skippedActionsOpening
    );
    const [answered] = await rowsOf<{ record: string }>(
      ownerId,
      "SELECT record FROM journal_entries WHERE kind = 'ApprovalAnswered'"
    );
    expect(JSON.parse(answered?.record ?? "{}")).toMatchObject({
      selectionSize: 3,
    });
    expect(
      fakeMetrics.frictionDataPoints.map(({ doubles }) => doubles)
    ).toEqual([[3]]);
  });

  it("runs the lines that the Owner ticks in the app, refuses a line outside the Batch, and shows the result in both Channels", async () => {
    fakeApp.useMobileChannel();
    const { ownerId, approvals } = await askForBatch(3_891_673, pageCalls(4));
    const [batch] = approvals;
    const { pending_approval_id: pendingApprovalId } = batch as StoredApproval;
    const app = await deviceClient(ownerId);
    const appBatch = async () => {
      const page = await app.read({ _tag: "ReadNewest" });
      return page.items.findLast((item) => item._tag === "BillyApprovals");
    };
    const item = await appBatch();
    const itemId = item?.itemId ?? "";
    expect(item?.approvals[0]?.batchLines).toHaveLength(4);

    const refusedPressId = newClientMessageId();
    await app.press({
      pressId: refusedPressId,
      itemId,
      pendingApprovalId,
      answer: "approve",
      selection: [0, 4],
    });
    expect(await app.pressAnswerOf(refusedPressId)).toMatchObject({
      notice: unknownLinesNotice,
    });
    expect(titles()).toEqual([]);

    scriptModel([{ say: "Three pages are in." }]);
    await app.press({
      pressId: newClientMessageId(),
      itemId,
      pendingApprovalId,
      answer: "approve",
      selection: [0, 2, 3],
    });
    await vi.waitFor(async () => {
      const rows = await approvalsOf(ownerId);
      expect(rows.map(({ state }) => state)).toEqual(["executed"]);
      expect(lineLabelsOf(fakeTelegram.edits.at(-1)?.body.text ?? "")).toEqual([
        "Done",
        "Skipped",
        "Done",
        "Done",
      ]);
    });

    expect(titles()).toEqual(["Page 1", "Page 3", "Page 4"]);
    const page = await app.read({ _tag: "ReadNewest" });
    const edit = page.items.findLast(
      (entry) => entry._tag === "ApprovalsEdited"
    );
    expect(lineLabelsOf(edit?.approvals[0]?.summary ?? "")).toEqual([
      "Done",
      "Skipped",
      "Done",
      "Done",
    ]);
  });

  it("makes a second Batch with its own buttons for the eleventh call and hides no call", async () => {
    const { ownerId, approvals } = await askForBatch(
      3_890_003,
      pageCalls(11),
      2
    );

    expect(approvals.map(({ kind }) => kind).toSorted()).toEqual([
      "approval",
      "batch",
    ]);
    expect(
      callsOfBatch(
        approvals.find(({ kind }) => kind === "batch") as StoredApproval
      )
    ).toHaveLength(10);
    const buttons = fakeTelegram.sent
      .flatMap(({ body }) => body.reply_markup?.inline_keyboard ?? [])
      .flat()
      .map((button) => button.text);
    expect(buttons).toEqual([
      "Approve all",
      "Choose",
      "Reject all",
      "Details",
      "Approve",
      "Reject",
      "Details",
    ]);
    for (const { body } of fakeTelegram.sent) {
      expect(body.text.length).toBeLessThanOrEqual(4096);
    }
    expect(await approvalsOf(ownerId)).toHaveLength(2);
    expect(fakeMcpServer.calls).toEqual([]);

    const batch = approvals.find(
      ({ kind }) => kind === "batch"
    ) as StoredApproval;
    const single = approvals.find(
      ({ kind }) => kind === "approval"
    ) as StoredApproval;
    scriptModel([
      { say: "Ten pages are in." },
      { say: "The last page is in." },
    ]);

    let sentBefore = fakeTelegram.sent.length;
    await tap(3_890_003, "approve", batch);
    await waitForSentAfter(sentBefore);
    expect(titles()).toEqual(
      Array.from({ length: 10 }, (_, index) => `Page ${index + 1}`)
    );
    await tap(3_890_003, "approve", batch);
    await vi.waitFor(() =>
      expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(alreadyAnsweredNotice)
    );
    expect(fakeMcpServer.calls).toHaveLength(10);

    sentBefore = fakeTelegram.sent.length;
    await tap(3_890_003, "approve", single);
    await waitForSentAfter(sentBefore);
    expect(titles().at(-1)).toBe("Page 11");
    expect(fakeMcpServer.calls).toHaveLength(11);
  });

  it("rejects the whole Batch with no call and no reply Turn, sends the fixed line once, and a later Approve runs nothing", async () => {
    const { ownerId, approvals } = await askForBatch(3_890_006, pageCalls(3));
    const [batch] = approvals;
    const modelCallsBefore = fakeModel.doGenerateCalls.length;
    const sentBefore = fakeTelegram.sent.length;

    await tap(3_890_006, "reject", batch as StoredApproval);
    await vi.waitFor(() => expect(fakeTelegram.edits).toHaveLength(1));
    await tap(3_890_006, "approve", batch as StoredApproval);
    await vi.waitFor(() =>
      expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(alreadyAnsweredNotice)
    );

    expect(fakeMcpServer.calls).toEqual([]);
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCallsBefore);
    expect(
      fakeTelegram.sent.slice(sentBefore).map(({ body }) => body.text)
    ).toEqual([rejectReplyText]);
    expect(fakeTelegram.edits.at(-1)?.body.reply_markup).toEqual({
      inline_keyboard: [],
    });
    expect(fakeTelegram.edits.at(-1)?.body.text).toMatch(/Rejected$/u);
    const rows = await approvalsOf(ownerId);
    expect(rows.map(({ state }) => state)).toEqual(["rejected"]);
    scriptModel([{ say: "What should I change?" }]);
    await say(3_890_006, "use other titles", fakeTelegram.sent.length);
    const prompt = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
    expect(prompt).toContain("Page 1");
    expect(prompt).toContain("rejected");
    expect(prompt).toContain(rejectReplyText);
  });

  it("gives the Batch the earliest expiry of its calls", async () => {
    const ownerId = await ownerWithConnection(3_890_008);
    const expiries = await runInDurableObject(
      await agentOf(ownerId),
      (instance) =>
        instance.runtime.runPromise(
          Effect.gen(function* joinedExpiryEffect() {
            const pendingApprovals = yield* PendingApprovals;
            const request = {
              turnEventId: "turn-1",
              toolName: callMcpToolToolName,
              frozenInput: serviceCall("create_page", { title: "A" }).input,
              summary: "create page A",
              riskClass: "needsApproval" as const,
              trustLevel: "owner" as const,
            };
            const first = yield* pendingApprovals.draft({
              ...request,
              toolCallId: "a",
              expiresAt: DateTime.makeUnsafe("2026-11-23T09:00:00Z"),
            });
            const second = yield* pendingApprovals.draft({
              ...request,
              toolCallId: "b",
              trustLevel: "untrusted",
              expiresAt: DateTime.makeUnsafe("2026-11-22T09:00:00Z"),
            });
            const joined = yield* pendingApprovals.joinDrafts("turn-1", [
              first,
              second,
            ]);
            const stored = yield* pendingApprovals.forTurn("turn-1");
            return {
              joinedCount: joined.length,
              stored: stored.map(({ kind, expiresAt, trustLevel }) => ({
                kind,
                expiresAt,
                trustLevel,
              })),
            };
          })
        )
    );

    expect(expiries).toEqual({
      joinedCount: 1,
      stored: [
        {
          kind: "batch",
          expiresAt: "2026-11-22T09:00:00.000Z",
          trustLevel: "untrusted",
        },
      ],
    });
  });

  it("deletes the Batch drafts of a Turn that fails to send", async () => {
    const ownerId = await ownerWithConnection(3_890_009);
    const left = await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        Effect.gen(function* droppedEffect() {
          const pendingApprovals = yield* PendingApprovals;
          const request = {
            turnEventId: "turn-2",
            toolName: callMcpToolToolName,
            frozenInput: serviceCall("create_page", { title: "A" }).input,
            summary: "create page A",
            riskClass: "needsApproval" as const,
            trustLevel: "owner" as const,
            expiresAt: DateTime.makeUnsafe("2026-11-22T09:00:00Z"),
          };
          const first = yield* pendingApprovals.draft({
            ...request,
            toolCallId: "a",
          });
          const second = yield* pendingApprovals.draft({
            ...request,
            toolCallId: "b",
          });
          yield* pendingApprovals.joinDrafts("turn-2", [first, second]);
          const drafted = yield* pendingApprovals.forTurn("turn-2");
          yield* pendingApprovals.dropDrafts("turn-2");
          return {
            drafted: drafted.map(({ kind, state }) => [kind, state]),
            left: (yield* pendingApprovals.forTurn("turn-2")).length,
          };
        })
      )
    );

    expect(left).toEqual({ drafted: [["batch", "draft"]], left: 0 });
  });
});

const stoppedReply = "I stopped after the second page.";

const failedReply = `${stoppedReply}\n\nNot done: change in Test server`;

const askingForm = {
  resultType: "input_required",
  inputRequests: {
    confirm: {
      method: "elicitation/create",
      params: {
        mode: "form",
        message: "Rename it?",
        requestedSchema: {
          type: "object",
          properties: { choice: { type: "string", enum: ["YES", "NO"] } },
        },
      },
    },
  },
  requestState: "state-1",
};

const secondArguments: Readonly<Record<string, Record<string, string>>> = {
  failing_write: {},
  slow_write: { title: "Second page" },
  trash_page: { id: "2" },
};

const batchOfThree = async (userId: number, secondTool: string) => {
  const { ownerId, approvals } = await askForBatch(userId, [
    serviceCall("create_page", { title: "First page" }),
    serviceCall(secondTool, secondArguments[secondTool] ?? {}),
    serviceCall("create_page", { title: "Third page" }),
  ]);
  const [batch] = approvals as [StoredApproval];
  scriptModel([{ say: stoppedReply }]);
  return {
    ownerId,
    batch,
    tapAll: () => tap(userId, "approve", batch),
  };
};

const expectStoppedAtSecond = async (
  ownerId: string,
  batch: StoredApproval,
  {
    state,
    label,
    reply: replyText,
  }: {
    readonly state: string;
    readonly label: string;
    readonly reply: string;
  }
) => {
  await advanceUntil(() =>
    expect(fakeTelegram.sent.map(({ body }) => body.text)).toContain(replyText)
  );
  expect(await runStatesOf(ownerId)).toEqual(["executed", state]);
  const stored = await approvalsOf(ownerId);
  expect(
    stored
      .filter(({ kind }) => kind === "batch")
      .map((row) => [row.kind, row.state])
  ).toEqual([["batch", state]]);
  const lines = (fakeTelegram.edits.at(-1)?.body.text ?? "").split("\n");
  expect(lines[0]).toBe("Test server");
  expect(lines[1]).toMatch(/^1\. Done: .*First page/u);
  expect(lines[2]).toMatch(new RegExp(`^2\\. ${label}: `, "u"));
  expect(lines[3]).toMatch(/^3\. Did not run: .*Third page/u);
  const reply = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
  expect(reply).toContain(`${batch.pending_approval_id}.1`);
  expect(reply).not.toContain(`${batch.pending_approval_id}.2`);
  expect(reply).toContain(unrunActionsOpening);
  expect(reply.slice(reply.indexOf(unrunActionsOpening))).toContain(
    "Third page"
  );
};

describe("the run of a Batch of three calls", { timeout: 30_000 }, () => {
  it.each([
    {
      name: "fails",
      userId: 3_890_010,
      tool: "failing_write",
      state: "failed",
      label: "Failed",
      reply: failedReply,
    },
    {
      name: "is not confirmed",
      userId: 3_890_012,
      tool: "slow_write",
      state: "unconfirmed",
      label: "Not confirmed",
      reply: stoppedReply,
    },
    {
      name: "gets a Server Question",
      userId: 3_890_013,
      tool: "trash_page",
      state: "asked",
      label: "The service asks",
      reply: stoppedReply,
    },
  ])(
    "stops at a call that $name",
    async ({ userId, tool, state, label, reply }) => {
      fakeMcpLimits.callTimeoutMillis = 100;
      fakeMcpServer.answerWith((called) => {
        if (called === "trash_page") {
          return askingForm;
        }
        return called === "create_page" ? textResult("Created") : undefined;
      });
      const { ownerId, batch, tapAll } = await batchOfThree(userId, tool);

      expect(fakeMcpServer.calls).toEqual([]);
      await tapAll();
      await expectStoppedAtSecond(ownerId, batch, { state, label, reply });
      await tapAll();

      expect(calledTools()).toEqual(["create_page", tool]);
    }
  );

  it("sets the started call to not confirmed after a reset and runs no later call and no call again", async () => {
    fakeMcpLimits.callTimeoutMillis = 100;
    fakeMcpServer.answerWith((called) =>
      called === "create_page" ? textResult("Created") : undefined
    );
    const { ownerId, batch, tapAll } = await batchOfThree(
      3_890_014,
      "slow_write"
    );
    await tapAll();
    await vi.waitFor(() => expect(fakeMcpServer.calls).toHaveLength(2));
    expect(await runStatesOf(ownerId)).toEqual(["executed", "started"]);

    await abortAllDurableObjects();
    await runDurableObjectAlarm(await agentOf(ownerId));

    await expectStoppedAtSecond(ownerId, batch, {
      state: "unconfirmed",
      label: "Not confirmed",
      reply: stoppedReply,
    });
    await tapAll();
    await runDurableObjectAlarm(await agentOf(ownerId));
    expect(calledTools()).toEqual(["create_page", "slow_write"]);
    expect(
      fakeMetrics.frictionDataPoints.map(({ blobs, doubles }) => [
        blobs?.slice(0, 4),
        doubles,
      ])
    ).toEqual([
      [
        ["approval_answer", "approved", "button", "create_page,slow_write"],
        [3],
      ],
    ]);
  });
});

const askingSearch = (called: string) =>
  called === "search" ? askingForm : textResult("found");

describe("a run that mixes a Batch with other waiting parts", () => {
  it("joins only the calls that wait for the Owner and leaves the others with their own parts", async () => {
    fakeMcpServer.answerWith(askingSearch);
    const ownerId = await ownerWithConnection(3_890_020);
    scriptModel([
      {
        callTools: [
          serviceCall("fetch", { id: "1" }),
          serviceCall("create_page", { title: "Page 1" }),
          serviceCall("search", { query: "lunch" }),
          serviceCall("create_page", { title: "Page 2" }),
          {
            tool: makeProposalToolName,
            input: {
              choices: [
                {
                  name: "Add three",
                  actions: [
                    serviceCall("create_page", { title: "Offered 1" }),
                    serviceCall("create_page", { title: "Offered 2" }),
                  ],
                },
              ],
            },
          },
        ],
      },
      { say: "These wait for you." },
    ]);

    await say(3_890_020, "do these", 0);
    const rows = await pendingBatches(ownerId, 3);

    expect(rows.map(({ kind }) => kind).toSorted()).toEqual([
      "batch",
      "choice_proposal",
      "server_question",
    ]);
    expect(calledTools()).toEqual(["fetch", "search"]);
    const batch = rows.find(({ kind }) => kind === "batch");
    expect(
      callsOfBatch(batch as StoredApproval).map(({ toolName, frozenInput }) => [
        toolName,
        frozenInput.arguments.title,
      ])
    ).toEqual([
      [callMcpToolToolName, "Page 1"],
      [callMcpToolToolName, "Page 2"],
    ]);
    const buttonRows = fakeTelegram.sent
      .flatMap(({ body }) => body.reply_markup?.inline_keyboard ?? [])
      .map((row) => row.map((button) => button.text));
    expect(buttonRows).toContainEqual([
      "Approve all",
      "Choose",
      "Reject all",
      "Details",
    ]);
    expect(buttonRows).toContainEqual(["Add three"]);
    expect(buttonRows).toContainEqual(["Decline"]);
  });
});

const askUntrustedBatch = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  fakeBurstWait.quietMillis = 400;
  fakeBurstWait.maxWaitMillis = 5000;
  scriptModel([
    {
      callTools: [
        {
          tool: setScheduleToolName,
          input: {
            action: { _tag: "RunPrompt", prompt: "Call Ana" },
            localDueTime: "2099-11-26T09:00",
            ownerAskedForSchedule: true,
          },
        },
        profileFactCall("Likes tea"),
        profileFactCall("Likes coffee"),
        {
          tool: makeProposalToolName,
          input: {
            choices: [
              {
                name: "Add milk",
                actions: [profileFactCall("Likes milk")],
              },
            ],
          },
        },
      ],
    },
    { say: "Two of them wait for your Approval." },
  ]);
  scriptReviewer([
    { answer: "allow" },
    { answer: "ask", reason: "REASON-B the Owner did not name it" },
    { answer: "ask", reason: "REASON-C the Owner did not name it" },
    { answer: "allow" },
  ]);
  await telegramWebhook(
    textUpdate({
      fromUserId: userId,
      text: "FORWARDED-TEXT",
      forwardOrigin: {
        type: "user",
        sender_user: { id: 5, is_bot: false, first_name: "Ana" },
        date: 1_794_000_000,
      },
    })
  );
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: "remind me to call Ana" })
  );
  await advanceWhile(
    vi.waitFor(() => expect(fakeTelegram.sent.length).toBeGreaterThan(1), {
      timeout: 15_000,
    })
  );
  const rows = await pendingBatches(ownerId, 2);
  const batch = rows.find(({ kind }) => kind === "batch");
  expect(rows.map(({ kind }) => kind).toSorted()).toEqual([
    "batch",
    "choice_proposal",
  ]);
  return { ownerId, batch: batch as StoredApproval };
};

const profileFactCall = (text: string) => ({
  tool: updateProfileToolName,
  input: { action: "add", kind: "fact", text },
});

describe("a Batch in an untrusted run", { timeout: 30_000 }, () => {
  it("runs a call that the reviewer allowed at once, and joins the two calls that it sent to the Owner with their reasons in Details only", async () => {
    const userId = 3_890_030;
    const { ownerId, batch } = await askUntrustedBatch(userId);

    expect(batch.kind).toBe("batch");
    expect(callsOfBatch(batch).map(({ toolName }) => toolName)).toEqual([
      updateProfileToolName,
      updateProfileToolName,
    ]);
    expect(
      await rowsOf(
        ownerId,
        "SELECT count(*) AS count FROM schedules WHERE set_by = 'owner'"
      )
    ).toEqual([{ count: 1 }]);
    expect(
      await rowsOf(ownerId, "SELECT count(*) AS count FROM profile_entries")
    ).toEqual([{ count: 0 }]);
    const message = fakeTelegram.sent.at(-1)?.body.text ?? "";
    expect(message).not.toContain("REASON-");
    expect(message).not.toContain("Why this asks");

    await press(
      userId,
      `details:${batch.pending_approval_id}`,
      Number(batch.channel_message_id)
    );
    await vi.waitFor(() => expect(fakeTelegram.documents).toHaveLength(1));
    const details = JSON.parse(fakeTelegram.documents[0]?.text ?? "") as {
      whyThisAsks?: string;
    }[];
    expect(details.map(({ whyThisAsks }) => whyThisAsks)).toEqual([
      "REASON-B the Owner did not name it",
      "REASON-C the Owner did not name it",
    ]);
  });

  it("names only the id, the tool, and the status of each call of an untrusted Batch to the model", async () => {
    const userId = 3_890_031;
    const { ownerId, batch } = await askUntrustedBatch(userId);
    const id = batch.pending_approval_id;
    scriptModel([{ say: "Nothing new." }]);
    const sentBefore = fakeTelegram.sent.length;

    await telegramWebhook(
      textUpdate({ fromUserId: userId, text: "anything new?" })
    );
    await advanceWhile(waitForSentAfter(sentBefore));

    const waiting = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
    expect(waiting).toContain(
      `${id} (a Batch of calls): ${id}.0 (${updateProfileToolName}), ${id}.1 (${updateProfileToolName})`
    );
    expect(waiting).not.toContain("Likes tea");
    expect(waiting).not.toContain("Likes coffee");

    scriptModel([{ say: "Both facts are saved." }]);
    const sentBeforeTap = fakeTelegram.sent.length;
    await tap(userId, "approve", batch);
    await advanceWhile(waitForSentAfter(sentBeforeTap));

    const rows = await rowsOf<{ message: string }>(
      ownerId,
      "SELECT message FROM conversation_messages WHERE kind = 'approval_status'"
    );
    const entry = JSON.stringify(rows.map(({ message }) => message));
    expect(entry).toContain(
      `Batch ${id} (${id}.0 (${updateProfileToolName}) done, ${id}.1 (${updateProfileToolName}) done)`
    );
    expect(entry).not.toContain("Likes tea");
    expect(entry).not.toContain("Likes coffee");
  });
});

describe("withdrawal of a Batch", { timeout: 30_000 }, () => {
  it("withdraws a pending Batch after a text answer, runs nothing, and a later tap runs nothing", async () => {
    const userId = 3_890_040;
    const { ownerId, approvals } = await askForBatch(userId, pageCalls(3));
    const [batch] = approvals;
    const id = batch?.pending_approval_id ?? "";
    scriptModel([
      {
        callTool: withdrawProposalToolName,
        input: { pendingApprovalId: id },
      },
      { say: "Okay, nothing is made." },
    ]);
    const sentBefore = fakeTelegram.sent.length;
    const callsBefore = fakeModel.doGenerateCalls.length;

    await say(userId, "skip all of them", 0);
    await advanceWhile(waitForSentAfter(sentBefore));

    const prompt = JSON.stringify(
      fakeModel.doGenerateCalls.at(callsBefore)?.prompt
    );
    expect(prompt).toContain(
      JSON.stringify(proposalWithdrawalRule).slice(1, -1)
    );
    expect(prompt).toContain(`- ${id} (a Batch of calls)`);
    expect(calledTools()).toEqual([]);
    expect(await approvalsOf(ownerId)).toMatchObject([{ state: "withdrawn" }]);
    expect(fakeTelegram.edits.at(-1)?.body).toMatchObject({
      text: expect.stringContaining("Withdrawn"),
      reply_markup: { inline_keyboard: [] },
    });

    await tap(userId, "approve", batch as StoredApproval);
    await vi.waitFor(() =>
      expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(withdrawnNotice)
    );
    expect(calledTools()).toEqual([]);
  });

  it("still refuses to withdraw the single Approval of a call", async () => {
    const userId = 3_890_041;
    const { approvals } = await askForBatch(userId, pageCalls(1));
    const [single] = approvals;
    scriptModel([
      {
        callTool: withdrawProposalToolName,
        input: { pendingApprovalId: single?.pending_approval_id },
      },
      { say: "It still waits for your tap." },
    ]);
    const sentBefore = fakeTelegram.sent.length;

    await say(userId, "never mind", 0);
    await advanceWhile(waitForSentAfter(sentBefore));

    expect(single?.state).toBe("pending");
    expect(JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)).toContain(
      "Nothing was withdrawn"
    );
  });
});

const pageOn = (connection: string, title: string) => ({
  tool: callMcpToolToolName,
  input: { connection, tool: "create_page", arguments: { title } },
});

describe(
  "the order and the headers of a Batch of two Connections",
  { timeout: 30_000 },
  () => {
    it("puts the calls of one Connection together, in the order of the first call to each, stores and runs that order, and shows one header for each", async () => {
      const userId = 3_890_050;
      const ownerId = await ownerWithConnection(userId);
      await env.MCP_HUB.getByName(ownerId).addConnection(
        secondTestMcpCatalogId,
        defaultBehaviorConfig.mcpConnectTimeoutMillis
      );
      scriptModel([
        {
          callTools: [
            pageOn(testMcpCatalogId, "A1"),
            pageOn(secondTestMcpCatalogId, "B1"),
            pageOn(testMcpCatalogId, "A2"),
            pageOn(secondTestMcpCatalogId, "B2"),
          ],
        },
        { say: "These wait for your Approval." },
      ]);
      await say(userId, "make the pages", 0);
      const [batch] = await pendingBatches(ownerId, 1);

      expect(fakeTelegram.sent.at(-1)?.body.text).toBe(
        [
          "These wait for your Approval:",
          "Test server",
          '1. create page "A1"',
          '2. create page "A2"',
          "Second test server",
          '3. create page "B1"',
          '4. create page "B2"',
        ].join("\n")
      );
      expect(
        callsOfBatch(batch as StoredApproval).map(
          (call) => call.frozenInput.arguments.title
        )
      ).toEqual(["A1", "A2", "B1", "B2"]);
      scriptModel([{ say: "All four are in." }]);
      const sentBefore = fakeTelegram.sent.length;
      await tap(userId, "approve", batch as StoredApproval);
      await waitForSentAfter(sentBefore);
      expect(titles()).toEqual(["A1", "A2", "B1", "B2"]);
    });
  }
);
