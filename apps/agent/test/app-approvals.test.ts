import { TranscriptCursorSchema } from "@repo/contracts/transcript";
import type {
  PageFrame,
  ShownApproval,
  TranscriptItem,
} from "@repo/contracts/transcript";
import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect, Option } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  alreadyAnsweredNotice,
  doneStatus,
  expiredNotice,
  expiredStatus,
} from "../src/approval/approval-status.ts";
import { PendingApprovals } from "../src/approval/pending-approvals.ts";
import { mobileChannelOf } from "../src/channels/app/mobile-channel.ts";
import { DeviceSockets } from "../src/display-transcript/device-sockets.ts";
import {
  DisplayTranscript,
  inTranscriptTurn,
} from "../src/display-transcript/display-transcript.ts";
import { transcriptSinks } from "../src/display-transcript/transcript-sinks.ts";
import type { OwnerMessage } from "../src/event.ts";
import { Journal } from "../src/journal/journal.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { detailsFilenameOf } from "../src/personal-agent/approval-details.ts";
import { Inbox } from "../src/personal-agent/inbox.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { deviceClient, newClientMessageId } from "./device-client.ts";
import { fakeApp } from "./fake-app-channel.ts";
import { advanceWhile, useFakeClock } from "./fake-clock.ts";
import {
  fakeLastingTools,
  fakeModel,
  fakeTelegram,
  fakeTelegramMessageIdAt,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import {
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";
import {
  scheduledTaskRequest,
  seedUntrustedHistory,
} from "./untrusted-history.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string,
  ...bindings: SqlStorageValue[]
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query, ...bindings).toArray()
  );

const waitFor = (check: () => unknown) =>
  vi.waitFor(check, { timeout: 10_000 });

const waitForInboxDone = (ownerId: string) =>
  waitFor(async () => {
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      )
    ).toEqual([]);
  });

interface ApprovalRow extends Record<string, SqlStorageValue> {
  pending_approval_id: string;
  state: string;
  channel: string | null;
  channel_message_id: string | null;
}

const approvalsOf = (ownerId: string) =>
  rowsOf<ApprovalRow>(
    ownerId,
    "SELECT pending_approval_id, state, channel, channel_message_id FROM pending_approvals ORDER BY position"
  );

const pendingApprovalOf = async (ownerId: string) => {
  let found: ApprovalRow | undefined;
  await waitFor(async () => {
    [found] = await approvalsOf(ownerId);
    expect(found?.state).toBe("pending");
  });
  if (found === undefined) {
    throw new Error("No Pending Approval");
  }
  return found;
};

const ownerSchedulesOf = (ownerId: string) =>
  rowsOf(
    ownerId,
    "SELECT schedule_id FROM schedules WHERE action != 'night_review' AND set_by = 'owner'"
  );

const scheduledTaskInput = {
  action: { _tag: "RunPrompt", prompt: "Call Ana about dinner" },
  localDueTime: "2099-11-26T09:00",
  ownerAskedForSchedule: true,
};

const askForSchedule = () =>
  scriptModel([
    { callTool: setScheduleToolName, input: scheduledTaskInput },
    { say: "This Reminder waits for your Approval." },
  ]);

let requestCount = 0;

const requestInApp = (): OwnerMessage => {
  requestCount += 1;
  return {
    _tag: "OwnerMessage",
    channel: "app",
    channelUpdateId: `app-request-${requestCount}`,
    conversationId: "app",
    channelMessageId: `app-request-${requestCount}`,
    text: scheduledTaskRequest,
    sentAt: new Date().toISOString(),
  };
};

const approvalAskedInApp = async (ownerId: string) => {
  askForSchedule();
  const agent = await agentOf(ownerId);
  await seedUntrustedHistory(ownerId);
  await agent.receive(requestInApp());
  const approval = await pendingApprovalOf(ownerId);
  await waitForInboxDone(ownerId);
  return approval;
};

