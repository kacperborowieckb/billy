import type { DateTime } from "effect";
import { Clock, Effect, Option } from "effect";

import {
  briefJobChangesSection,
  planJobChangesForBrief,
} from "../background-job/untold-job-changes.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { briefCoachingFor } from "../coaching/coaching-plan.ts";
import { CoachingSignals } from "../coaching/coaching-signals.ts";
import { briefCoachingSection } from "../coaching/coaching-words.ts";
import {
  asksOwnerAboutGoal,
  briefGoalsSection,
  noBriefGoals,
  planGoalNews,
} from "../goal-plan/brief-goals.ts";
import type { BriefGoals } from "../goal-plan/brief-goals.ts";
import { profileQuestionSection } from "../night-review/profile-question-section.ts";
import { ProfileQuestions } from "../night-review/profile-questions.ts";
import {
  briefFollowUpTopicFor,
  recordBriefFollowUpAsked,
} from "../onboarding/onboarding-follow-up.ts";
import { onboardingBriefSection } from "../onboarding/onboarding-sections.ts";
import type { OnboardingTopic } from "../onboarding/onboarding-topics.ts";
import type { OwnerId } from "../owner-id.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { settleGoalHelps } from "../quiet-look/settle-goal-helps.ts";
import {
  briefSkippedRemindersSection,
  planSkippedRemindersForBrief,
} from "../reminder-check/brief-skipped-reminders.ts";
import { briefRunPromptWith } from "../schedule/brief-prompt.ts";
import {
  dailyBriefOf,
  everyBriefScheduleIdOf,
  ownerContentOf,
} from "../schedule/brief.ts";
import { lateProactiveMessageText } from "../schedule/lateness.ts";
import { trustLevelOfPrompts } from "../schedule/prompt-origin.ts";
import type { RunPrompt } from "../schedule/schedule-action.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { Schedules } from "../schedule/schedules.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { OperatorMetrics } from "../tracing/operator-metrics.ts";
import { agentToolServices } from "./agent-tool-services.ts";
import { fail } from "./delivery.ts";
import { scheduledTaskInputMessage } from "./event-message.ts";
import { expiredApprovalsSection } from "./expired-approvals-section.ts";
import { completeMergedSchedules, mergedSchedulesFor } from "./fired-merge.ts";
import type { MergedSchedule } from "./fired-merge.ts";
import { lateNoticeFor } from "./fired-schedule-lateness.ts";
import { Inbox } from "./inbox.ts";
import type { ScheduleFiredEvent } from "./inbox.ts";
import { runModelTurn } from "./model-turn.ts";
import { recordDeliveredProactiveMessage } from "./proactive-delivery.ts";
import { proactiveReach } from "./proactive-reach.ts";
import {
  proactiveInstructions,
  proactiveSection,
} from "./proactive-section.ts";
import { selfStartedBudgetToday } from "./self-started-budget.ts";
import type { TurnFailure } from "./turn-failure.ts";
import type { TurnPreparation } from "./turn-preparation.ts";
import { proactiveTraceOf } from "./turn-record.ts";
import type { SideSession } from "./turn-session.ts";
import { wakeReasonOfTurn } from "./wake-reason-of-run.ts";

const uniqueNotes = <Item extends { readonly noteId: string }>(
  items: readonly Item[]
) => [...new Map(items.map((item) => [item.noteId, item])).values()];

interface ProactivePreparationInput {
  readonly behavior: BehaviorConfig;
  readonly event: ScheduleFiredEvent;
  readonly merged: readonly MergedSchedule[];
  readonly followUpTopic: OnboardingTopic | undefined;
  readonly isBrief: boolean;
  readonly hasJobChanges: boolean;
  readonly goals: BriefGoals;
  readonly skippedReminderCount: number;
}

const briefCoaching = Effect.fnUntraced(function* briefCoaching(
  timeZone: Option.Option<DateTime.TimeZone>,
  eventId: string
) {
  if (Option.isNone(timeZone)) {
    return [];
  }
  const suggestions = yield* briefCoachingFor(timeZone.value);
  const signals = yield* CoachingSignals;
  yield* signals.assign(
    suggestions.map(({ key }) => key),
    eventId
  );
  return briefCoachingSection(suggestions);
});

const briefQuestionSection = Effect.fnUntraced(function* briefQuestionSection(
  followUpTopic: OnboardingTopic | undefined,
  goals: BriefGoals,
  eventId: string
) {
  if (followUpTopic !== undefined) {
    return onboardingBriefSection(followUpTopic);
  }
  if (asksOwnerAboutGoal(goals)) {
    return [];
  }
  const questions = yield* ProfileQuestions;
  return profileQuestionSection(yield* questions.planForBrief(eventId));
});

