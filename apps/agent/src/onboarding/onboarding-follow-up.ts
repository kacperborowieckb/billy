import { Effect, Option } from "effect";

import { briefScheduleIdOf } from "../schedule/brief.ts";
import {
  briefFollowUpTopicOf,
  readOnboardingFacts,
} from "./onboarding-state.ts";
import type { OnboardingServices } from "./onboarding-state.ts";
import type { OnboardingTopic } from "./onboarding-topics.ts";

export const briefFollowUpTopicFor = Effect.fnUntraced(
  function* briefFollowUpTopicFor(
    services: OnboardingServices,
    scheduleId: string
  ) {
    const briefId = yield* briefScheduleIdOf(services);
    return Option.contains(briefId, scheduleId)
      ? briefFollowUpTopicOf(yield* readOnboardingFacts(services))
      : undefined;
  }
);

export const recordBriefFollowUpAsked = Effect.fnUntraced(
  function* recordBriefFollowUpAsked(
    journal: OnboardingServices["journal"],
    { eventId, topic }: { eventId: string; topic: OnboardingTopic | undefined }
  ) {
    const alreadyRecorded = (yield* journal.readOfKind(
      "OnboardingTopicAsked"
    )).some((entry) => entry.record.eventId === eventId);
    if (topic !== undefined && !alreadyRecorded) {
      yield* journal.append({ _tag: "OnboardingTopicAsked", eventId, topic });
    }
  }
);
