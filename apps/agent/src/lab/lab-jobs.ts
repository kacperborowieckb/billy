import { asc, eq, or, sql } from "drizzle-orm";
import { Effect } from "effect";

import { backgroundJobs } from "../background-job/background-job-schema.ts";
import {
  jobIdOfTurnEventId,
  jobTurnEventIdPrefixOf,
} from "../background-job/job-turn-event-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { turnTraces } from "../personal-agent/storage-schema.ts";
import type { LabJob, LabRunLink } from "./lab-run-schema.ts";
import { traceRunIdPrefix } from "./lab-trace-run.ts";
import { labRunOfWake, wakesOfEvent } from "./lab-wakes.ts";

const tracedField = <Value>(name: string) =>
  sql<Value>`json_extract(${turnTraces.record}, ${`$.${name}`})`;

interface LinkedTrace {
  readonly sequence: number;
  readonly recordedAt: string;
  readonly task: string;
  readonly stepNumber: number | null;
  readonly part: number | null;
}

const runNameOf = ({ task, stepNumber, part }: LinkedTrace) => {
  if (stepNumber === null) {
    return task.replaceAll("_", " ");
  }
  return part === null
    ? `Job Turn ${stepNumber}`
    : `Part ${part}, started by Job Turn ${stepNumber}`;
};

const linkOfTrace = (trace: LinkedTrace): LabRunLink => ({
  id: `${traceRunIdPrefix}${trace.sequence}`,
  recordedAt: trace.recordedAt,
  name: runNameOf(trace),
});

const linkedTraces = Effect.fnUntraced(function* linkedTraces(
  condition: ReturnType<typeof eq>
) {
  const { database } = yield* AgentStorage;
  const traces = yield* database
    .select({
      sequence: turnTraces.sequence,
      recordedAt: turnTraces.recordedAt,
      task: tracedField<string>("task"),
      stepNumber: tracedField<number | null>("stepNumber"),
      part: tracedField<number | null>("part"),
    })
    .from(turnTraces)
    .where(condition)
    .orderBy(asc(turnTraces.sequence));
  return traces.map(linkOfTrace);
});

export const runsOfEvent = Effect.fnUntraced(function* runsOfEvent(
  eventId: string
) {
  const traces = yield* linkedTraces(eq(turnTraces.eventId, eventId));
  if (traces.length > 0) {
    return traces;
  }
  const wake = labRunOfWake(eventId, yield* wakesOfEvent(eventId));
  return wake === undefined
    ? []
    : [
        {
          id: wake.id,
          recordedAt: wake.recordedAt,
          name: wake.kind.replaceAll("_", " "),
        },
      ];
});

const runsOfJob = (jobId: string) =>
  linkedTraces(
    sql`${turnTraces.eventId} GLOB ${`${jobTurnEventIdPrefixOf(jobId)}*`}`
  );

export const jobsOfEvent = Effect.fnUntraced(function* jobsOfEvent(
  eventId: string
) {
  const { database } = yield* AgentStorage;
  const rows = yield* database
    .select({
      jobId: backgroundJobs.jobId,
      origin: backgroundJobs.origin,
      status: backgroundJobs.status,
      startEventId: backgroundJobs.startEventId,
    })
    .from(backgroundJobs)
    .where(
      or(
        eq(backgroundJobs.startEventId, eventId),
        eq(backgroundJobs.jobId, jobIdOfTurnEventId(eventId))
      )
    )
    .orderBy(asc(backgroundJobs.startedAt));
  return yield* Effect.forEach(rows, ({ startEventId, ...job }) =>
    Effect.all({
      startedBy: runsOfEvent(startEventId),
      runs: runsOfJob(job.jobId),
    }).pipe(Effect.map((links): LabJob => ({ ...job, ...links })))
  );
});