const proactivePreparation = Effect.fnUntraced(function* proactivePreparation({
  behavior,
  event,
  merged,
  followUpTopic,
  isBrief,
  hasJobChanges,
  goals,
  skippedReminderCount,
}: ProactivePreparationInput) {
  const { notes, preferences, journal } = yield* agentToolServices;
  const proactiveMessages = yield* ProactiveMessages;
  const lateNotice = yield* lateNoticeFor(behavior, event);
  const timeZone = yield* ownerTimeZone(behavior);
  const schedules = yield* Schedules;
  const schedule = yield* schedules.byId(event.scheduleId);
  const linkedIds = Option.isSome(schedule) ? schedule.value.openLoopIds : [];
  const services = {
    notes,
    preferences,
    journal,
    proactiveMessages,
    eventId: event.eventId,
  };
  const lead = yield* proactiveReach(services, linkedIds);
  const joined = yield* Effect.all(
    merged.map(({ schedule: other }) =>
      proactiveReach(services, other.openLoopIds)
    )
  );
  const inReach = uniqueNotes(
    [lead, ...joined].flatMap((part) => part.inReach)
  );
  const mutedIds =
    linkedIds.length > 0
      ? [...new Set([lead, ...joined].flatMap((part) => part.mutedIds))]
      : lead.mutedIds;
  const plannedIds = yield* proactiveMessages.plan(
    event.eventId,
    inReach.map((note) => note.noteId)
  );
  const recentOutcomes = yield* proactiveMessages.recentOutcomesOf(plannedIds);
  return {
    situation: [
      ...(isBrief
        ? yield* briefQuestionSection(followUpTopic, goals, event.eventId)
        : []),
      ...briefJobChangesSection(hasJobChanges),
      ...briefSkippedRemindersSection(skippedReminderCount),
      ...briefGoalsSection(goals),
      proactiveSection(
        inReach.filter((note) => plannedIds.includes(note.noteId)),
        timeZone,
        { recentOutcomes, mutedOpenLoopIds: mutedIds }
      ),
      ...(yield* expiredApprovalsSection(event, timeZone)),
      ...(isBrief ? yield* briefCoaching(timeZone, event.eventId) : []),
    ],
    lateText: (text: string) =>
      lateNotice._tag === "None"
        ? text
        : lateProactiveMessageText(
            text,
            lateNotice.value.dueAt,
            lateNotice.value.timeZone
          ),
  } satisfies TurnPreparation;
});

const mergedPromptOf = (
  leadPrompt: string,
  merged: readonly MergedSchedule[]
) =>
  merged.length === 0
    ? leadPrompt
    : [
        "These prompts are due together. Write one message that covers all of them.",
        ...[
          leadPrompt,
          ...merged.map(({ schedule }) => promptOf(schedule)),
        ].map((prompt) => `- ${prompt}`),
      ].join("\n");

const promptOf = ({ action }: Schedule) =>
  action._tag === "RunPrompt" ? action.prompt : "";

interface SentProactiveMessage {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly event: ScheduleFiredEvent;
  readonly startedAt: number;
  readonly followUpTopic: OnboardingTopic | undefined;
}

export const recordProactiveMessageSent = Effect.fnUntraced(
  function* recordProactiveMessageSent(
    ownerId: OwnerId,
    eventId: string,
    latencyMillis: number
  ) {
    const metrics = yield* OperatorMetrics;
    yield* metrics.record({
      kind: "proactive_message",
      ownerId,
      eventId,
      result: "sent",
      latencyMillis,
    });
  }
);

const finishSentProactiveMessage = Effect.fnUntraced(
  function* finishSentProactiveMessage({
    ownerId,
    behavior,
    event,
    startedAt,
    followUpTopic,
  }: SentProactiveMessage) {
    const schedules = yield* Schedules;
    const { journal } = yield* agentToolServices;
    const questions = yield* ProfileQuestions;

    yield* recordBriefFollowUpAsked(journal, {
      eventId: event.eventId,
      topic: followUpTopic,
    });
    yield* questions.recordAsked(event.eventId);
    yield* recordDeliveredProactiveMessage({
      eventId: event.eventId,
      responseWindowMillis: behavior.proactiveResponseWindowMillis,
    });
    yield* completeMergedSchedules(event.eventId);
    yield* schedules.complete(event.scheduleId, event.dueAt, event.eventId);
    yield* recordProactiveMessageSent(
      ownerId,
      event.eventId,
      (yield* Clock.currentTimeMillis) - startedAt
    );
  }
);

