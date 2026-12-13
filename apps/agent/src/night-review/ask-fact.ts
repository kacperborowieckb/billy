import { Effect } from "effect";

import type { AskFact } from "./ask-fact-change.ts";
import type { MemoryInReview } from "./memory-change-check.ts";
import { ProfileQuestions } from "./profile-questions.ts";

export const askFact = Effect.fnUntraced(function* askFact(
  { messages, profileFacts }: MemoryInReview,
  change: AskFact
) {
  const questions = yield* ProfileQuestions;
  const message = messages.get(change.message);
  const fact = profileFacts.get(change.profileFact);
  if (
    message === undefined ||
    fact === undefined ||
    message.event.receivedAt <= fact.addedAt
  ) {
    return false;
  }
  return yield* questions.open({
    entryId: fact.entryId,
    turnEventId: message.turnEventId,
  });
});
