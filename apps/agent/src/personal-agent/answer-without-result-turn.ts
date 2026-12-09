import { Effect } from "effect";

import { answeredJobCard } from "../background-job/job-owner-wait.ts";
import { Inbox } from "./inbox.ts";
import type { ApprovalAnsweredEvent } from "./inbox.ts";
import { answerWithRejectReply } from "./reject-reply.ts";

export const answerWithoutResultTurn = Effect.fnUntraced(
  function* answerWithoutResultTurn(event: ApprovalAnsweredEvent) {
    if (yield* answeredJobCard(event.pendingApprovalId)) {
      yield* (yield* Inbox).markDone([event]);
      return true;
    }
    return yield* answerWithRejectReply(event);
  }
);
