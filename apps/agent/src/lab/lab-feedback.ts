import { and, desc, inArray, lte } from "drizzle-orm";
import { Effect, Schema } from "effect";

import type { feedbackRows } from "../feedback/feedback-schema.ts";
import { newestFeedback } from "../feedback/feedback-store.ts";
import { Journal } from "../journal/journal.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { turnTraces } from "../personal-agent/storage-schema.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import { LabFeedbackListSchema, OpenedLabRunSchema } from "./lab-run-schema.ts";
import type { LabRun } from "./lab-run-schema.ts";
import { openedLabRun } from "./lab-runs.ts";
import { cleanedJsonOf, storedTextCleaner } from "./lab-text-cleaner.ts";
import { labRunOfTrace } from "./lab-trace-run.ts";

type StoredFeedback = typeof feedbackRows.$inferSelect;

const attachedRuns = Effect.fnUntraced(function* attachedRuns({
  eventIds,
  sentAt,
}: StoredFeedback) {
  const { database } = yield* AgentStorage;
  const traces = yield* TurnTraces;
  const journal = yield* Journal;
  const attached = yield* database
    .select({ sequence: turnTraces.sequence })
    .from(turnTraces)
    .where(
      and(
        inArray(turnTraces.eventId, [...eventIds]),
        lte(turnTraces.recordedAt, sentAt)
      )
    )
    .orderBy(desc(turnTraces.sequence));
  const runs = yield* Effect.forEach(
    attached,
    Effect.fnUntraced(function* attachedRun({ sequence }) {
      const stored = yield* traces.readSequence(sequence);
      return stored === undefined
        ? []
        : [
            labRunOfTrace(
              stored,
              (yield* journal.readForEvent(stored.trace.eventId)).filter(
                (entry) => entry.recordedAt <= sentAt
              )
            ),
          ];
    })
  );
  return runs.flat();
});

export const labFeedback = Effect.fnUntraced(function* labFeedback() {
  const feedback = yield* Effect.forEach(yield* newestFeedback, (stored) =>
    attachedRuns(stored).pipe(
      Effect.map((runs) => ({
        feedbackId: stored.feedbackId,
        sentAt: stored.sentAt,
        words: stored.words,
        runs,
      }))
    )
  );
  return cleanedJsonOf(
    LabFeedbackListSchema,
    { feedback },
    yield* storedTextCleaner
  );
});

const isAttachedTo =
  ({ eventId, recordedAt }: LabRun) =>
  ({ eventIds, sentAt }: StoredFeedback) =>
    eventId !== null && eventIds.includes(eventId) && recordedAt <= sentAt;

const decodeOpenedRun = Schema.decodeUnknownSync(
  Schema.fromJsonString(OpenedLabRunSchema)
);

export const openedFeedbackRun = Effect.fnUntraced(function* openedFeedbackRun(
  runId: string
) {
  const opened = yield* openedLabRun(runId);
  if (opened === undefined) {
    return;
  }
  const { run } = decodeOpenedRun(opened);
  const sharing = (yield* newestFeedback).find(isAttachedTo(run));
  return sharing === undefined
    ? undefined
    : yield* openedLabRun(runId, sharing.sentAt);
});
