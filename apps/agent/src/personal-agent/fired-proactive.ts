import { Clock, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { onboardingBriefSection } from "../onboarding/onboarding-sections.ts";
import {
  briefFollowUpTopicOf,
  readOnboardingFacts,
} from "../onboarding/onboarding-state.ts";
import type { OwnerId } from "../owner-id.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { briefPrompt } from "../schedule/brief-prompt.ts";
import { briefScheduleIdOf } from "../schedule/brief.ts";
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
import { proactiveTools } from "./proactive-tools.ts";
import { costSpentTodayUsd } from "./scheduled-task-budget.ts";
import type { TurnFailure } from "./turn-failure.ts";
import type { TurnPreparation } from "./turn-preparation.ts";
import { proactiveTraceOf } from "./turn-record.ts";
import type { TurnSession } from "./turn-session.ts";

const uniqueNotes = <Item extends { readonly noteId: string }>(
  items: readonly Item[]
) => [...new Map(items.map((item) => [item.noteId, item])).values()];

const proactivePreparation = Effect.fnUntraced(function* proactivePreparation(
  behavior: BehaviorConfig,
  event: ScheduleFiredEvent,
  merged: readonly MergedSchedule[]
) {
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
  const briefId = yield* briefScheduleIdOf({ journal });
  const followUpTopic = Option.contains(briefId, event.scheduleId)
    ? briefFollowUpTopicOf(
        yield* readOnboardingFacts(
          { journal, preferences, defaultQuietHours: behavior.quietHours },
          event.eventId
        )
      )
    : undefined;
  if (followUpTopic !== undefined) {
    yield* journal.append({
      _tag: "OnboardingTopicAsked",
      eventId: event.eventId,
      topic: followUpTopic,
    });
  }
  return {
    situation: [
      ...onboardingBriefSection(followUpTopic),
      proactiveSection(
        inReach.filter((note) => plannedIds.includes(note.noteId)),
        timeZone,
        { recentOutcomes, mutedOpenLoopIds: mutedIds }
      ),
      ...(yield* expiredApprovalsSection(event, timeZone)),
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
  }: SentProactiveMessage) {
    const schedules = yield* Schedules;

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
  readonly session: TurnSession;
}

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
    const briefId = yield* briefScheduleIdOf({ journal: toolServices.journal });
    const leadPrompt = Option.contains(briefId, schedule.scheduleId)
      ? briefPrompt
      : action.prompt;
    const costSpentBeforeUsd = yield* costSpentTodayUsd("proactive", behavior);

    const result = yield* runModelTurn({
      ownerId,
      behavior,
      session,
      kind: {
        task: "proactive",
        event,
        inputs: [scheduledTaskInputMessage(mergedPromptOf(leadPrompt, merged))],
        instructions: [proactiveInstructions],
        tools: proactiveTools(event.eventId, { ...toolServices, behavior }),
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
        prepare: proactivePreparation(behavior, event, merged),
        tracesSendFailure: true,
        traceOf: (model) =>
          proactiveTraceOf({
            event,
            dailyCostBudgetUsd: behavior.proactiveDailyCostBudgetUsd,
            costSpentBeforeUsd,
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
      case "Superseded": {
        break;
      }
      default: {
        return result satisfies never;
      }
    }
  }
);
