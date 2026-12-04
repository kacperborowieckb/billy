import { Data, DateTime, Duration, Effect, Option, Schedule } from "effect";

import { approvalPathLog } from "../approval/approval-log.ts";
import { approvalRequestOf } from "../approval/approval-request.ts";
import { shownStatusOf } from "../approval/approval-status.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import {
  draftApprovalOf,
  PendingApprovals,
} from "../approval/pending-approvals.ts";
import { ProposalActionRuns } from "../approval/proposal-action-runs.ts";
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

export interface ApprovalMessageTarget {
  readonly conversationId: string;
  readonly pendingApprovalId: string;
}

const shownApprovalsOf = Effect.fnUntraced(function* shownApprovalsOf(
  turnApprovals: readonly PendingApproval[],
  now: DateTime.Utc
) {
  const actionRuns = yield* ProposalActionRuns;
  const shown: ShownApproval[] = [];
  for (const row of turnApprovals) {
    const { channelMessageId } = row;
    if (channelMessageId === null) {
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

export const editApprovalMessage = Effect.fnUntraced(
  function* editApprovalMessage(target: ApprovalMessageTarget) {
    const pendingApprovals = yield* PendingApprovals;
    const channels = yield* Channels;
    const approval = yield* pendingApprovals.byId(target.pendingApprovalId);
    if (Option.isNone(approval) || approval.value.channelMessageId === null) {
      yield* approvalPathLog({
        pendingApprovalId: target.pendingApprovalId,
        step: "message_has_nothing_to_edit",
      });
      return;
    }
    const { channelMessageId } = approval.value;
    const channel = channels.adapterOf(approval.value.channel);
    const attemptEdit = Effect.fnUntraced(function* attemptEdit() {
      const turnApprovals = yield* pendingApprovals.forTurn(
        approval.value.turnEventId
      );
      const edited = yield* channel
        .editApprovalMessage({
          conversationId: target.conversationId,
          channelMessageId,
          turnApprovals: yield* shownApprovalsOf(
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
        pendingApprovalId: target.pendingApprovalId,
        reason: edited.reason,
      });
    }
  }
);

const conversationIdOfTurn = Effect.fnUntraced(function* conversationIdOfTurn(
  turnEventId: string,
  channel: ChannelName
) {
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

export const editMessageOfApproval = Effect.fnUntraced(
  function* editMessageOfApproval({
    pendingApprovalId,
    turnEventId,
    channel,
  }: PendingApproval) {
    const conversationId = yield* conversationIdOfTurn(turnEventId, channel);
    if (Option.isNone(conversationId)) {
      yield* Effect.logWarning("The Approval message has no chat", {
        pendingApprovalId,
      });
      return;
    }
    yield* editApprovalMessage({
      conversationId: conversationId.value,
      pendingApprovalId,
    });
  }
);
