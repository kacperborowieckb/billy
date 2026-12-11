import { Effect, Option } from "effect";

import { decodeGrantBounds } from "../approval/grant-bound.ts";
import { Grants } from "../approval/grants.ts";
import { meteredCallOf } from "../approval/metered-call.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";

export const storeGrantOf = Effect.fnUntraced(function* storeGrantOf(
  eventId: string,
  approval: PendingApproval
) {
  if (
    approval.kind !== "approval" ||
    approval.grantKind === null ||
    approval.grantTarget === null ||
    approval.grantBounds === null
  ) {
    return;
  }
  const bounds = decodeGrantBounds(approval.grantBounds);
  if (Option.isNone(bounds)) {
    return;
  }
  const grants = yield* Grants;
  const { tool, connection } = meteredCallOf({
    toolName: approval.toolName,
    input: approval.frozenInput,
    callClass: undefined,
  });
  yield* grants.store({
    eventId,
    pendingApprovalId: approval.pendingApprovalId,
    offer: {
      kind: approval.grantKind,
      bounds: bounds.value,
      words: approval.grantTarget,
    },
    catalogId: connection,
    tool,
  });
});
