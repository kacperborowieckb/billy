import { and, eq } from "drizzle-orm";

import { pendingApprovals } from "./pending-approvals-schema.ts";

export const draftsOfTurn = (turnEventId: string) =>
  and(
    eq(pendingApprovals.turnEventId, turnEventId),
    eq(pendingApprovals.state, "draft")
  );
