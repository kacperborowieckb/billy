import { Effect } from "effect";

import type { PendingApproval } from "../approval/pending-approval.ts";
import { answerWithForgetReply } from "../forget/forget-reply.ts";
import { answerWithCheckInReply } from "./check-in-reply.ts";
import type { ApprovalAnsweredEvent } from "./inbox.ts";
import { answerWithOfferedReply } from "./offered-reply.ts";
import { answerWithWatchReply } from "./watch-reply.ts";

export const answerInCodeWords = Effect.fnUntraced(
  function* answerInCodeWords(answered: {
    readonly event: ApprovalAnsweredEvent;
    readonly approval: PendingApproval;
  }) {
    return (
      (yield* answerWithForgetReply(answered)) ||
      (yield* answerWithCheckInReply(answered)) ||
      (yield* answerWithWatchReply(answered)) ||
      (yield* answerWithOfferedReply(answered))
    );
  }
);
