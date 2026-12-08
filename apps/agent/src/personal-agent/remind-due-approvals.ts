import { DateTime, Effect, Option } from "effect";

import {
  approvalsDueForReminder,
  claimReminder,
  postponeReminder,
  recordSentReminder,
} from "../approval/approval-reminder.ts";
import { approvalRequestOf } from "../approval/approval-request.ts";
import { closureOf } from "../approval/approval-status.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import {
  draftApprovalOf,
  PendingApprovals,
} from "../approval/pending-approvals.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import {
  appChannelName,
  appConversationId,
} from "../channels/app/mobile-channel.ts";
import { Channel } from "../channels/channel.ts";
import type { OwnerTimeZone } from "../notes/recalled-note.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { localTimeOf } from "../time/local-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { endOfQuietHours } from "../time/quiet-hours.ts";
import { AgentStorage } from "./agent-storage.ts";
import { editApprovalMessage } from "./approval-message-edit.ts";
import { inPrimaryChannel } from "./channel-of-event.ts";
import { OwnerChannelConversation } from "./owner-channel-conversation.ts";

type ReminderBehavior = Pick<BehaviorConfig, "defaultTimeZone" | "quietHours">;

const expiryTextOf = (instant: DateTime.Utc, timeZone: OwnerTimeZone) =>
  Option.match(timeZone, {
    onNone: () => `${localTimeOf(instant, DateTime.zoneMakeOffset(0))} (UTC)`,
    onSome: (zone) => localTimeOf(instant, zone),
  });

const reminderTextOf = (
  { expiresAt }: Pick<PendingApproval, "expiresAt">,
  timeZone: OwnerTimeZone
) =>
  `Reminder: this still waits for your answer. It expires ${expiryTextOf(DateTime.makeUnsafe(expiresAt), timeZone)}.`;

const quietUntil = Effect.fnUntraced(function* quietUntil(
  behavior: ReminderBehavior,
  timeZone: OwnerTimeZone,
  now: DateTime.Utc
) {
  if (Option.isNone(timeZone)) {
    return Option.none<DateTime.Utc>();
  }
  const preferences = yield* OwnerPreferences;
  const { quietHours } = yield* preferences.quietHours(behavior.quietHours);
  return endOfQuietHours(quietHours, now, timeZone.value);
});

const reminderChat = Effect.gen(function* reminderChatEffect() {
  const channel = yield* Channel;
  if (channel.name === appChannelName) {
    return { channel, conversationId: appConversationId };
  }
  const conversations = yield* OwnerChannelConversation;
  const current = yield* conversations.of(channel.name);
  return current === undefined
    ? undefined
    : { channel, conversationId: current.conversationId };
});

const sendReminder = Effect.fnUntraced(function* sendReminder(
  approval: PendingApproval,
  timeZone: OwnerTimeZone
) {
  const { database } = yield* AgentStorage;
  if (!(yield* claimReminder(database, approval))) {
    return;
  }
  const chat = yield* reminderChat;
  if (chat === undefined) {
    return;
  }
  const { channel, conversationId } = chat;
  const delivery = yield* channel.sendWithApprovals({
    conversationId,
    text: reminderTextOf(approval, timeZone),
    approvals: [approvalRequestOf(draftApprovalOf(approval))],
  });
  if (delivery._tag === "Failed") {
    yield* Effect.logWarning("The Approval reminder was not sent", {
      pendingApprovalId: approval.pendingApprovalId,
      reason: delivery.reason,
    });
    return;
  }
  const [card] = delivery.approvalMessages;
  yield* recordSentReminder(database, {
    approval,
    channel: channel.name,
    messageIds: {
      ...(card === undefined ? {} : { [channel.name]: card.channelMessageId }),
      ...(delivery.copy === undefined
        ? {}
        : { [delivery.copy.channel]: delivery.copy.channelMessageId }),
    },
  });
  const current = yield* (yield* PendingApprovals).byId(
    approval.pendingApprovalId
  );
  if (
    Option.isSome(current) &&
    closureOf(current.value, yield* DateTime.now) !== undefined
  ) {
    yield* editApprovalMessage(approval.pendingApprovalId);
  }
});

export const remindDueApprovals = Effect.fnUntraced(
  function* remindDueApprovals(behavior: ReminderBehavior) {
    const { database } = yield* AgentStorage;
    const now = yield* DateTime.now;
    const due = yield* approvalsDueForReminder(database, now);
    if (due.length === 0) {
      return;
    }
    const timeZone = yield* ownerTimeZone(behavior);
    const until = yield* quietUntil(behavior, timeZone, now);
    for (const approval of due) {
      yield* Option.match(until, {
        onNone: () => sendReminder(approval, timeZone).pipe(inPrimaryChannel),
        onSome: (end) => postponeReminder(database, approval, end),
      });
    }
  }
);
