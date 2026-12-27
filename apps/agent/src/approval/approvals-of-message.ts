import { and, asc, eq, or, sql } from "drizzle-orm";
import { Effect } from "effect";

import type { ChannelName } from "../channels/channel-name.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { decodePendingApproval } from "./pending-approval.ts";
import { pendingApprovals } from "./pending-approvals-schema.ts";

export const approvalsOfMessageIn =
  (database: AgentStorage["Service"]["database"]) =>
  (channel: ChannelName, channelMessageId: string) => {
    const path = `$.${channel}`;
    return database
      .select()
      .from(pendingApprovals)
      .where(
        or(
          and(
            eq(pendingApprovals.channel, channel),
            eq(pendingApprovals.channelMessageId, channelMessageId)
          ),
          sql`json_extract(${pendingApprovals.copyMessageIds}, ${path}) = ${channelMessageId}`,
          sql`json_extract(${pendingApprovals.reminderMessageIds}, ${path}) = ${channelMessageId}`
        )
      )
      .orderBy(asc(pendingApprovals.position))
      .pipe(
        Effect.map((rows) => rows.map((row) => decodePendingApproval(row)))
      );
  };
