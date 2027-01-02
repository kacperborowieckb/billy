import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import type { OwnerMessage } from "../event.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { inboxEvents } from "../personal-agent/storage-schema.ts";
import { Schedules } from "../schedule/schedules.ts";
import { eventsOfFeedback } from "./events-of-feedback.ts";
import { feedbackRows } from "./feedback-schema.ts";
import type { SentFeedback } from "./sent-feedback.ts";

const answerWindow = { minutes: 10 } as const;

const isOpenQuestion = Effect.fnUntraced(function* isOpenQuestion(
  channel: OwnerMessage["channel"]
) {
  const { database } = yield* AgentStorage;
  return and(
    isNull(feedbackRows.words),
    gte(feedbackRows.answerUntil, DateTime.formatIso(yield* DateTime.now)),
    inArray(
      feedbackRows.feedbackId,
      database
        .select({ eventId: inboxEvents.eventId })
        .from(inboxEvents)
        .where(eq(inboxEvents.channel, channel))
    )
  );
});

export const openFeedbackQuestion = Effect.fnUntraced(
  function* openFeedbackQuestion(channel: OwnerMessage["channel"]) {
    const { database } = yield* AgentStorage;
    const [question] = yield* database
      .select({ feedbackId: feedbackRows.feedbackId })
      .from(feedbackRows)
      .where(yield* isOpenQuestion(channel))
      .limit(1);
    return Option.fromNullishOr(question?.feedbackId);
  }
);

export const waitForAnswer = Effect.fnUntraced(function* waitForAnswer(
  feedbackId: string
) {
  const { database } = yield* AgentStorage;
  const until = DateTime.add(yield* DateTime.now, answerWindow);
  yield* database
    .update(feedbackRows)
    .set({ answerUntil: DateTime.formatIso(until) })
    .where(eq(feedbackRows.feedbackId, feedbackId));
});

export const endFeedbackQuestion = Effect.fnUntraced(
  function* endFeedbackQuestion(channel: OwnerMessage["channel"]) {
    const { database } = yield* AgentStorage;
    yield* database
      .update(feedbackRows)
      .set({ answerUntil: null })
      .where(yield* isOpenQuestion(channel));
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
