import { and, asc, desc, eq, gt, isNull, lt, lte, ne, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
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

const waitingEvents = alias(inboxEvents, "waiting_events");

const columns = {
  eventId: inboxEvents.eventId,
  sequence: inboxEvents.sequence,
  text: inboxEvents.text,
  sentAt: inboxEvents.sentAt,
};

const isOwnWords = and(
  eq(inboxEvents.kind, "OwnerMessage"),
  isNull(inboxEvents.forwardOrigin),
  ne(inboxEvents.text, "")
);

const sequenceOf = (database: Database, eventId: string) =>
  database
    .select({ sequence: inboxEvents.sequence })
    .from(inboxEvents)
    .where(eq(inboxEvents.eventId, eventId));

const newestOwnWords = (database: Database, upTo: SQL, count: number) =>
  database
    .select(columns)
    .from(inboxEvents)
    .where(and(isOwnWords, upTo))
    .orderBy(desc(inboxEvents.sequence))
    .limit(count)
    .pipe(
      Effect.map((rows) => rows.toReversed().map((row) => decodeOwnWords(row)))
    );

export const isSaidInOwnWords = (database: Database, text: string) =>
  database
    .select({ eventId: inboxEvents.eventId })
    .from(inboxEvents)
    .where(
      and(
        isOwnWords,
        sql`instr(lower(${inboxEvents.text}), lower(${text})) > 0`
      )
    )
    .limit(1)
    .pipe(Effect.map((rows) => rows.length > 0));

const noOwnerMessageWaitsBefore = (database: Database) =>
  sql`NOT EXISTS ${database
    .select({ waiting: sql`1` })
    .from(waitingEvents)
    .where(
      and(
        eq(waitingEvents.kind, "OwnerMessage"),
        eq(waitingEvents.state, "pending"),
        lte(waitingEvents.sequence, inboxEvents.sequence)
      )
    )}`;

export const ownWordsQueriesOf = (database: Database) => ({
  ownWordsBefore: (eventId: string, count: number) =>
    newestOwnWords(
      database,
      lt(inboxEvents.sequence, sequenceOf(database, eventId)),
      count
    ),
  newestOwnWordsThrough: (eventId: string, count: number) =>
    newestOwnWords(
      database,
      lte(inboxEvents.sequence, sequenceOf(database, eventId)),
      count
    ),
  settledOwnWordsAfter: (sequence: number) =>
    database
      .select(columns)
      .from(inboxEvents)
      .where(
        and(
          isOwnWords,
          gt(inboxEvents.sequence, sequence),
          noOwnerMessageWaitsBefore(database)
        )
      )
      .orderBy(asc(inboxEvents.sequence))
      .pipe(Effect.map((rows) => rows.map((row) => decodeOwnWords(row)))),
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
