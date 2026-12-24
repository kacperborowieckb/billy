import { sql } from "drizzle-orm";
import { Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";

type Database = AgentStorage["Service"]["database"];

const recordIdPattern =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|watch-[0-9a-f]{32}/gu;

const idsNamedIn = (texts: readonly string[]) => [
  ...new Set(texts.flatMap((text) => text.match(recordIdPattern) ?? [])),
];

const recordColumns = [
  ["notes", "note_id"],
  ["files", "file_id"],
  ["tracker_entries", "entry_id"],
  ["trackers", "tracker_id"],
  ["routines", "routine_id"],
  ["schedules", "schedule_id"],
  ["triggers", "trigger_id"],
  ["goal_plans", "goal_plan_id"],
  ["work_log_entries", "entry_id"],
] as const;

const storedRecordsAmong = (database: Database, ids: readonly string[]) =>
  ids.length === 0
    ? Effect.succeed([])
    : Effect.forEach(recordColumns, ([table, column]) =>
        database.all<{ id: string }>(
          sql`SELECT ${sql.raw(column)} AS id FROM ${sql.raw(table)} WHERE ${sql.raw(column)} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`
        )
      ).pipe(Effect.map((perTable) => perTable.flat()));

const recordsOfPlannedJobsAmong = (
  database: Database,
  ids: readonly string[]
) =>
  database.all<{ id: string }>(
    sql`SELECT planned_job_id AS id FROM planned_jobs WHERE planned_job_id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))
      UNION SELECT record.value FROM planned_jobs, json_each(planned_jobs.record_ids) AS record WHERE planned_job_id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`
  );

export const recordIdsReadIn = Effect.fnUntraced(function* recordIdsReadIn(
  database: Database,
  turnEventId: string
) {
  const texts = yield* database.all<{ text: string }>(
    sql`SELECT message AS text FROM turn_progress WHERE event_id = ${turnEventId}
      UNION ALL SELECT text FROM turn_context_blocks WHERE event_id = ${turnEventId}`
  );
  const readByCode = yield* database.all<{ id: string }>(
    sql`SELECT record_id AS id FROM script_run_reads WHERE event_id = ${turnEventId}
      UNION SELECT file_id FROM file_text_reads WHERE event_id = ${turnEventId}`
  );
  const namedIds = idsNamedIn(texts.map(({ text }) => text));
  const stored = yield* storedRecordsAmong(database, namedIds);
  const ofPlannedJobs = yield* recordsOfPlannedJobsAmong(database, namedIds);
  return [
    ...new Set(
      [...stored, ...ofPlannedJobs, ...readByCode].map(({ id }) => id)
    ),
  ].toSorted();
});

export const mergedRecordIds = (
  ...lists: readonly (readonly string[])[]
): readonly string[] => [...new Set(lists.flat())].toSorted();