const approvalsItemsOf = (page: PageFrame) =>
  page.items.filter(
    (item): item is Extract<TranscriptItem, { _tag: "BillyApprovals" }> =>
      item._tag === "BillyApprovals"
  );

const shownStatusOf = async (
  app: Awaited<ReturnType<typeof deviceClient>>,
  itemId: string
) => {
  const shown = await shownApprovalOf(app, itemId);
  return shown?.status;
};

const shownApprovalOf = async (
  app: Awaited<ReturnType<typeof deviceClient>>,
  itemId: string
): Promise<ShownApproval | undefined> => {
  const page = await app.read({ _tag: "ReadNewest" });
  return approvalsItemsOf(page).find((item) => item.itemId === itemId)
    ?.approvals[0];
};

const makeDue = (ownerId: string, pendingApprovalId: string) =>
  rowsOf(
    ownerId,
    "UPDATE pending_approvals SET expires_at = ? WHERE pending_approval_id = ?",
    "2000-01-01T00:00:00.000Z",
    pendingApprovalId
  );

const fireTheAlarm = async (ownerId: string) =>
  advanceWhile(
    runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.fireDueSchedules()
    )
  );

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeLastingTools.add("set_schedule").add("change_schedule");
  fakeApp.useMobileChannel();
});

describe("an Approval in the app", { timeout: 40_000 }, () => {
  it("shows the Approval message with the same summary as Telegram, runs the call once after a press, and shows the outcome on its item", async () => {
    const ownerId = await ownerInWarsaw(587_001);
    const app = await deviceClient(ownerId);
    const approval = await approvalAskedInApp(ownerId);
    const page = await app.read({ _tag: "ReadNewest" });
    const [item] = approvalsItemsOf(page);

    expect(page.items.map(({ _tag }) => _tag)).toEqual([
      "OwnerText",
      "BillyText",
      "BillyApprovals",
    ]);
    expect(item?.channel).toBe("app");
    expect(approval.channel).toBe("app");
    expect(approval.channel_message_id).toBe(item?.itemId);
    expect(item?.approvals).toEqual([
      expect.objectContaining({
        pendingApprovalId: approval.pending_approval_id,
      }),
    ]);
    expect(item?.approvals[0]?.status).toBeUndefined();

    const telegramOwner = await ownerInWarsaw(587_101);
    askForSchedule();
    await seedUntrustedHistory(telegramOwner);
    await telegramWebhook(
      textUpdate({ fromUserId: 587_101, text: scheduledTaskRequest })
    );
    await pendingApprovalOf(telegramOwner);
    expect(String(fakeTelegram.sent.at(-1)?.body.text)).toContain(
      item?.approvals[0]?.summary
    );

    scriptModel([{ say: "Your Reminder is set." }]);
    const pressId = newClientMessageId();
    await app.press({
      pressId,
      itemId: item?.itemId ?? "",
      pendingApprovalId: approval.pending_approval_id,
      answer: "approve",
    });
    await waitForInboxDone(ownerId);

    expect(await ownerSchedulesOf(ownerId)).toHaveLength(1);
    expect(await app.pressAnswerOf(pressId)).toEqual({
      _tag: "PressAnswered",
      pressId,
    });
    expect(await shownStatusOf(app, item?.itemId ?? "")).toBe(doneStatus);
    const after = await app.read({
      _tag: "ReadAfter",
      cursor: item?.cursor ?? TranscriptCursorSchema.make(1),
    });
    expect(after.items.map(({ _tag }) => _tag)).toContain("ApprovalsEdited");
    expect(after.items).toContainEqual(
      expect.objectContaining({
        _tag: "ApprovalsEdited",
        editsItemId: item?.itemId,
        approvals: [expect.objectContaining({ status: doneStatus })],
      })
    );
    expect(after.items.at(-1)).toMatchObject({
      _tag: "BillyText",
      text: "Your Reminder is set.",
    });
    app.socket.close();
  });

  it("runs nothing on a press after expiry, answers This expired, and shows Expired on the item", async () => {
    const ownerId = await ownerInWarsaw(587_003);
    const app = await deviceClient(ownerId);
    const approval = await approvalAskedInApp(ownerId);
    await makeDue(ownerId, approval.pending_approval_id);
    await fireTheAlarm(ownerId);
    const pressId = newClientMessageId();

    await app.press({
      pressId,
      itemId: approval.channel_message_id ?? "",
      pendingApprovalId: approval.pending_approval_id,
      answer: "approve",
    });
    await waitForInboxDone(ownerId);

    expect(await app.pressAnswerOf(pressId)).toEqual({
      _tag: "PressAnswered",
      pressId,
      notice: expiredNotice,
    });
    expect(await ownerSchedulesOf(ownerId)).toEqual([]);
    const [expired] = await approvalsOf(ownerId);
    expect(expired?.state).toBe("expired");
    expect(await shownStatusOf(app, approval.channel_message_id ?? "")).toBe(
      expiredStatus
    );
    app.socket.close();
  });
});

