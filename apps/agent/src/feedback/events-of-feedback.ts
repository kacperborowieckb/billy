import { and, desc, eq, like, lte, notInArray, sql } from "drizzle-orm";
import { Effect } from "effect";

import { jobIdOfMessageId } from "../background-job/job-message-queue.ts";
import {
  jobIdOfTurnEventId,
  jobTurnEventIdPrefixOf,
} from "../background-job/job-turn-event-id.ts";
import { displayTranscriptItems } from "../display-transcript/display-transcript-schema.ts";
import type { OwnerMessage } from "../event.ts";
import { Journal, answeringTurnEventIdOf } from "../journal/journal.ts";
import { labRunsLimit } from "../lab/lab-values.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { turnTraces } from "../personal-agent/storage-schema.ts";
import type { TurnTrace } from "../tracing/turn-trace.ts";

type Database = AgentStorage["Service"]["database"];

const mostPiecesOfWork = 4;

const workThatOwnersDoNotSee = [
  "proactive_hold",
  "proactive_fold",
  "trigger_check",
  "night_review",
] as const satisfies readonly TurnTrace["task"][];

const newestSequenceWhere = Effect.fnUntraced(function* newestSequenceWhere(
  database: Database,
  condition: ReturnType<typeof eq> | undefined
) {
  const [trace] = yield* database
    .select({ sequence: turnTraces.sequence })
    .from(turnTraces)
    .where(condition)
    .orderBy(desc(turnTraces.sequence))
    .limit(1);
  return trace?.sequence;
});

const newestSequenceOfEvent = Effect.fnUntraced(function* newestSequenceOfEvent(
  database: Database,
  eventId: string
) {
  const entries = yield* (yield* Journal).readForEvent(eventId);
  return yield* newestSequenceWhere(
    database,
    eq(turnTraces.eventId, answeringTurnEventIdOf(entries) ?? eventId)
  );
});

const newestSequenceOfJob = (
  database: Database,
  jobId: string,
  sentAt: string
) =>
  newestSequenceWhere(
    database,
    and(
      like(turnTraces.eventId, `${jobTurnEventIdPrefixOf(jobId)}%`),
      lte(turnTraces.recordedAt, sentAt)
    )
  );

const sequenceOfShownEvent = (
  database: Database,
  eventId: string,
  recordedAt: string
) => {
  const jobId = jobIdOfMessageId(eventId);
  return jobId === undefined
    ? newestSequenceOfEvent(database, eventId)
    : newestSequenceOfJob(database, jobId, recordedAt);
};

const sequenceOfMessage = Effect.fnUntraced(function* sequenceOfMessage(
  database: Database,
  { channel, repliedToChannelMessageId }: OwnerMessage
) {
  if (repliedToChannelMessageId === undefined) {
    return;
  }
  const [shown] = yield* database
    .select({
      eventId: displayTranscriptItems.eventId,
      recordedAt: displayTranscriptItems.recordedAt,
    })
    .from(displayTranscriptItems)
    .where(
      and(
        eq(displayTranscriptItems.channel, channel),
        eq(displayTranscriptItems.channelMessageId, repliedToChannelMessageId)
      )
    )
    .orderBy(displayTranscriptItems.cursor)
    .limit(1);
  if (shown === undefined) {
    return;
  }
  const ofItsEvent =
    shown.eventId === null
      ? undefined
      : yield* sequenceOfShownEvent(database, shown.eventId, shown.recordedAt);
  return (
    ofItsEvent ??
    (yield* newestSequenceWhere(
      database,
      lte(turnTraces.recordedAt, shown.recordedAt)
    ))
  );
});

const pieceOfWorkOf = (eventId: string) =>
  jobIdOfTurnEventId(eventId) || eventId;

const eventsOfNewestWork = (newestFirst: readonly string[]) => {
  const pieces = [...new Set(newestFirst.map(pieceOfWorkOf))];
  const attached = new Set(pieces.slice(0, mostPiecesOfWork));
  return [
    ...new Set(
      newestFirst.filter((eventId) => attached.has(pieceOfWorkOf(eventId)))
    ),
  ];
};

export const eventsOfFeedback = Effect.fnUntraced(function* eventsOfFeedback(
  message: OwnerMessage
) {
  const { database } = yield* AgentStorage;
  const about = yield* sequenceOfMessage(database, message);
  const traces = yield* database
    .select({ eventId: turnTraces.eventId })
    .from(turnTraces)
    .where(
      and(
        about === undefined ? undefined : lte(turnTraces.sequence, about),
        notInArray(sql`json_extract(${turnTraces.record}, '$.task')`, [
          ...workThatOwnersDoNotSee,
        ])
      )
    )
    .orderBy(desc(turnTraces.sequence))
    .limit(labRunsLimit);
  return eventsOfNewestWork(traces.map(({ eventId }) => eventId));
});
