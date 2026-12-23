import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { Effect } from "effect";

import { startPartToolName } from "../job-part/part-values.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";

export interface ForgottenSources {
  readonly recordIds: readonly string[];
  readonly sourceEventIds: readonly string[];
}

export interface ForgetReach {
  readonly jobIds: readonly string[];
  readonly jobFileIds: readonly string[];
  readonly entryIds: readonly string[];
}

const setOf = (ids: readonly string[]) =>
  sql`(SELECT value FROM json_each(${JSON.stringify(ids)}))`;

const listHolds = (column: SQL, ids: readonly string[]) =>
  sql`EXISTS (SELECT 1 FROM json_each(${column}) AS held WHERE held.value IN ${setOf(ids)})`;

const textHolds = (column: SQL, ids: readonly string[]) =>
  sql`EXISTS (SELECT 1 FROM json_each(${JSON.stringify(ids)}) AS named WHERE instr(${column}, named.value) > 0)`;

const ofJobTurns = (column: SQL) =>
  sql`substr(${column}, 1, length(j.job_id) + 1) = j.job_id || ':'`;

const jobReadsNow = (recordIds: readonly string[]) =>
  sql`(EXISTS (SELECT 1 FROM turn_progress p WHERE ${ofJobTurns(sql`p.event_id`)} AND ${textHolds(sql`p.message`, recordIds)})
    OR EXISTS (SELECT 1 FROM script_run_reads r WHERE r.record_id IN ${setOf(recordIds)} AND ${ofJobTurns(sql`r.event_id`)})
    OR EXISTS (SELECT 1 FROM file_text_reads f WHERE f.file_id IN ${setOf(recordIds)} AND ${ofJobTurns(sql`f.event_id`)}))`;

const forgetsOwnerContext = (recordIds: readonly string[]) =>
  sql`(EXISTS (SELECT 1 FROM profile_entries WHERE entry_id IN ${setOf(recordIds)})
    OR EXISTS (SELECT 1 FROM routines WHERE routine_id IN ${setOf(recordIds)}))`;

const jobHasPartBrief = sql`(EXISTS (SELECT 1 FROM background_job_parts part WHERE part.job_id = j.job_id)
    OR EXISTS (SELECT 1 FROM pending_approvals a WHERE a.tool_name = ${startPartToolName} AND a.state IN ('draft', 'pending') AND ${ofJobTurns(sql`a.turn_event_id`)}))`;

const jobIdsReaching = Effect.fnUntraced(function* jobIdsReaching(
  { recordIds, sourceEventIds }: ForgottenSources,
  entryIds: readonly string[]
) {
  const { database } = yield* AgentStorage;
  const readable = [...recordIds, ...entryIds];
  const rows = yield* database.all<{ id: string }>(
    sql`SELECT j.job_id AS id FROM background_jobs j
      WHERE j.status <> 'forgotten' AND (
        j.subject_id IN ${setOf(recordIds)}
        OR j.goal_plan_id IN ${setOf(recordIds)}
        OR ${listHolds(sql`j.record_ids`, recordIds)}
        OR (j.status = 'running' AND (
          ${listHolds(sql`j.record_ids`, entryIds)}
          OR ${textHolds(sql`j.start_context`, readable)}
          OR ${listHolds(sql`json_extract(j.start_context, '$.messageEventIds')`, sourceEventIds)}
          OR ${textHolds(sql`j.notepad`, readable)}
          OR EXISTS (SELECT 1 FROM background_job_steering s WHERE s.job_id = j.job_id AND s.event_id IN ${setOf(sourceEventIds)})
          OR ${jobReadsNow(readable)}
          OR (${forgetsOwnerContext(recordIds)} AND ${jobHasPartBrief})
        ))
      ) ORDER BY j.job_id`
  );
  return rows.map(({ id }) => id);
});

export const entriesOfJobs = (jobIds: readonly string[]) =>
  sql`(coalesce(job_id, '') IN ${setOf(jobIds)} OR run_id IN (SELECT start_event_id FROM background_jobs WHERE job_id IN ${setOf(jobIds)}))`;

const entryIdsReaching = Effect.fnUntraced(function* entryIdsReaching(
  recordIds: readonly string[],
  { jobIds, entryIds }: Pick<ForgetReach, "entryIds" | "jobIds">
) {
  const { database } = yield* AgentStorage;
  const readable = [...recordIds, ...entryIds];
  const rows = yield* database.all<{ id: string }>(
    sql`SELECT entry_id AS id FROM work_log_entries
      WHERE entry_id IN ${setOf(entryIds)}
        OR subject_id IN ${setOf(recordIds)}
        OR ${entriesOfJobs(jobIds)}
        OR ${listHolds(sql`record_ids`, readable)}
        OR ${textHolds(sql`text`, readable)}
        OR ${textHolds(sql`finding_key`, readable)}
      ORDER BY entry_id`
  );
  return rows.map(({ id }) => id);
});

const fileIdsOf = Effect.fnUntraced(function* fileIdsOf(
  jobIds: readonly string[]
) {
  const { database } = yield* AgentStorage;
  const rows = yield* database.all<{ id: string }>(
    sql`SELECT file_id AS id FROM files WHERE job_id IN ${setOf(jobIds)} ORDER BY file_id`
  );
  return rows.map(({ id }) => id);
});

const nothingReached: ForgetReach = {
  jobIds: [],
  jobFileIds: [],
  entryIds: [],
};

export const reachOfForget = Effect.fnUntraced(function* reachOfForget({
  recordIds,
  sourceEventIds,
}: ForgottenSources) {
  let reach = nothingReached;
  while (true) {
    const forgotten = [...recordIds, ...reach.jobFileIds];
    const jobIds = yield* jobIdsReaching(
      { recordIds: forgotten, sourceEventIds },
      reach.entryIds
    );
    const next: ForgetReach = {
      jobIds,
      jobFileIds: yield* fileIdsOf(jobIds),
      entryIds: yield* entryIdsReaching(forgotten, {
        jobIds,
        entryIds: reach.entryIds,
      }),
    };
    if (JSON.stringify(next) === JSON.stringify(reach)) {
      return reach;
    }
    reach = next;
  }
});
