import { inArray, or, sql } from "drizzle-orm";

import { pendingApprovals } from "./pending-approvals-schema.ts";

export const callsOneOf = (toolNames: readonly string[]) =>
  or(
    inArray(pendingApprovals.toolName, [...toolNames]),
    ...toolNames.map(
      (toolName) =>
        sql`instr(${pendingApprovals.proposal}, ${`"toolName":${JSON.stringify(toolName)}`}) > 0`
    )
  );
