import { and, desc, eq, isNull, lt } from "drizzle-orm";
import { Effect, Schema } from "effect";

import type { AgentStorage } from "./agent-storage.ts";
import { inboxEvents } from "./storage-schema.ts";

type Database = AgentStorage["Service"]["database"];

const ReviewMessageSchema = Schema.Struct({
  eventId: Schema.String,
  sequence: Schema.Number,
  text: Schema.String,
  sentAt: Schema.String,
  forwardOrigin: Schema.NullOr(Schema.String),
});

const decodeReviewMessage = Schema.decodeUnknownSync(ReviewMessageSchema);

export type ReviewMessage = typeof ReviewMessageSchema.Type & {
  readonly current: boolean;
};

interface ReviewMessagesQuery {
  readonly turnEventId: string;
  readonly currentEventIds: readonly string[];
  readonly earlierCount: number;
}

const columns = {
  eventId: inboxEvents.eventId,
  sequence: inboxEvents.sequence,
  text: inboxEvents.text,
  sentAt: inboxEvents.sentAt,
  forwardOrigin: inboxEvents.forwardOrigin,
};

const reviewMessageOf = (row: unknown, current: boolean): ReviewMessage => ({
  ...decodeReviewMessage(row),
  current,
});

export const reviewMessagesQueryOf = (database: Database) =>
  Effect.fnUntraced(function* reviewMessagesQuery({
    turnEventId,
    currentEventIds,
    earlierCount,
  }: ReviewMessagesQuery) {
    const currentRows = yield* Effect.all(
      currentEventIds.map((eventId) =>
        database
          .select(columns)
          .from(inboxEvents)
          .where(
            and(
              eq(inboxEvents.kind, "OwnerMessage"),
              eq(inboxEvents.eventId, eventId)
            )
          )
      )
    );
    const newestOwnWords = yield* database
      .select(columns)
      .from(inboxEvents)
      .where(
        and(
          eq(inboxEvents.kind, "OwnerMessage"),
          isNull(inboxEvents.forwardOrigin),
          lt(
            inboxEvents.sequence,
            database
              .select({ sequence: inboxEvents.sequence })
              .from(inboxEvents)
              .where(eq(inboxEvents.eventId, turnEventId))
          )
        )
      )
      .orderBy(desc(inboxEvents.sequence))
      .limit(earlierCount + currentEventIds.length);
    const isCurrent = new Set(currentEventIds);
    const earlierRows = newestOwnWords
      .filter((row) => !isCurrent.has(row.eventId))
      .slice(0, earlierCount);
    return [
      ...earlierRows.map((row) => reviewMessageOf(row, false)),
      ...currentRows.flat().map((row) => reviewMessageOf(row, true)),
    ].toSorted((left, right) => left.sequence - right.sequence);
  });