const approvalAskedInTelegram = async (telegramUserId: number) => {
  const ownerId = await ownerInWarsaw(telegramUserId);
  askForSchedule();
  await seedUntrustedHistory(ownerId);
  await telegramWebhook(
    textUpdate({ fromUserId: telegramUserId, text: scheduledTaskRequest })
  );
  const approval = await pendingApprovalOf(ownerId);
  await waitForInboxDone(ownerId);
  return { ownerId, approval };
};

const pressInTelegram = (telegramUserId: number, pendingApprovalId: string) =>
  telegramWebhook(
    pressUpdate({
      fromUserId: telegramUserId,
      data: `approve:${pendingApprovalId}`,
      messageId: Number(fakeTelegramMessageIdAt(fakeTelegram.sent.length - 1)),
    })
  );

const pressInTelegramDetails = (
  telegramUserId: number,
  pendingApprovalId: string
) =>
  telegramWebhook(
    pressUpdate({
      fromUserId: telegramUserId,
      data: `details:${pendingApprovalId}`,
      messageId: 1,
    })
  );

const copyOnTheApp = async (app: Awaited<ReturnType<typeof deviceClient>>) => {
  const page = await app.read({ _tag: "ReadNewest" });
  const [item] = approvalsItemsOf(page);
  return item?.itemId ?? "";
};

const answerRecordsOf = (ownerId: string) =>
  rowsOf(
    ownerId,
    "SELECT sequence FROM journal_entries WHERE json_extract(record, '$._tag') = 'ApprovalAnswered'"
  );

const telegramEditTexts = () =>
  fakeTelegram.edits.map(({ body }) => (body as { text: string }).text);

