import { and, desc, eq, gte, sql } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import type { OwnerMessage } from "../event.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { inboxEvents } from "../personal-agent/storage-schema.ts";
import { Schedules } from "../schedule/schedules.ts";
import { eventsOfFeedback } from "./events-of-feedback.ts";
import { feedbackRows } from "./feedback-schema.ts";
import type { SentFeedback } from "./sent-feedback.ts";

const answerWindow = { minutes: 10 } as const;

export const openFeedbackQuestion = Effect.fnUntraced(
  function* openFeedbackQuestion(channel: OwnerMessage["channel"]) {
    const { database } = yield* AgentStorage;
    const since = DateTime.subtract(yield* DateTime.now, answerWindow);
    const [newest] = yield* database
      .select({
        feedbackId: feedbackRows.feedbackId,
        words: feedbackRows.words,
      })
      .from(feedbackRows)
      .innerJoin(inboxEvents, eq(inboxEvents.eventId, feedbackRows.feedbackId))
      .where(
        and(
          eq(inboxEvents.channel, channel),
          gte(feedbackRows.sentAt, DateTime.formatIso(since))
        )
      )
      .orderBy(desc(feedbackRows.sentAt))
      .limit(1);
    return newest?.words === null
      ? Option.some(newest.feedbackId)
      : Option.none<string>();
  }
);

const withAddedWords = (words: string) =>
  sql`coalesce(${feedbackRows.words} || char(10), '') || ${words}`;

export const keepFeedback = Effect.fnUntraced(function* keepFeedback(
  feedbackId: string,
  message: OwnerMessage,
  sent: SentFeedback
) {
  const { database } = yield* AgentStorage;
  if (sent._tag === "Answer") {
    yield* database
      .update(feedbackRows)
      .set({ words: withAddedWords(sent.words) })
      .where(eq(feedbackRows.feedbackId, sent.feedbackId));
    return;
  }
  yield* database.insert(feedbackRows).values({
    feedbackId,
    sentAt: DateTime.formatIso(yield* DateTime.now),
    words: sent.words ?? null,
    eventIds: yield* eventsOfFeedback(message),
  });
});

export const newestFeedback = Effect.gen(function* newestFeedbackEffect() {
  const { database } = yield* AgentStorage;
  return yield* database
    .select()
    .from(feedbackRows)
    .orderBy(desc(feedbackRows.sentAt));
});

export const closeFeedback = Effect.fnUntraced(function* closeFeedback(
  feedbackId: string
) {
  const { database } = yield* AgentStorage;
  const closed = yield* database
    .delete(feedbackRows)
    .where(eq(feedbackRows.feedbackId, feedbackId))
    .returning({ feedbackId: feedbackRows.feedbackId });
  yield* (yield* Schedules).rearmWithoutFailing;
  return closed.length > 0;
});
