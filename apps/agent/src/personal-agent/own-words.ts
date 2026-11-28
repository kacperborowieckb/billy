import { and, asc, desc, eq, gt, isNull, lt } from "drizzle-orm";
import { Effect, Schema } from "effect";

import type { AgentStorage } from "./agent-storage.ts";
import { inboxEvents } from "./storage-schema.ts";

type Database = AgentStorage["Service"]["database"];

const OwnWordsSchema = Schema.Struct({
  eventId: Schema.String,
  sequence: Schema.Number,
  text: Schema.String,
  sentAt: Schema.String,
});

export type OwnWords = typeof OwnWordsSchema.Type;

const decodeOwnWords = Schema.decodeUnknownSync(OwnWordsSchema);

const columns = {
  eventId: inboxEvents.eventId,
  sequence: inboxEvents.sequence,
  text: inboxEvents.text,
  sentAt: inboxEvents.sentAt,
};

const isOwnWords = and(
  eq(inboxEvents.kind, "OwnerMessage"),
  isNull(inboxEvents.forwardOrigin)
);

const sequenceOf = (database: Database, eventId: string) =>
  database
    .select({ sequence: inboxEvents.sequence })
    .from(inboxEvents)
    .where(eq(inboxEvents.eventId, eventId));

export const ownWordsQueriesOf = (database: Database) => ({
  ownWordsBefore: (eventId: string, count: number) =>
    database
      .select(columns)
      .from(inboxEvents)
      .where(
        and(isOwnWords, lt(inboxEvents.sequence, sequenceOf(database, eventId)))
      )
      .orderBy(desc(inboxEvents.sequence))
      .limit(count)
      .pipe(
        Effect.map((rows) =>
          rows.toReversed().map((row) => decodeOwnWords(row))
        )
      ),
  allOwnWordsAfter: (eventId: string) =>
    database
      .select(columns)
      .from(inboxEvents)
      .where(
        and(isOwnWords, gt(inboxEvents.sequence, sequenceOf(database, eventId)))
      )
      .orderBy(asc(inboxEvents.sequence))
      .pipe(Effect.map((rows) => rows.map((row) => decodeOwnWords(row)))),
});
