import { Effect } from "effect";

import { Journal } from "../journal/journal.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import { jobsOfEvent } from "./lab-jobs.ts";
import { runRequestOf, stepResponsesOf } from "./lab-moment.ts";
import { openedRunOfTrace, openedRunOfWake } from "./lab-opened-run.ts";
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
  const runs = [...tracedRuns, ...wakes].toSorted(newestFirst);
  return cleanedJsonOf(
    LabRunListSchema,
    { runs: runs.slice(0, labRunsLimit), hasOlder: runs.length > labRunsLimit },
    yield* storedTextCleaner
  );
});

const recordsOfEvent = Effect.fnUntraced(function* recordsOfEvent(
  eventId: string
) {
  return {
    entries: yield* (yield* Journal).readForEvent(eventId),
    wakes: yield* wakesOfEvent(eventId),
    jobs: yield* jobsOfEvent(eventId),
  };
});

const openTraceRun = Effect.fnUntraced(function* openTraceRun(
  sequence: number
) {
  const stored = yield* (yield* TurnTraces).readSequence(sequence);
  if (stored === undefined) {
    return;
  }
  const cleanText = yield* storedTextCleaner;
  return openedRunOfTrace(
    stored,
    {
      request: yield* runRequestOf(stored, cleanText),
      responses: yield* stepResponsesOf(stored, cleanText),
    },
    yield* recordsOfEvent(stored.trace.eventId)
  );
});

const openWakeRun = Effect.fnUntraced(function* openWakeRun(eventId: string) {
  const records = yield* recordsOfEvent(eventId);
  const run = labRunOfWake(eventId, records.wakes);
  return run === undefined ? undefined : openedRunOfWake(run, records);
});

const openRun = (runId: string) => {
  if (runId.startsWith(wakeRunIdPrefix)) {
    return openWakeRun(runId.slice(wakeRunIdPrefix.length));
  }
  const sequence = Number(runId.slice(traceRunIdPrefix.length));
  return runId.startsWith(traceRunIdPrefix) && Number.isSafeInteger(sequence)
    ? openTraceRun(sequence)
    : Effect.undefined;
};

export const openedLabRun = Effect.fnUntraced(function* openedLabRun(
  runId: string
) {
  const opened = yield* openRun(runId);
  return opened === undefined
    ? undefined
    : cleanedJsonOf(OpenedLabRunSchema, opened, yield* storedTextCleaner);
});
