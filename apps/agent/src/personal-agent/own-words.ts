import { and, desc, eq, isNull, lt } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";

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

interface OwnWordsQuery {
  readonly beforeEventId: Option.Option<string>;
  readonly exceptEventIds: readonly string[];
  readonly count: number;
}

export const ownWordsQueryOf =
  (database: Database) =>
  ({ beforeEventId, exceptEventIds, count }: OwnWordsQuery) =>
    database
      .select({
        eventId: inboxEvents.eventId,
        sequence: inboxEvents.sequence,
        text: inboxEvents.text,
        sentAt: inboxEvents.sentAt,
      })
      .from(inboxEvents)
      .where(
        and(
          eq(inboxEvents.kind, "OwnerMessage"),
          isNull(inboxEvents.forwardOrigin),
          beforeEventId.pipe(
            Option.map((eventId) =>
              lt(
                inboxEvents.sequence,
                database
                  .select({ sequence: inboxEvents.sequence })
                  .from(inboxEvents)
                  .where(eq(inboxEvents.eventId, eventId))
              )
            ),
            Option.getOrUndefined
          )
        )
      )
      .orderBy(desc(inboxEvents.sequence))
      .limit(count + exceptEventIds.length)
      .pipe(
        Effect.map((rows) => {
          const excepted = new Set(exceptEventIds);
          return rows
            .filter((row) => !excepted.has(row.eventId))
            .slice(0, count)
            .toReversed()
            .map((row) => decodeOwnWords(row));
        })
      );
