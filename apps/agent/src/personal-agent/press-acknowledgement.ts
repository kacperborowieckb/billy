import { DateTime, Effect, Option } from "effect";

import { approvalPathLog } from "../approval/approval-log.ts";
import { lateNoticeOf } from "../approval/approval-status.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import { Channel } from "../channels/channel.ts";
import { channelAnswerTimeoutMillis } from "./approval-message-edit.ts";
import type { ApprovalAnsweredEvent } from "./inbox.ts";

export const workingOnItNotice = "Got it, working on it";

export const acknowledgePressAtOnce = Effect.fnUntraced(
  function* acknowledgePressAtOnce(
    event: Pick<
      ApprovalAnsweredEvent,
      "pressId" | "pendingApprovalId" | "channel"
    >
  ) {
    const pendingApprovals = yield* PendingApprovals;
    const channel = yield* Channel;
    const approval = yield* pendingApprovals.shownIn(
      event.channel,
      event.pendingApprovalId
    );
    const notice =
      lateNoticeOf(approval, yield* DateTime.now) ?? workingOnItNotice;
    const answered = yield* channel
      .answerPress({ pressId: event.pressId, notice })
      .pipe(Effect.timeoutOption(channelAnswerTimeoutMillis));
    if (Option.isNone(answered)) {
      return false;
    }
    yield* approvalPathLog({
      pendingApprovalId: event.pendingApprovalId,
      step: "press_acknowledged_at_once",
    });
    return true;
  }
);