describe("a press in any Channel", { timeout: 40_000 }, () => {
  it("runs a Telegram card once from the app, shows the status on both copies, and answers the next press as already answered", async () => {
    const { ownerId, approval } = await approvalAskedInTelegram(587_004);
    const app = await deviceClient(ownerId);
    const copyItemId = await copyOnTheApp(app);

    scriptModel([{ say: "Your Reminder is set." }]);
    await app.press({
      pressId: newClientMessageId(),
      itemId: copyItemId,
      pendingApprovalId: approval.pending_approval_id,
      answer: "approve",
    });
    await waitForInboxDone(ownerId);

    const status = "Approved in the app, done";
    expect(await ownerSchedulesOf(ownerId)).toHaveLength(1);
    expect(await shownStatusOf(app, copyItemId)).toBe(status);
    expect(telegramEditTexts().at(-1)).toContain(status);
    const page = await app.read({ _tag: "ReadNewest" });
    expect(page.items.at(-1)).toMatchObject({
      _tag: "BillyText",
      channel: "app",
      text: "Your Reminder is set.",
    });

    await pressInTelegram(587_004, approval.pending_approval_id);
    await waitForInboxDone(ownerId);

    expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(alreadyAnsweredNotice);
    expect(await ownerSchedulesOf(ownerId)).toHaveLength(1);
    expect(await answerRecordsOf(ownerId)).toHaveLength(1);
    app.socket.close();
  });

  it("runs an app card once from Telegram and names Telegram in the status", async () => {
    const ownerId = await ownerInWarsaw(587_005);
    const app = await deviceClient(ownerId);
    const approval = await approvalAskedInApp(ownerId);

    scriptModel([{ say: "Your Reminder is set." }]);
    await telegramWebhook(
      pressUpdate({
        fromUserId: 587_005,
        data: `approve:${approval.pending_approval_id}`,
        messageId: 1,
      })
    );
    await waitForInboxDone(ownerId);

    expect(await ownerSchedulesOf(ownerId)).toHaveLength(1);
    expect(await shownStatusOf(app, approval.channel_message_id ?? "")).toBe(
      "Approved in Telegram, done"
    );
    app.socket.close();
  });

  it("gives one run and one Journal Entry for two presses at once from two Channels", async () => {
    const { ownerId, approval } = await approvalAskedInTelegram(587_006);
    const app = await deviceClient(ownerId);
    const copyItemId = await copyOnTheApp(app);

    scriptModel([{ say: "Your Reminder is set." }]);
    await Promise.all([
      app.press({
        pressId: newClientMessageId(),
        itemId: copyItemId,
        pendingApprovalId: approval.pending_approval_id,
        answer: "approve",
      }),
      pressInTelegram(587_006, approval.pending_approval_id),
    ]);
    await waitForInboxDone(ownerId);

    expect(await ownerSchedulesOf(ownerId)).toHaveLength(1);
    expect(await answerRecordsOf(ownerId)).toHaveLength(1);
    app.socket.close();
  });

  it("sends the details file to the Channel of a Details press on a card of the other Channel", async () => {
    const ownerId = await ownerInWarsaw(587_041);
    await approvalAskedInApp(ownerId);
    const [approval] = await approvalsOf(ownerId);

    await pressInTelegramDetails(587_041, approval?.pending_approval_id ?? "");

    await waitFor(() => {
      expect(fakeTelegram.documents.map(({ filename }) => filename)).toEqual([
        detailsFilenameOf(approval?.pending_approval_id ?? ""),
      ]);
    });
  });
});

describe(
  "a reset after the app stored an Approval message",
  { timeout: 40_000 },
  () => {
    it("opens its Pending Approvals with the item, so a press in the app can answer them", async () => {
      const ownerId = await ownerInWarsaw(587_007);
      const stored = await runInDurableObject(
        await agentOf(ownerId),
        (instance) =>
          instance.runtime.runPromise(
            Effect.gen(function* storeBeforeReset() {
              const inbox = yield* Inbox;
              const journal = yield* Journal;
              const transcript = yield* DisplayTranscript;
              const pendingApprovals = yield* PendingApprovals;
              const now = yield* DateTime.now;
              const eventId = Option.getOrThrow(
                yield* inbox.storeEvent({
                  ...requestInApp(),
                  sentAt: DateTime.formatIso(now),
                })
              );
              const text = "This waits for you.";
              yield* journal.append({ _tag: "ReplyPlanned", eventId, text });
              yield* journal.append({ _tag: "SendStarted", eventId });
              const { pendingApprovalId } = yield* pendingApprovals.draft({
                turnEventId: eventId,
                toolCallId: "call-1",
                toolName: setScheduleToolName,
                frozenInput: scheduledTaskInput,
                summary: "Set a Reminder",
                callClass: "Undoable",
                trustLevel: "untrusted",
                expiresAt: DateTime.add(now, { days: 1 }),
              });
              const { approvalsItem } = yield* transcript
                .appendBillyApprovals("app", { text }, [
                  { pendingApprovalId, summary: "Set a Reminder" },
                ])
                .pipe(inTranscriptTurn(eventId));
              return {
                eventId,
                itemId: approvalsItem.itemId,
                draft: pendingApprovalId,
              };
            })
          )
      );

      await runInDurableObject(await agentOf(ownerId), (instance) =>
        instance.runTurn()
      );
      await waitForInboxDone(ownerId);

      expect(fakeModel.doGenerateCalls).toEqual([]);
      expect(await approvalsOf(ownerId)).toEqual([
        {
          pending_approval_id: stored.draft,
          state: "pending",
          channel: "app",
          channel_message_id: stored.itemId,
        },
      ]);
    });
  }
);

