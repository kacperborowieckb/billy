import { Effect } from "effect";

import type { DraftOutcome, OwnerAsking } from "../approval/draft-approval.ts";

export const askedTwiceReason =
  "This call already waits for the Owner in this step, so code made no second card for it.";

export const onceForEachCall = (asking: OwnerAsking): OwnerAsking => {
  const askedCallIds = new Set<string>();
  return (call) =>
    Effect.suspend(() => {
      if (askedCallIds.has(call.callId)) {
        return Effect.succeed<DraftOutcome>({
          _tag: "Refused",
          reason: askedTwiceReason,
        });
      }
      askedCallIds.add(call.callId);
      return asking(call);
    });
};