const endUnsentProactiveMessage = Effect.fnUntraced(
  function* endUnsentProactiveMessage(
    event: ScheduleFiredEvent,
    failure: TurnFailure
  ) {
    const schedules = yield* Schedules;

    yield* completeMergedSchedules(event.eventId);
    yield* schedules.complete(event.scheduleId, event.dueAt, event.eventId);
    yield* fail(event, "proactive", failure);
  }
);

interface ProactiveRun {
  readonly ownerId: OwnerId;
  readonly behavior: BehaviorConfig;
  readonly event: ScheduleFiredEvent;
  readonly action: RunPrompt;
  readonly schedule: Schedule;
  readonly session: SideSession;
}

const briefLeadPrompt = Effect.gen(function* briefLeadPromptEffect() {
  const { journal } = yield* agentToolServices;
  const daily = yield* dailyBriefOf({ schedules: yield* Schedules, journal });
  return briefRunPromptWith(
    Option.getOrUndefined(Option.map(daily, ownerContentOf))
  );
});

export const runProactiveMessage = Effect.fnUntraced(
  function* runProactiveMessage({
    ownerId,
    behavior,
    event,
    action,
    schedule,
    session,
  }: ProactiveRun) {
    const toolServices = yield* agentToolServices;
    const inbox = yield* Inbox;
    const startedAt = yield* Clock.currentTimeMillis;
    const merged = yield* mergedSchedulesFor(behavior, event, schedule);
    const followUpTopic = yield* briefFollowUpTopicFor(
      {
        journal: toolServices.journal,
        preferences: toolServices.preferences,
        schedules: yield* Schedules,
        defaultQuietHours: behavior.quietHours,
      },
      schedule.scheduleId
    );
    const briefIds = yield* everyBriefScheduleIdOf({
      journal: toolServices.journal,
    });
    const isBrief = briefIds.has(schedule.scheduleId);
    const hasJobChanges =
      isBrief && (yield* planJobChangesForBrief(event.eventId));
    if (isBrief) {
      yield* settleGoalHelps(behavior, event.eventId);
    }
    const goals = isBrief
      ? yield* planGoalNews(event.eventId, {
          hasAnotherQuestion: followUpTopic !== undefined,
        })
      : noBriefGoals;
    const skippedReminderCount = isBrief
      ? yield* planSkippedRemindersForBrief(event.eventId)
      : 0;
    const leadPrompt = isBrief ? yield* briefLeadPrompt : action.prompt;
    const budget = yield* selfStartedBudgetToday(behavior);

    const result = yield* runModelTurn({
      ownerId,
      behavior,
      session,
      kind: {
        task: "proactive",
        event,
        inputs: [scheduledTaskInputMessage(mergedPromptOf(leadPrompt, merged))],
        instructions: [proactiveInstructions],
        tools: yield* session.toolsFor(event.eventId),
        trustLevel: trustLevelOfPrompts([
          schedule,
          ...merged.map(({ schedule: other }) => other),
        ]),
        approvals: {
          _tag: "Propose",
          origin: {
            _tag: "SideSessionRun",
            runEventId: event.eventId,
            proactiveMessageEventId: event.eventId,
          },
        },
        prepare: proactivePreparation({
          behavior,
          event,
          merged,
          followUpTopic,
          isBrief,
          hasJobChanges,
          goals,
          skippedReminderCount,
        }),
        tracesSendFailure: true,
        traceOf: (model) =>
          proactiveTraceOf({
            event,
            dailyCostBudgetUsd: budget.budgetUsd,
            costSpentBeforeUsd: budget.spentUsd,
            ...model,
          }),
      },
    });
    switch (result._tag) {
      case "Sent": {
        yield* finishSentProactiveMessage({
          ownerId,
          behavior,
          event,
          startedAt,
          followUpTopic,
        });
        yield* inbox.markDone([event]);
        break;
      }
      case "Silent": {
        yield* inbox.markDone([event]);
        break;
      }
      case "Failed":
      case "SendFailed": {
        yield* endUnsentProactiveMessage(event, result.failure);
        break;
      }
      case "Superseded":
      case "Held": {
        break;
      }
      default: {
        return result satisfies never;
      }
    }
    return wakeReasonOfTurn(result);
  }
);
