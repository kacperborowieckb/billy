import { Data, DateTime, Duration, Effect, Option, Schedule } from "effect";

import { approvalPathLog } from "../approval/approval-log.ts";
import { approvalRequestOf } from "../approval/approval-request.ts";
import { shownStatusOf } from "../approval/approval-status.ts";
import { channelsShowing, messageIdIn } from "../approval/pending-approval.ts";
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
import type { ShownApproval } from "../channels/channel.ts";
import { Channels } from "../channels/channels.ts";
import { Inbox } from "./inbox.ts";
import { OwnerChannelConversation } from "./owner-channel-conversation.ts";

export const channelAnswerTimeoutMillis = 3000;

export const approvalEditAttempts = 3;

const approvalEditRetryDelay = Duration.millis(500);

class ApprovalEditFailed extends Data.TaggedError("ApprovalEditFailed")<{
  readonly reason: string;
}> {}

export interface PressedChat {
  readonly channel: ChannelName;
  readonly conversationId: string;
}

const shownApprovalsOf = Effect.fnUntraced(function* shownApprovalsOf(
  channel: ChannelName,
  turnApprovals: readonly PendingApproval[],
  now: DateTime.Utc
) {
  const actionRuns = yield* ProposalActionRuns;
  const shown: ShownApproval[] = [];
  for (const row of turnApprovals) {
    const channelMessageId = messageIdIn(channel, row);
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
}

const editShownMessage = Effect.fnUntraced(function* editShownMessage({
  channel,
  conversationId,
  channelMessageId,
  approval,
}: ShownMessage) {
  const pendingApprovals = yield* PendingApprovals;
  const channels = yield* Channels;
  const adapter = channels.adapterOf(channel);
  const attemptEdit = Effect.fnUntraced(function* attemptEdit() {
    const turnApprovals = yield* pendingApprovals.forTurn(approval.turnEventId);
    const edited = yield* adapter
      .editApprovalMessage({
        conversationId,
        channelMessageId,
        turnApprovals: yield* shownApprovalsOf(
          channel,
          turnApprovals,
          yield* DateTime.now
        ),
      })
      .pipe(
        Effect.timeoutOption(channelAnswerTimeoutMillis),
        Effect.map(
          Option.getOrElse(() => ({
            _tag: "Failed" as const,
            reason: "The Channel did not answer the edit in time",
          }))
        )
      );
    return edited._tag === "Failed"
      ? yield* Effect.fail(new ApprovalEditFailed({ reason: edited.reason }))
      : edited;
  });
  const edited = yield* attemptEdit().pipe(
    Effect.retry({
      times: approvalEditAttempts - 1,
      schedule: Schedule.spaced(approvalEditRetryDelay),
    }),
    Effect.catchTag("ApprovalEditFailed", ({ reason }) =>
      Effect.succeed({ _tag: "Failed" as const, reason })
    )
  );
  if (edited._tag === "Failed") {
    yield* Effect.logWarning("The Approval message was not edited", {
      pendingApprovalId: approval.pendingApprovalId,
      channel,
      reason: edited.reason,
    });
  }
});

export const editApprovalMessage = Effect.fnUntraced(
  function* editApprovalMessage(
    pendingApprovalId: string,
    pressed?: PressedChat
  ) {
    const pendingApprovals = yield* PendingApprovals;
    const found = yield* pendingApprovals.byId(pendingApprovalId);
    const channels = Option.match(found, {
      onNone: () => [],
      onSome: channelsShowing,
    });
    if (Option.isNone(found) || channels.length === 0) {
      yield* approvalPathLog({
        pendingApprovalId,
        step: "message_has_nothing_to_edit",
      });
      return;
    }
    const approval = found.value;
    for (const channel of channels) {
      const channelMessageId = messageIdIn(channel, approval);
      const conversationId = yield* conversationIdOf(
        channel,
        approval.turnEventId,
        pressed
      );
      if (channelMessageId === undefined || Option.isNone(conversationId)) {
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
      });
    }
  }
);

export const editMessageOfApproval = ({ pendingApprovalId }: PendingApproval) =>
  editApprovalMessage(pendingApprovalId);
