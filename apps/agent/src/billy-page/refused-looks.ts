import { and, count, eq, like } from "drizzle-orm";
import type { AnyColumn } from "drizzle-orm";
import { Effect } from "effect";

import { jobTurnEventIdPrefixOf } from "../background-job/job-turn-event-id.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { modelUsage } from "../personal-agent/storage-schema.ts";
import { billyPageVersions } from "./billy-page-schema.ts";

export interface PageRun {
  readonly eventId: string;
  readonly jobId: string | undefined;
}

const isOfRun = (column: AnyColumn, { eventId, jobId }: PageRun) =>
  jobId === undefined
    ? eq(column, eventId)
    : like(column, `${jobTurnEventIdPrefixOf(jobId)}%`);

export type RefusedLooks = (run: PageRun) => Effect.Effect<number>;

export const refusedLooksOf = (
  database: AgentStorage["Service"]["database"]
): RefusedLooks =>
  Effect.fnUntraced(function* refusedLooks(run) {
    const [looks] = yield* database
      .select({ made: count() })
      .from(modelUsage)
      .where(
        and(eq(modelUsage.task, "page_look"), isOfRun(modelUsage.eventId, run))
      );
    const [versions] = yield* database
      .select({ stored: count() })
      .from(billyPageVersions)
      .where(isOfRun(billyPageVersions.sourceEventId, run));
    return (looks?.made ?? 0) - (versions?.stored ?? 0);
  }, Effect.orDie);