describe("the Mobile Channel adapter", { timeout: 40_000 }, () => {
  it("stores a Batch and a Server Question with their buttons and edits only the Approvals of the edited item", async () => {
    const ownerId = await ownerInWarsaw(587_008);
    const batch = {
      pendingApprovalId: "batch-000001",
      summary: "1. Read page a\n2. Read page b",
      isBatch: true as const,
    };
    const serverQuestion = {
      pendingApprovalId: "question-001",
      summary: "Create a Notion page",
      reviewerReason: "It writes to Notion",
      serverQuestion: {
        line: "Which workspace?",
        choiceLabels: ["Home", "Work"],
      },
    };
    const { sent, edited, items } = await runInDurableObject(
      await agentOf(ownerId),
      (instance) =>
        instance.runtime.runPromise(
          Effect.gen(function* adapterEffect() {
            const app = mobileChannelOf(yield* transcriptSinks);
            const transcript = yield* DisplayTranscript;
            const delivery = yield* app.sendWithApprovals({
              conversationId: "app",
              text: "",
              approvals: [batch, serverQuestion],
            });
            if (delivery._tag !== "Confirmed") {
              return yield* Effect.die(delivery.reason);
            }
            const itemId = delivery.channelMessageId;
            const editDelivery = yield* app.editApprovalMessage({
              conversationId: "app",
              channelMessageId: itemId,
              turnApprovals: [
                { ...batch, channelMessageId: itemId, status: "Rejected" },
                { ...serverQuestion, channelMessageId: itemId },
                {
                  pendingApprovalId: "other-000001",
                  summary: "Shown in another item",
                  channelMessageId: "another-item",
                },
              ],
            });
            const page = yield* transcript.page({ _tag: "ReadNewest" });
            return { sent: delivery, edited: editDelivery, items: page.items };
          }).pipe(Effect.provide(DeviceSockets.layer(() => Effect.void)))
        )
    );

    expect(sent).toMatchObject({
      approvalMessages: [
        { pendingApprovalId: batch.pendingApprovalId },
        { pendingApprovalId: serverQuestion.pendingApprovalId },
      ],
    });
    expect(sent).not.toHaveProperty("earlierChannelMessageIds");
    expect(edited).toEqual({
      _tag: "Confirmed",
      channelMessageId: sent.channelMessageId,
    });
    expect(items).toEqual([
      expect.objectContaining({
        _tag: "BillyApprovals",
        itemId: sent.channelMessageId,
        approvals: [{ ...batch, status: "Rejected" }, serverQuestion],
      }),
      expect.objectContaining({
        _tag: "ApprovalsEdited",
        editsItemId: sent.channelMessageId,
        approvals: [{ ...batch, status: "Rejected" }, serverQuestion],
      }),
    ]);
  });

  it("answers Failed for an edit of an item that is not an Approval message", async () => {
    const ownerId = await ownerInWarsaw(587_009);
    const edited = await runInDurableObject(
      await agentOf(ownerId),
      (instance) =>
        instance.runtime.runPromise(
          Effect.gen(function* adapterEffect() {
            const app = mobileChannelOf(yield* transcriptSinks);
            const text = yield* app.send({ conversationId: "app", text: "Hi" });
            return yield* app.editApprovalMessage({
              conversationId: "app",
              channelMessageId:
                text._tag === "Confirmed" ? text.channelMessageId : "",
              turnApprovals: [],
            });
          }).pipe(Effect.provide(DeviceSockets.layer(() => Effect.void)))
        )
    );

    expect(edited._tag).toBe("Failed");
  });
});
