import { asc, count, desc, sql } from "drizzle-orm";
import { Effect } from "effect";

import type { QueryMissCountsResponse } from "../edge/operator-contract.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { queryMisses } from "./routine-schema.ts";

const missCount = count();

const missAggregates = {
  count: missCount,
  firstRecordedAt: sql<string>`min(${queryMisses.recordedAt})`,
  lastRecordedAt: sql<string>`max(${queryMisses.recordedAt})`,
};

export const queryMissCounts = Effect.fnUntraced(function* queryMissCounts() {
  const { database } = yield* AgentStorage;
  const byKind = yield* database
    .select({ kind: queryMisses.kind, ...missAggregates })
    .from(queryMisses)
    .groupBy(queryMisses.kind)
    .orderBy(desc(missCount), asc(queryMisses.kind));
  const byTracker = yield* database
    .select({ trackerId: queryMisses.trackerId, ...missAggregates })
    .from(queryMisses)
    .groupBy(queryMisses.trackerId)
    .orderBy(desc(missCount), asc(queryMisses.trackerId));
  return { byKind, byTracker } satisfies QueryMissCountsResponse;
});
