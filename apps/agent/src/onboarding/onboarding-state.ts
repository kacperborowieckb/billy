import { Effect, Option } from "effect";

import type { Journal } from "../journal/journal.ts";
import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { briefScheduleIdOf } from "../schedule/brief.ts";
import type { Schedules } from "../schedule/schedules.ts";
import type { QuietHours } from "../time/quiet-hours.ts";
import { briefTopics, conversationTopics } from "./onboarding-topics.ts";
import type { OnboardingTopic } from "./onboarding-topics.ts";

export interface OnboardingFacts {
  readonly endedTopics: ReadonlySet<OnboardingTopic>;
  readonly askedTopics: ReadonlySet<OnboardingTopic>;
  readonly hasStoredTimeZone: boolean;
  readonly hasStoredQuietHours: boolean;
  readonly hasActiveBrief: boolean;
}

const isEnded = (topic: OnboardingTopic, facts: OnboardingFacts) =>
  facts.endedTopics.has(topic) ||
  (topic === "rhythm" && facts.hasStoredTimeZone && facts.hasStoredQuietHours);

const isOpen = (facts: OnboardingFacts) => (topic: OnboardingTopic) =>
  !isEnded(topic, facts);

export const pendingTopicsOf = (facts: OnboardingFacts) =>
  [...conversationTopics, ...briefTopics].filter(isOpen(facts));

const rhythmIsOpen = (facts: OnboardingFacts) =>
  conversationTopics.some(isOpen(facts));

export const pendingConversationTopicsOf = (facts: OnboardingFacts) => {
  if (rhythmIsOpen(facts)) {
    return conversationTopics.filter(isOpen(facts));
  }
  return facts.hasActiveBrief ? [] : briefTopics.filter(isOpen(facts));
};

export const briefFollowUpTopicOf = (facts: OnboardingFacts) =>
  rhythmIsOpen(facts)
    ? undefined
    : briefTopics.find(
        (topic) => isOpen(facts)(topic) && !facts.askedTopics.has(topic)
      );

export interface OnboardingServices {
  readonly journal: Journal["Service"];
  readonly preferences: OwnerPreferences["Service"];
  readonly schedules: Schedules["Service"];
  readonly defaultQuietHours: QuietHours;
}

const hasActiveBriefOf = Effect.fnUntraced(function* hasActiveBriefOf({
  journal,
  schedules,
}: Pick<OnboardingServices, "journal" | "schedules">) {
  const briefId = yield* briefScheduleIdOf({ journal });
  if (Option.isNone(briefId)) {
    return false;
  }
  const brief = yield* schedules.byId(briefId.value);
  return Option.isSome(brief) && brief.value.state === "active";
});

export const readOnboardingFacts = Effect.fnUntraced(
  function* readOnboardingFacts(services: OnboardingServices) {
    const { journal, preferences, defaultQuietHours } = services;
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
          record._tag === "OnboardingTopicAsked" ? [record.topic] : []
        )
      ),
      hasStoredTimeZone: Option.isSome(timeZone),
      hasStoredQuietHours: quietHours.source !== "default",
      hasActiveBrief: yield* hasActiveBriefOf(services),
    } satisfies OnboardingFacts;
  }
);
