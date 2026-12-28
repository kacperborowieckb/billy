import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ownerLinkKinds } from "../channels/telegram/owner-link.ts";
import { telegramChannelName } from "../channels/telegram/telegram-channel.ts";
import { Journal } from "../journal/journal.ts";
import { endsOnboarding } from "../onboarding/end-onboarding-tool.ts";
import { onboardingQuestion } from "../onboarding/onboarding-question.ts";
import { onboardingSection } from "../onboarding/onboarding-section.ts";
import { requestConnectOfOnboardingServices } from "../onboarding/onboarding-services.ts";
import {
  isOnboardingOpen,
  maxOnboardingQuestions,
  onboardingState,
} from "../onboarding/onboarding-state.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { dailyBriefOf } from "../schedule/brief.ts";
import { Schedules } from "../schedule/schedules.ts";
import { localClockOf } from "../time/local-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { AgentStorage } from "./agent-storage.ts";
import { send } from "./delivery.ts";
import type { InboxEvent, OwnerMessageEvent } from "./inbox.ts";
import { TurnProgress } from "./turn-progress.ts";
import { ownerMessageRecovery, settleFromJournal } from "./turn-recovery.ts";

export const startsOnboarding = (
  event: InboxEvent
): event is OwnerMessageEvent =>
  event._tag === "OwnerMessage" &&
  event.channel === telegramChannelName &&
  ownerLinkKinds.some((kind) => event.channelUpdateId.startsWith(`${kind}:`));

const recordQuestion = Effect.fnUntraced(function* recordQuestion(
  eventId: string
) {
  const journal = yield* Journal;
  const isRecorded = (yield* journal.readForEvent(eventId)).some(
    ({ record }) => record._tag === "OnboardingQuestionAsked"
  );
  if (!isRecorded) {
    yield* journal.append({ _tag: "OnboardingQuestionAsked", eventId });
  }
});

export const startOnboarding = Effect.fnUntraced(function* startOnboarding(
  event: OwnerMessageEvent
) {
  const recovery = ownerMessageRecovery([event]);
  yield* recordQuestion(event.eventId);
  if ((yield* settleFromJournal(event, recovery)) === "unanswered") {
    yield* send(event, onboardingQuestion);
    yield* settleFromJournal(event, recovery);
  }
});

const briefTime = Effect.gen(function* briefTimeEffect() {
  const brief = yield* dailyBriefOf({
    schedules: yield* Schedules,
    journal: yield* Journal,
  });
  return brief.pipe(
    Option.filter(({ state }) => state === "active"),
    Option.flatMap(({ nextDueAt, repeat }) =>
      Option.fromNullishOr(repeat).pipe(
        Option.map(({ timeZone }) => localClockOf(nextDueAt, timeZone))
      )
    )
  );
});

export const openOnboardingSection = Effect.fnUntraced(
  function* openOnboardingSection(
    behavior: Pick<BehaviorConfig, "defaultTimeZone" | "quietHours">
  ) {
    const state = yield* onboardingState;
    if (!isOnboardingOpen(state)) {
      return [];
    }
    const preferences = yield* OwnerPreferences;
    return [
      onboardingSection({
        questionsAsked: state.questionsAsked,
        timeZone: yield* ownerTimeZone(behavior),
        now: yield* DateTime.now,
        quietHours: (yield* preferences.quietHours(behavior.quietHours))
          .quietHours,
        briefTime: yield* briefTime,
      }),
    ];
  }
);

export const advanceOnboardingAfterReply = Effect.fnUntraced(
  function* advanceOnboardingAfterReply({ eventId }: OwnerMessageEvent) {
    const state = yield* onboardingState;
    if (!isOnboardingOpen(state)) {
      return;
    }
    const steps = yield* (yield* TurnProgress).completedFor(eventId);
    if (
      state.questionsAsked < maxOnboardingQuestions &&
      !endsOnboarding(steps)
    ) {
      yield* recordQuestion(eventId);
      return;
    }
    const { database } = yield* AgentStorage;
    const journal = yield* Journal;
    yield* database.transaction(() =>
      journal
        .append({ _tag: "OnboardingEnded", eventId })
        .pipe(Effect.andThen(requestConnectOfOnboardingServices(eventId)))
    );
  }
);
