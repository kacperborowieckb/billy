import { Effect, Option } from "effect";

import { briefScheduleIdOf } from "../schedule/brief.ts";
import {
  briefFollowUpTopicOf,
  readOnboardingFacts,
} from "./onboarding-state.ts";
import type { OnboardingServices } from "./onboarding-state.ts";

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
    services: OnboardingServices,
    { eventId, scheduleId }: { eventId: string; scheduleId: string }
  ) {
    const alreadyRecorded = (yield* services.journal.readOfKind(
      "OnboardingTopicAsked"
    )).some((entry) => entry.record.eventId === eventId);
    const topic = alreadyRecorded
      ? undefined
      : yield* briefFollowUpTopicFor(services, scheduleId);
    if (topic !== undefined) {
      yield* services.journal.append({
        _tag: "OnboardingTopicAsked",
        eventId,
        topic,
      });
    }
  }
);
