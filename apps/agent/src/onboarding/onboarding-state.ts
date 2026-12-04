import { Effect } from "effect";

import type { Journal } from "../journal/journal.ts";
import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { QuietHours } from "../time/quiet-hours.ts";
import { briefTopics, conversationTopics } from "./onboarding-topics.ts";
import type { OnboardingTopic } from "./onboarding-topics.ts";

export interface OnboardingFacts {
  readonly endedTopics: ReadonlySet<OnboardingTopic>;
  readonly askedTopics: ReadonlySet<OnboardingTopic>;
  readonly hasStoredTimeZone: boolean;
  readonly hasStoredQuietHours: boolean;
}

const isAnswered = (topic: OnboardingTopic, facts: OnboardingFacts) =>
  facts.endedTopics.has(topic) ||
  (topic === "rhythm" && facts.hasStoredTimeZone && facts.hasStoredQuietHours);

export const pendingTopicsOf = (facts: OnboardingFacts) =>
  [...conversationTopics, ...briefTopics].filter(
    (topic) => !isAnswered(topic, facts)
  );

export const pendingConversationTopicsOf = (facts: OnboardingFacts) =>
  pendingTopicsOf(facts).filter((topic) => conversationTopics.includes(topic));

export const briefFollowUpTopicOf = (facts: OnboardingFacts) => {
  const pending = pendingTopicsOf(facts);
  return pending.some((topic) => conversationTopics.includes(topic))
    ? undefined
    : pending.find(
        (topic) => briefTopics.includes(topic) && !facts.askedTopics.has(topic)
      );
};

interface OnboardingServices {
  readonly journal: Journal["Service"];
  readonly preferences: OwnerPreferences["Service"];
  readonly defaultQuietHours: QuietHours;
}

export const readOnboardingFacts = Effect.fnUntraced(
  function* readOnboardingFacts(
    { journal, preferences, defaultQuietHours }: OnboardingServices,
    currentEventId: string | undefined
  ) {
    const ended = yield* journal.readOfKind("OnboardingTopicEnded");
    const asked = yield* journal.readOfKind("OnboardingTopicAsked");
    const quietHours = yield* preferences.quietHours(defaultQuietHours);
    const timeZone = yield* preferences.timeZone;
    return {
      endedTopics: new Set(
        ended.flatMap(({ record }) =>
          record._tag === "OnboardingTopicEnded" ? [record.topic] : []
        )
      ),
      askedTopics: new Set(
        asked.flatMap(({ record }) =>
          record._tag === "OnboardingTopicAsked" &&
          record.eventId !== currentEventId
            ? [record.topic]
            : []
        )
      ),
      hasStoredTimeZone: timeZone._tag === "Some",
      hasStoredQuietHours: quietHours.source !== "default",
    } satisfies OnboardingFacts;
  }
);
