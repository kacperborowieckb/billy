import { and, desc, eq, gte, isNull } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import type { OwnerMessage } from "../event.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { eventsOfFeedback } from "./events-of-feedback.ts";
import { feedbackRows } from "./feedback-schema.ts";
import type { SentFeedback } from "./sent-feedback.ts";

const answerWindow = { minutes: 10 } as const;

export const openFeedbackQuestion = Effect.gen(
  function* openFeedbackQuestionEffect() {
    const { database } = yield* AgentStorage;
    const since = DateTime.subtract(yield* DateTime.now, answerWindow);
    const [question] = yield* database
      .select({ feedbackId: feedbackRows.feedbackId })
      .from(feedbackRows)
      .where(
        and(
          isNull(feedbackRows.words),
          gte(feedbackRows.sentAt, DateTime.formatIso(since))
        )
      )
      .orderBy(desc(feedbackRows.sentAt))
      .limit(1);
    return Option.fromNullishOr(question?.feedbackId);
  }
);

export const keepFeedback = Effect.fnUntraced(function* keepFeedback(
  feedbackId: string,
  message: OwnerMessage,
  sent: SentFeedback
) {
  const { database } = yield* AgentStorage;
  if (sent._tag === "Answer") {
    yield* database
      .update(feedbackRows)
      .set({ words: sent.words })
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
  return closed.length > 0;
});
