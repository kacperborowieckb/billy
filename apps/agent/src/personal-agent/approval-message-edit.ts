import { Data, DateTime, Duration, Effect, Option, Schedule } from "effect";

import { approvalPathLog } from "../approval/approval-log.ts";
import { approvalRequestOf } from "../approval/approval-request.ts";
import { shownStatusOf } from "../approval/approval-status.ts";
import {
  channelsShowing,
  messageIdIn,
  reminderMessagesOf,
} from "../approval/pending-approval.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import {
  draftApprovalOf,
  PendingApprovals,
} from "../approval/pending-approvals.ts";
import { ProposalActionRuns } from "../approval/proposal-action-runs.ts";
import {
  appChannelName,
  appConversationId,
} from "../channels/app/mobile-channel.ts";
import type { ChannelName } from "../channels/channel-name.ts";
import type { Delivery, ShownApproval } from "../channels/channel.ts";
import { Channels } from "../channels/channels.ts";
import { Inbox } from "./inbox.ts";
import { OwnerChannelConversation } from "./owner-channel-conversation.ts";

export const channelAnswerTimeoutMillis = 3000;

export const messageEditAttempts = 3;

const messageEditRetryDelay = Duration.millis(500);

class MessageEditFailed extends Data.TaggedError("MessageEditFailed")<{
  readonly reason: string;
}> {}

export const editedWithRetry = <E, R>(
  attempt: () => Effect.Effect<Delivery, E, R>
) =>
  Effect.suspend(attempt).pipe(
    Effect.timeoutOption(channelAnswerTimeoutMillis),
    Effect.map(
      Option.getOrElse((): Delivery => ({
        _tag: "Failed",
        reason: "The Channel did not answer the edit in time",
      }))
    ),
    Effect.flatMap((edited) =>
      edited._tag === "Failed"
        ? Effect.fail(new MessageEditFailed({ reason: edited.reason }))
        : Effect.succeed(edited)
    ),
    Effect.retry({
      times: messageEditAttempts - 1,
      schedule: Schedule.spaced(messageEditRetryDelay),
    }),
    Effect.catchIf(
      (error): error is MessageEditFailed => error instanceof MessageEditFailed,
      ({ reason }) => Effect.succeed({ _tag: "Failed" as const, reason })
    )
  );

export interface PressedChat {
  readonly channel: ChannelName;
  readonly conversationId: string;
}

const shownApprovalsOf = Effect.fnUntraced(function* shownApprovalsOf(
  messageIdOf: (row: PendingApproval) => string | undefined,
  turnApprovals: readonly PendingApproval[],
  now: DateTime.Utc
) {
  const actionRuns = yield* ProposalActionRuns;
  const shown: ShownApproval[] = [];
  for (const row of turnApprovals) {
    const channelMessageId = messageIdOf(row);
    if (channelMessageId === undefined) {
      continue;
    }
    const status = shownStatusOf(row, now);
    shown.push({
      ...approvalRequestOf(
        draftApprovalOf(row),
        yield* actionRuns.endedRunOf(row)
      ),
      channelMessageId,
      ...(status === undefined ? {} : { status }),
    });
  }
  return shown;
});

const conversationIdOf = Effect.fnUntraced(function* conversationIdOf(
  channel: ChannelName,
  turnEventId: string,
  pressed: PressedChat | undefined
) {
  if (channel === appChannelName) {
    return Option.some(appConversationId);
  }
  if (pressed?.channel === channel) {
    return Option.some(pressed.conversationId);
  }
  const inbox = yield* Inbox;
  const ownerChannelConversation = yield* OwnerChannelConversation;
  const [turnEvent] = yield* inbox.ownerMessagesWithIds([turnEventId]);
  if (turnEvent?.channel === channel) {
    return Option.some(turnEvent.conversationId);
  }
  return Option.fromNullishOr(
    (yield* ownerChannelConversation.of(channel))?.conversationId
  );
});

interface ShownMessage {
  readonly channel: ChannelName;
  readonly conversationId: string;
  readonly channelMessageId: string;
  readonly approval: PendingApproval;
  readonly isReminder: boolean;
}

const editShownMessage = Effect.fnUntraced(function* editShownMessage({
  channel,
  conversationId,
  channelMessageId,
  approval,
  isReminder,
}: ShownMessage) {
  const pendingApprovals = yield* PendingApprovals;
  const channels = yield* Channels;
  const adapter = channels.adapterOf(channel);
  const attemptEdit = Effect.fnUntraced(function* attemptEdit() {
    const turnApprovals = yield* pendingApprovals.forTurn(approval.turnEventId);
    return yield* adapter.editApprovalMessage({
      conversationId,
      channelMessageId,
      turnApprovals: yield* shownApprovalsOf(
        (row) => {
          if (!isReminder) {
            return messageIdIn(channel, row);
          }
          return row.pendingApprovalId === approval.pendingApprovalId
            ? channelMessageId
            : undefined;
        },
        turnApprovals,
        yield* DateTime.now
      ),
    });
  });
  const edited = yield* editedWithRetry(attemptEdit);
  if (edited._tag === "Failed") {
    yield* Effect.logWarning("The Approval message was not edited", {
      pendingApprovalId: approval.pendingApprovalId,
      channel,
      reason: edited.reason,
    });
  }
});

const shownMessagesOf = (approval: PendingApproval) => [
  ...channelsShowing(approval).flatMap((channel) => {
    const channelMessageId = messageIdIn(channel, approval);
    return channelMessageId === undefined
      ? []
      : [{ channel, channelMessageId, isReminder: false }];
  }),
  ...reminderMessagesOf(approval).map((message) => ({
    ...message,
    isReminder: true,
  })),
];

export const editApprovalMessage = Effect.fnUntraced(
  function* editApprovalMessage(
    pendingApprovalId: string,
    pressed?: PressedChat
  ) {
    const pendingApprovals = yield* PendingApprovals;
    const found = yield* pendingApprovals.byId(pendingApprovalId);
    const messages = Option.match(found, {
      onNone: () => [],
      onSome: shownMessagesOf,
    });
    if (Option.isNone(found) || messages.length === 0) {
      yield* approvalPathLog({
        pendingApprovalId,
        step: "message_has_nothing_to_edit",
      });
      return;
    }
    const approval = found.value;
    for (const { channel, channelMessageId, isReminder } of messages) {
      const conversationId = yield* conversationIdOf(
        channel,
        approval.turnEventId,
        pressed
      );
      if (Option.isNone(conversationId)) {
        yield* Effect.logWarning("The Approval message has no chat", {
          pendingApprovalId,
          channel,
        });
        continue;
      }
      yield* editShownMessage({
        channel,
        conversationId: conversationId.value,
        channelMessageId,
        approval,
        isReminder,
      });
    }
  }
);

export const editMessageOfApproval = ({ pendingApprovalId }: PendingApproval) =>
  editApprovalMessage(pendingApprovalId);
