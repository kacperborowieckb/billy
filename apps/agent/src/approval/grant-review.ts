import { Effect } from "effect";

import type { ReviewedCall } from "../model-gateway/tool-approval.ts";
import { TurnProgress } from "../personal-agent/turn-progress.ts";
import { Redactor } from "../tracing/redactor.ts";
import { holdsOperatorSecret } from "./draft-approval.ts";
import type { CallGrant } from "./grant.ts";
import { Grants } from "./grants.ts";
import type { CoveringGrant } from "./grants.ts";

export const grantReviewOf = Effect.fnUntraced(function* grantReviewOf(
  eventId: string
) {
  const redactor = yield* Redactor;
  const grants = yield* Grants;
  const progress = yield* TurnProgress;
  const granted = new Set((yield* progress.grantedCallsFor(eventId)).keys());

  const coveringGrant = (call: ReviewedCall, grant: CallGrant) =>
    holdsOperatorSecret(redactor, call.input)
      ? Effect.succeedNone
      : grants.covering(grant);

  const admitGrant = Effect.fnUntraced(function* admitGrant(
    toolCallId: string,
    { grantId, words }: CoveringGrant
  ) {
    if (yield* progress.keepGrantedCall(eventId, toolCallId, words)) {
      yield* grants.countUse(grantId);
    }
    granted.add(toolCallId);
  });

  return {
    coveringGrant,
    admitGrant,
    isGranted: (toolCallId: string) => granted.has(toolCallId),
    grantedCalls: () => new Set(granted),
  };
});
