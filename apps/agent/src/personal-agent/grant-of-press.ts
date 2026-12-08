import { Effect } from "effect";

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
    approval.grantTarget === null
  ) {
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
    kind: approval.grantKind,
    target: approval.grantTarget,
    catalogId: connection,
    tool,
  });
});
