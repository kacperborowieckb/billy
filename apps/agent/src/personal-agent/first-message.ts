import { and, desc, eq, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { Effect } from "effect";

import type { FirstMessage } from "../edge/operator-contract.ts";
import { Journal, answeringTurnEventIdOf } from "../journal/journal.ts";
import { AgentStorage } from "./agent-storage.ts";
import { failedTurnOf, turnFailedEntries } from "./failed-turns.ts";
import { inboxEvents, journalEntries } from "./storage-schema.ts";

const hasSentMessage = Effect.gen(function* hasSentMessageEffect() {
  const { database } = yield* AgentStorage;
  const sent = alias(journalEntries, "sent");
  const other = alias(journalEntries, "other");
  const isFailureNoticeOrReaction = or(
    eq(other.kind, "TurnFailed"),
    and(
      eq(other.kind, "ReplyPlanned"),
      sql`json_extract(${other.record}, '$.reaction') IS NOT NULL`
    )
  );
  const rows = yield* database
    .select({ sequence: sent.sequence })
    .from(sent)
    .where(
      and(
        eq(sent.kind, "ReplySent"),
        notExists(
          database
            .select({ sequence: other.sequence })
            .from(other)
            .where(
              and(eq(other.eventId, sent.eventId), isFailureNoticeOrReaction)
            )
        )
      )
    )
    .limit(1);
  return rows.length > 0;
});

const newestOwnerMessage = Effect.gen(function* newestOwnerMessageEffect() {
  const { database } = yield* AgentStorage;
  const rows = yield* database
    .select({ eventId: inboxEvents.eventId, state: inboxEvents.state })
    .from(inboxEvents)
    .where(eq(inboxEvents.kind, "OwnerMessage"))
    .orderBy(desc(inboxEvents.sequence))
    .limit(1);
  return rows.at(0);
});

const newestFailureOf = Effect.fnUntraced(function* newestFailureOf(
  eventId: string
) {
  const journal = yield* Journal;
  const turnEventId =
    answeringTurnEventIdOf(yield* journal.readForEvent(eventId)) ?? eventId;
  const failed = turnFailedEntries(yield* journal.readForEvent(turnEventId)).at(
    -1
  );
  return failed === undefined ? null : yield* failedTurnOf(failed);
});

export const firstMessage = Effect.fnUntraced(function* firstMessage() {
  const message = yield* newestOwnerMessage;
  if (yield* hasSentMessage) {
    return { state: "sent" } satisfies FirstMessage;
  }
  return message === undefined || message.state === "pending"
    ? ({ state: "waiting" } satisfies FirstMessage)
    : ({
        state: "failed",
        failure: yield* newestFailureOf(message.eventId),
      } satisfies FirstMessage);
});
