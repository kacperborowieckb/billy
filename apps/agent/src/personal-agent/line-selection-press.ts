import { DateTime, Effect, Option } from "effect";

import { lateNoticeOf } from "../approval/approval-status.ts";
import { everyLineOf } from "../approval/line-selection.ts";
import { isBatch } from "../approval/pending-approval.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import { callsOfBatch } from "../approval/proposal.ts";
import type { ChannelName } from "../channels/channel-name.ts";
import { Channel } from "../channels/channel.ts";
import { channelAnswerTimeoutMillis } from "./approval-message-edit.ts";

export interface LineSelectionPress {
  readonly channel: ChannelName;
  readonly pressId: string;
  readonly conversationId: string;
  readonly channelMessageId: string;
  readonly pendingApprovalId: string;
  readonly lineSelection?: number;
}

export const showPickedLines = Effect.fnUntraced(function* showPickedLines(
  press: LineSelectionPress
) {
  const pendingApprovals = yield* PendingApprovals;
  const channel = yield* Channel;
  const approval = yield* pendingApprovals.byId(press.pendingApprovalId);
  const notice = lateNoticeOf(approval, yield* DateTime.now);
  yield* channel
    .answerPress({
      pressId: press.pressId,
      ...(notice === undefined ? {} : { notice }),
    })
    .pipe(Effect.timeoutOption(channelAnswerTimeoutMillis));
  if (
    notice !== undefined ||
    Option.isNone(approval) ||
    !isBatch(approval.value)
  ) {
    return;
  }
  const lineCount = callsOfBatch(approval.value.proposal).length;
  if ((press.lineSelection ?? 0) > everyLineOf(lineCount)) {
    return;
  }
  const delivery = yield* channel
    .showLineSelection({
      conversationId: press.conversationId,
      channelMessageId: press.channelMessageId,
      pendingApprovalId: press.pendingApprovalId,
      lineCount,
      lineSelection: press.lineSelection,
    })
    .pipe(Effect.timeoutOption(channelAnswerTimeoutMillis));
  if (Option.isNone(delivery) || delivery.value._tag === "Failed") {
    yield* Effect.logWarning("The line selection was not shown", {
      pendingApprovalId: press.pendingApprovalId,
    });
  }
});
