import { Effect, Option } from "effect";

import type { PendingApproval } from "../approval/pending-approval.ts";
import { answeredJobCard } from "../background-job/job-owner-wait.ts";
import { Inbox } from "./inbox.ts";
import type { ApprovalAnsweredEvent } from "./inbox.ts";
import { answerWithRejectReply } from "./reject-reply.ts";
import { isWatchCard } from "./watch-reply.ts";

const needsWatchReply = (approval: PendingApproval) =>
  approval.state !== "rejected" && isWatchCard(approval);

export const answerWithoutResultTurn = Effect.fnUntraced(
  function* answerWithoutResultTurn(event: ApprovalAnsweredEvent) {
    const jobCard = yield* answeredJobCard(event.pendingApprovalId);
    if (Option.isSome(jobCard) && needsWatchReply(jobCard.value)) {
      return false;
    }
    if (Option.isSome(jobCard)) {
      yield* (yield* Inbox).markDone([event]);
      return true;
    }
    return yield* answerWithRejectReply(event);
  }
);
