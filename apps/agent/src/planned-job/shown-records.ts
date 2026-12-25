import { sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { shownPlannedJobsOf } from "./planning-request.ts";
import type { PlanningFacts } from "./planning-request.ts";

export const shownRecordsAreStored = Effect.fnUntraced(
  function* shownRecordsAreStored(facts: PlanningFacts) {
    const { database } = yield* AgentStorage;
    const shownIds = [
      ...facts.entries.map(({ entryId }) => entryId),
      ...shownPlannedJobsOf(facts).map(({ plannedJobId }) => plannedJobId),
    ];
    const gone = yield* database.all<{ id: string }>(
      sql`SELECT value AS id FROM json_each(${JSON.stringify(shownIds)})
        WHERE value NOT IN (SELECT entry_id FROM work_log_entries)
          AND value NOT IN (SELECT planned_job_id FROM planned_jobs)
        LIMIT 1`
    );
    return gone.length === 0;
  }
);
