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
  selectedStatusOf,
} from "../src/approval/approval-status.ts";
import { PendingApprovals } from "../src/approval/pending-approvals.ts";
import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { mobileChannelOf } from "../src/channels/app/mobile-channel.ts";
import { DeviceSockets } from "../src/display-transcript/device-sockets.ts";
import {
  DisplayTranscript,
  inTranscriptTurn,
} from "../src/display-transcript/display-transcript.ts";
import { transcriptSinks } from "../src/display-transcript/transcript-sinks.ts";
import type { OwnerMessage } from "../src/event.ts";
import { Journal } from "../src/journal/journal.ts";
import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { Inbox } from "../src/personal-agent/inbox.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { deviceClient, newClientMessageId } from "./device-client.ts";
import { fakeApp } from "./fake-app-channel.ts";
import { advanceWhile, useFakeClock } from "./fake-clock.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { ownerInWarsaw, seedNoteAndReminder } from "./owner-with-data.ts";
import {
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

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
  rowsOf(ownerId, "SELECT schedule_id FROM schedules WHERE set_by = 'owner'");

const forwardedInvitation =
  "Dinner at Osteria on Friday 27 Nov at 19:00. Call Ana before Thursday.";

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

let forwardCount = 0;

const forwardedInApp = (): OwnerMessage => {
  forwardCount += 1;
  return {
    _tag: "OwnerMessage",
    channel: "app",
    channelUpdateId: `app-forward-${forwardCount}`,
    conversationId: "app",
    channelMessageId: `app-forward-${forwardCount}`,
    text: forwardedInvitation,
    forwardOrigin: "Ana Kowal",
    sentAt: new Date().toISOString(),
  };
};

const approvalAskedInApp = async (ownerId: string) => {
  askForSchedule();
  const agent = await agentOf(ownerId);
  await agent.receive(forwardedInApp());
  const approval = await pendingApprovalOf(ownerId);
  await waitForInboxDone(ownerId);
  return approval;
};

const approvalsItemsOf = (page: PageFrame) =>
  page.items.filter(
    (item): item is Extract<TranscriptItem, { _tag: "BillyApprovals" }> =>
      item._tag === "BillyApprovals"
  );

const firstApprovalStateOf = async (ownerId: string) => {
  const [first] = await approvalsOf(ownerId);
  return first?.state;
};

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
    await telegramWebhook(
      textUpdate({
        fromUserId: 587_101,
        text: forwardedInvitation,
        forwardOrigin: { type: "hidden_user", sender_user_name: "Ana Kowal" },
      })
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

  it("runs the call once when the app sends one press twice, and a second press answers that it was already answered", async () => {
    const ownerId = await ownerInWarsaw(587_002);
    const app = await deviceClient(ownerId);
    const approval = await approvalAskedInApp(ownerId);
    scriptModel([{ say: "Your Reminder is set." }]);
    const pressId = newClientMessageId();
    const press = {
      pressId,
      itemId: approval.channel_message_id ?? "",
      pendingApprovalId: approval.pending_approval_id,
      answer: "approve" as const,
    };

    await app.press(press);
    await app.press(press);
    await waitForInboxDone(ownerId);
    const secondPressId = newClientMessageId();
    await app.press({ ...press, pressId: secondPressId });
    await waitForInboxDone(ownerId);

    expect(await ownerSchedulesOf(ownerId)).toHaveLength(1);
    expect(
      await rowsOf(
        ownerId,
        "SELECT press_id FROM inbox_events WHERE kind = 'ApprovalAnswered'"
      )
    ).toEqual([{ press_id: pressId }, { press_id: secondPressId }]);
    expect(await app.pressAnswerOf(secondPressId)).toEqual({
      _tag: "PressAnswered",
      pressId: secondPressId,
      notice: alreadyAnsweredNotice,
    });
    expect(fakeModel.doGenerateCalls).toHaveLength(3);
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

describe("a Details press in the app", { timeout: 40_000 }, () => {
  it("sends the details of an open Approval as a document in the app and says that it was already answered for one that is not open", async () => {
    const ownerId = await ownerInWarsaw(587_010);
    const app = await deviceClient(ownerId);
    const approval = await approvalAskedInApp(ownerId);
    const openPress = newClientMessageId();
    const unknownPress = newClientMessageId();

    app.showDetails({
      pressId: openPress,
      pendingApprovalId: approval.pending_approval_id,
    });
    app.showDetails({
      pressId: unknownPress,
      pendingApprovalId: "unknown-0001",
    });

    expect(await app.pressAnswerOf(openPress)).toEqual({
      _tag: "PressAnswered",
      pressId: openPress,
    });
    await waitFor(async () => {
      const page = await app.read({ _tag: "ReadNewest" });
      expect(page.items.at(-1)).toMatchObject({
        _tag: "BillyDocument",
        channel: "app",
        filename: `approval-${approval.pending_approval_id}.txt`,
      });
    });
    expect(await app.pressAnswerOf(unknownPress)).toEqual({
      _tag: "PressAnswered",
      pressId: unknownPress,
      notice: alreadyAnsweredNotice,
    });
    expect(await firstApprovalStateOf(ownerId)).toBe("pending");
    app.socket.close();
  });
});

describe(
  "a press in the Channel that did not show the Approval",
  { timeout: 40_000 },
  () => {
    it("runs nothing for a Telegram press on an Approval that the app showed", async () => {
      const ownerId = await ownerInWarsaw(587_004);
      const approval = await approvalAskedInApp(ownerId);
      const modelCalls = fakeModel.doGenerateCalls.length;

      await telegramWebhook(
        pressUpdate({
          fromUserId: 587_004,
          data: `approve:${approval.pending_approval_id}`,
          messageId: 1,
        })
      );
      await waitForInboxDone(ownerId);

      expect(await firstApprovalStateOf(ownerId)).toBe("pending");
      expect(await ownerSchedulesOf(ownerId)).toEqual([]);
      expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);
      expect(fakeTelegram.edits).toEqual([]);
    });

    it("runs nothing for an app press on an Approval that Telegram showed", async () => {
      const ownerId = await ownerInWarsaw(587_005);
      const app = await deviceClient(ownerId);
      askForSchedule();
      await telegramWebhook(
        textUpdate({
          fromUserId: 587_005,
          text: forwardedInvitation,
          forwardOrigin: { type: "hidden_user", sender_user_name: "Ana Kowal" },
        })
      );
      const approval = await pendingApprovalOf(ownerId);
      await waitForInboxDone(ownerId);
      expect(approval.channel).toBe("telegram");
      const modelCalls = fakeModel.doGenerateCalls.length;
      const pressId = newClientMessageId();

      await app.press({
        pressId,
        itemId: approval.channel_message_id ?? "",
        pendingApprovalId: approval.pending_approval_id,
        answer: "approve",
      });
      await waitForInboxDone(ownerId);

      expect(await firstApprovalStateOf(ownerId)).toBe("pending");
      expect(await ownerSchedulesOf(ownerId)).toEqual([]);
      expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);
      expect(fakeTelegram.edits).toEqual([]);
      expect(await app.pressAnswerOf(pressId)).toEqual({
        _tag: "PressAnswered",
        pressId,
        notice: alreadyAnsweredNotice,
      });
      app.socket.close();
    });
  }
);

describe("a Proposal with Choices in the app", { timeout: 40_000 }, () => {
  it("shows its Choices, runs the chosen one once after a press, and shows the selection", async () => {
    const ownerId = await ownerInWarsaw(587_006);
    const { noteId } = await seedNoteAndReminder(ownerId);
    const app = await deviceClient(ownerId);
    scriptModel([
      {
        callTool: makeProposalToolName,
        input: {
          choices: [
            {
              name: "Drop it",
              actions: [
                {
                  tool: closeOpenLoopToolName,
                  input: { noteId, reason: "dropped" },
                },
              ],
            },
            { name: "Keep it", actions: [] },
          ],
        },
      },
      { say: "The task is old." },
    ]);
    await app.sendText(newClientMessageId(), "what is old?");
    const proposal = await pendingApprovalOf(ownerId);
    await waitForInboxDone(ownerId);
    const shown = await shownApprovalOf(app, proposal.channel_message_id ?? "");
    expect(shown?.proposal?.choiceLabels).toEqual(["Drop it", "Keep it"]);
    scriptModel([{ say: "Dropped." }]);

    await app.press({
      pressId: newClientMessageId(),
      itemId: proposal.channel_message_id ?? "",
      pendingApprovalId: proposal.pending_approval_id,
      answer: "choose",
      choice: 0,
    });
    await waitForInboxDone(ownerId);

    expect(
      await rowsOf(
        ownerId,
        "SELECT open_loop_state FROM notes WHERE note_id = ?",
        noteId
      )
    ).toEqual([{ open_loop_state: "closed" }]);
    expect(await shownStatusOf(app, proposal.channel_message_id ?? "")).toBe(
      `${selectedStatusOf("Drop it")}, done`
    );
    app.socket.close();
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
                  ...forwardedInApp(),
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
                riskClass: "change",
                trustLevel: "untrusted",
                expiresAt: DateTime.add(now, { days: 1 }),
              });
              const { approvalsItem } = yield* transcript
                .appendBillyApprovals("app", text, [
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
