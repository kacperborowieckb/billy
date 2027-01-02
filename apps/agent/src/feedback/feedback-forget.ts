import { sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { turnTraces } from "../personal-agent/storage-schema.ts";
import { feedbackRows } from "./feedback-schema.ts";

const attachedRunCounts = Effect.gen(function* attachedRunCountsEffect() {
  const { database } = yield* AgentStorage;
  const counted = yield* database
    .select({
      feedbackId: feedbackRows.feedbackId,
      runs: sql<number>`(SELECT count(*) FROM ${turnTraces} WHERE ${turnTraces.eventId} IN (SELECT value FROM json_each(${feedbackRows.eventIds})) AND ${turnTraces.recordedAt} <= ${feedbackRows.sentAt})`,
    })
    .from(feedbackRows);
  return new Map(counted.map(({ feedbackId, runs }) => [feedbackId, runs]));
});

export const feedbackForget = Effect.gen(function* feedbackForgetEffect() {
  const { database } = yield* AgentStorage;
  const before = yield* attachedRunCounts;
  return Effect.gen(function* deleteFeedbackThatLostRuns() {
    const after = yield* attachedRunCounts;
    const lostRuns = [...after.entries()].flatMap(([feedbackId, runs]) =>
      runs < (before.get(feedbackId) ?? 0) ? [feedbackId] : []
    );
    yield* database
      .delete(feedbackRows)
      .where(
        sql`${feedbackRows.feedbackId} IN (SELECT value FROM json_each(${JSON.stringify(lostRuns)}))`
      );
    return lostRuns.length === 0
      ? []
      : [{ store: "feedback", treatment: "delete", rows: lostRuns.length }];
  });
});
