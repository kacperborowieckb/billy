import { Effect } from "effect";

import { Journal } from "../journal/journal.ts";
import {
  modelCallOfSequence,
  newestModelCalls,
} from "../tracing/model-call-traces.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import { jobsOfEvent, runsOfEvent } from "./lab-jobs.ts";
import {
  labRunOfModelCall,
  modelCallLinksOfEvent,
  modelCallRunIdPrefix,
  requestOfModelCall,
  stepsOfModelCall,
} from "./lab-model-call.ts";
import { runRequestOf, stepResponsesOf } from "./lab-moment.ts";
import {
  openedRunOfModelCall,
  openedRunOfTrace,
  openedRunOfWake,
} from "./lab-opened-run.ts";
import type { RunRecords } from "./lab-opened-run.ts";
import { LabRunListSchema, OpenedLabRunSchema } from "./lab-run-schema.ts";
import type { LabRun } from "./lab-run-schema.ts";
import { cleanedJsonOf, storedTextCleaner } from "./lab-text-cleaner.ts";
import { labRunOfTrace, traceRunIdPrefix } from "./lab-trace-run.ts";
import { labRunsLimit } from "./lab-values.ts";
import {
  labRunOfWake,
  newestWakesWithoutTrace,
  wakeRunIdPrefix,
  wakesOfEvent,
} from "./lab-wakes.ts";

const newestFirst = (left: LabRun, right: LabRun) =>
  right.recordedAt.localeCompare(left.recordedAt);

export const newestLabRuns = Effect.fnUntraced(function* newestLabRuns(
  until: string | undefined
) {
  const traces = yield* TurnTraces;
  const journal = yield* Journal;
  const limit = labRunsLimit + 1;
  const stored = yield* traces.readNewest({ until, limit });
  const tracedRuns = yield* Effect.forEach(stored.toReversed(), (trace) =>
    journal
      .readForEvent(trace.trace.eventId)
      .pipe(Effect.map((entries) => labRunOfTrace(trace, entries)))
  );
  const wakes = yield* newestWakesWithoutTrace(until, limit);
  const modelCalls = yield* newestModelCalls(until, limit);
  const runs = [
    ...tracedRuns,
    ...wakes,
    ...modelCalls.map(labRunOfModelCall),
  ].toSorted(newestFirst);
  return cleanedJsonOf(
    LabRunListSchema,
    { runs: runs.slice(0, labRunsLimit), hasOlder: runs.length > labRunsLimit },
    yield* storedTextCleaner
  );
});

const recordsOfEvent = Effect.fnUntraced(function* recordsOfEvent(
  eventId: string,
  until: string | undefined
) {
  const isInTime = ({ recordedAt }: { readonly recordedAt: string }) =>
    until === undefined || recordedAt <= until;
  const entries = yield* (yield* Journal).readForEvent(eventId);
  const jobs = yield* jobsOfEvent(eventId);
  const traces = yield* runsOfEvent(eventId);
  const modelCalls = yield* modelCallLinksOfEvent(eventId);
  return {
    entries: entries.filter(isInTime),
    wakes: yield* wakesOfEvent(eventId),
    jobs: jobs.map((job) => ({ ...job, runs: job.runs.filter(isInTime) })),
    traces: traces.filter(isInTime),
    modelCalls: modelCalls.filter(isInTime),
  };
});

const openTraceRun = Effect.fnUntraced(function* openTraceRun(
  sequence: number,
  until: string | undefined
) {
  const stored = yield* (yield* TurnTraces).readSequence(sequence);
  if (stored === undefined) {
    return;
  }
  const cleanText = yield* storedTextCleaner;
  const records = yield* recordsOfEvent(stored.trace.eventId, until);
  return openedRunOfTrace(
    stored,
    {
      request: yield* runRequestOf(stored, records.modelCalls, cleanText),
      responses: yield* stepResponsesOf(stored, cleanText),
    },
    records
  );
});

const openWakeRun = Effect.fnUntraced(function* openWakeRun(
  eventId: string,
  until: string | undefined
) {
  const records = yield* recordsOfEvent(eventId, until);
  const run = labRunOfWake(eventId, records.wakes);
  return run === undefined ? undefined : openedRunOfWake(run, records);
});

const noRecords: RunRecords = {
  entries: [],
  wakes: [],
  jobs: [],
  traces: [],
  modelCalls: [],
};

const openModelCallRun = Effect.fnUntraced(function* openModelCallRun(
  sequence: number,
  until: string | undefined
) {
  const call = yield* modelCallOfSequence(sequence);
  if (call === undefined) {
    return;
  }
  const cleanText = yield* storedTextCleaner;
  return openedRunOfModelCall(
    call,
    {
      request: yield* requestOfModelCall(call, cleanText),
      steps: yield* stepsOfModelCall(call, cleanText),
    },
    call.eventId === null
      ? noRecords
      : yield* recordsOfEvent(call.eventId, until)
  );
});

const openRunOfSequence = <Opened, E, R>(
  runId: string,
  prefix: string,
  open: (sequence: number) => Effect.Effect<Opened | undefined, E, R>
) => {
  const sequence = Number(runId.slice(prefix.length));
  return Number.isSafeInteger(sequence) ? open(sequence) : Effect.undefined;
};

const openRun = (runId: string, until: string | undefined) => {
  if (runId.startsWith(wakeRunIdPrefix)) {
    return openWakeRun(runId.slice(wakeRunIdPrefix.length), until);
  }
  if (runId.startsWith(modelCallRunIdPrefix)) {
    return openRunOfSequence(runId, modelCallRunIdPrefix, (sequence) =>
      openModelCallRun(sequence, until)
    );
  }
  return runId.startsWith(traceRunIdPrefix)
    ? openRunOfSequence(runId, traceRunIdPrefix, (sequence) =>
        openTraceRun(sequence, until)
      )
    : Effect.undefined;
};

export const openedLabRun = Effect.fnUntraced(function* openedLabRun(
  runId: string,
  until?: string
) {
  const opened = yield* openRun(runId, until);
  return opened === undefined
    ? undefined
    : cleanedJsonOf(OpenedLabRunSchema, opened, yield* storedTextCleaner);
});
