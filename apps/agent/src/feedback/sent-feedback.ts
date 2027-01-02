import { Effect, Option } from "effect";

import type { Event, OwnerMessage } from "../event.ts";
import { openFeedbackQuestion } from "./feedback-store.ts";
import { feedbackCommand } from "./feedback-text.ts";

export type SentFeedback =
  | { readonly _tag: "Command"; readonly words: string | undefined }
  | {
      readonly _tag: "Answer";
      readonly feedbackId: string;
      readonly words: string;
    };

export interface MessageWithoutFeedback {
  readonly event: Event;
  readonly feedback: SentFeedback | undefined;
}

const commandPattern = /^\/feedback(?:@\w+)?(?:\s+(?<words>[\s\S]+))?$/iu;

const isOwnText = ({ forwardOrigin, fileRefusal }: OwnerMessage) =>
  forwardOrigin === undefined && fileRefusal === undefined;

const commandIn = (text: string): SentFeedback | undefined => {
  const found = commandPattern.exec(text.trim());
  return found === null
    ? undefined
    : { _tag: "Command", words: found.groups?.["words"] };
};

export const isFeedbackCommand = (event: Event) =>
  event._tag === "OwnerMessage" &&
  isOwnText(event) &&
  commandIn(event.text) !== undefined;

const answerIn = Effect.fnUntraced(function* answerIn({
  channel,
  text,
}: OwnerMessage) {
  const words = text.trim();
  if (words === "" || words.startsWith("/")) {
    return;
  }
  const question = yield* openFeedbackQuestion(channel);
  return Option.isNone(question)
    ? undefined
    : ({
        _tag: "Answer",
        feedbackId: question.value,
        words,
      } satisfies SentFeedback);
});

export const withoutFeedback = Effect.fnUntraced(function* withoutFeedback(
  event: Event
) {
  const untouched: MessageWithoutFeedback = { event, feedback: undefined };
  if (event._tag !== "OwnerMessage" || !isOwnText(event)) {
    return untouched;
  }
  const feedback = commandIn(event.text) ?? (yield* answerIn(event));
  return feedback === undefined
    ? untouched
    : ({
        event: { ...event, text: feedbackCommand },
        feedback,
      } satisfies MessageWithoutFeedback);
});
