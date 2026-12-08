import { inArray } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { pendingApprovals } from "./pending-approvals-schema.ts";
import type { DraftApproval } from "./pending-approvals.ts";
import type { TurnTrust } from "./turn-trust.ts";

export const markDraftsFromFileText = Effect.fnUntraced(
  function* markDraftsFromFileText(
    trust: TurnTrust,
    drafts: readonly Pick<DraftApproval, "pendingApprovalId">[]
  ) {
    if (!trust.gotUntrustedFileText() || drafts.length === 0) {
      return;
    }
    const { database } = yield* AgentStorage;
    yield* database
      .update(pendingApprovals)
      .set({ fromFileText: true })
      .where(
        inArray(
          pendingApprovals.pendingApprovalId,
          drafts.map(({ pendingApprovalId }) => pendingApprovalId)
        )
      );
  }
);
