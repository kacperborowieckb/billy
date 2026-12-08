import { eq, inArray } from "drizzle-orm";
import { Effect } from "effect";

import type { AgentStorage } from "./agent-storage.ts";
import { turnGrantedCalls } from "./turn-progress-schema.ts";

type Database = AgentStorage["Service"]["database"];

export const grantedCallsIn = (database: Database) => ({
  keepGrantedCall: (eventId: string, toolCallId: string, target: string) =>
    database
      .insert(turnGrantedCalls)
      .values({ eventId, toolCallId, target })
      .onConflictDoNothing()
      .returning({ toolCallId: turnGrantedCalls.toolCallId })
      .pipe(
        Effect.map((kept) => kept.length > 0),
        Effect.orDie
      ),
  grantedCallsFor: (eventId: string) =>
    database
      .select({
        toolCallId: turnGrantedCalls.toolCallId,
        target: turnGrantedCalls.target,
      })
      .from(turnGrantedCalls)
      .where(eq(turnGrantedCalls.eventId, eventId))
      .pipe(
        Effect.map(
          (rows) =>
            new Map(rows.map(({ toolCallId, target }) => [toolCallId, target]))
        ),
        Effect.orDie
      ),
});

export const dropGrantedCalls = (
  database: Database,
  eventIds: readonly string[]
) =>
  database
    .delete(turnGrantedCalls)
    .where(inArray(turnGrantedCalls.eventId, [...eventIds]));
