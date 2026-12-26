import { Option, Schema } from "effect";

import { letsGoLabel } from "../src/channels/telegram/owner-link-texts.ts";

export const fakeOnboardingSkipPrefix = "onboarding skip: ";

const EndedTopicSchema = Schema.fromJsonString(
  Schema.Struct({ topic: Schema.String, ended: Schema.Boolean })
);

const decodeEndedTopic = Schema.decodeUnknownOption(EndedTopicSchema);

export const isFakeOnboardingSkip = (ownerText: string) =>
  ownerText.startsWith(fakeOnboardingSkipPrefix);

export const fakeOnboardingSkipMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
  if (toolResult === undefined) {
    return {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "call-onboarding-1",
          type: "function",
          function: {
            name: "end_onboarding_topic",
            arguments: JSON.stringify({
              topic: ownerText.slice(fakeOnboardingSkipPrefix.length),
              outcome: "skipped",
            }),
          },
        },
      ],
    };
  }
  const ended = decodeEndedTopic(toolResult);
  return {
    role: "assistant",
    content:
      Option.isSome(ended) && ended.value.ended
        ? `Onboarding topic skipped: ${ended.value.topic}`
        : "Sorry, I could not skip that onboarding topic.",
  };
};

export const fakeOnboardingQuestion = "Where do you live?";

const onboardingMarker =
  "Onboarding: the Owner has not set up these topics with you yet: rhythm";

export const isFakeFirstOnboardingTurn = (
  ownerText: string,
  systemText: string
) => ownerText === letsGoLabel && systemText.includes(onboardingMarker);

export const fakeOnboardingQuestionMessage = {
  role: "assistant",
  content: fakeOnboardingQuestion,
};
