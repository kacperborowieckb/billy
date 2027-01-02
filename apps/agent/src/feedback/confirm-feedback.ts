import { Effect, Option } from "effect";

import type { OwnerMessage } from "../event.ts";
import { inChannel } from "../personal-agent/channel-of-event.ts";
import { send } from "../personal-agent/delivery.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import {
  feedbackAnsweredText,
  feedbackQuestionText,
  feedbackSavedText,
} from "./feedback-text.ts";
import type { SentFeedback } from "./sent-feedback.ts";

const confirmationOf = ({ _tag, words }: SentFeedback) => {
  if (_tag === "Answer") {
    return feedbackAnsweredText;
  }
  return words === undefined ? feedbackQuestionText : feedbackSavedText;
};

export const confirmFeedback = Effect.fnUntraced(
  function* confirmFeedback(message: OwnerMessage, sent: SentFeedback) {
    const stored = yield* (yield* Inbox).storedOwnerMessage(message);
    if (Option.isSome(stored)) {
      yield* send(stored.value, confirmationOf(sent)).pipe(
        inChannel(message.channel)
      );
    }
  },
  Effect.catchCause((cause) =>
    Effect.logError("A feedback was saved but not confirmed", cause)
  )
);
