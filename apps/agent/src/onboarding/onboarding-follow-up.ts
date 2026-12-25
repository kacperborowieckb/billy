import { Effect } from "effect";

import { everyBriefScheduleIdOf } from "../schedule/brief.ts";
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
    const briefIds = yield* everyBriefScheduleIdOf(services);
    return briefIds.has(scheduleId)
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
