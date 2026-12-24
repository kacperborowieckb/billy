import { DateTime } from "effect";

import {
  helpRow,
  journalRow,
  ownerMessageRow,
  proactiveRows,
  scheduleRow,
  usageRow,
  goalJobRow,
} from "./seed-rows.ts";
import type { SeededUsage, SeedRow } from "./seed-rows.ts";

const briefScheduleId = "seed-brief";
const lookScheduleId = "seed-look";
const coachScheduleId = "seed-coach";

const requestsByDay = [
  { day: -12, messages: 5 },
  { day: -4, messages: 4 },
  { day: 2, messages: 3 },
  { day: 9, messages: 4 },
  { day: 16, messages: 3 },
  { day: 23, messages: 4 },
];

export const goalsReportSeedOf = ({
  ownerId,
  release,
}: {
  readonly ownerId: string;
  readonly release: DateTime.Utc;
}): readonly SeedRow[] => {
  const at = (days: number, hours = 12) =>
    DateTime.formatIso(DateTime.add(release, { days, hours }));
  const requests = requestsByDay.flatMap(({ day, messages }) =>
    Array.from({ length: messages }, (_, index) =>
      ownerMessageRow({
        eventId: `request-${day}-${index}`,
        at: at(day, index),
      })
    )
  );
  return [
    goalJobRow(ownerId, "goal-job-1", at(5)),
    scheduleRow(ownerId, {
      scheduleId: briefScheduleId,
      action: "run_prompt",
      text: "Brief",
    }),
    scheduleRow(ownerId, {
      scheduleId: lookScheduleId,
      action: "quiet_look",
      text: "first",
    }),
    scheduleRow(ownerId, {
      scheduleId: coachScheduleId,
      action: "coach",
      text: "",
    }),
    journalRow(ownerId, at(-20), {
      _tag: "BriefCreated",
      eventId: "first-message",
      scheduleId: briefScheduleId,
    }),
    ownerMessageRow({ eventId: "first-message", at: at(-20) }),
    ...requests,
    ownerMessageRow({ eventId: "burst-first", at: at(-11) }),
    ownerMessageRow({ eventId: "burst-second", at: at(-11, 13) }),
    journalRow(ownerId, at(-11, 13), {
      _tag: "AnsweredByTurn",
      eventId: "burst-second",
      turnEventId: "burst-first",
    }),
    ownerMessageRow({ eventId: "answer-to-coaching", at: at(-3) }),
    ...proactiveRows({
      eventId: "coaching-before",
      scheduleId: coachScheduleId,
      at: at(-3, 11),
      kind: "coaching",
      label: "useful",
      connectedEventId: "answer-to-coaching",
    }),
    ...proactiveRows({
      eventId: "goal-1",
      scheduleId: lookScheduleId,
      at: at(3),
      kind: "goal",
      label: "useful",
      connectedEventId: "goal-answer-second",
    }),
    ownerMessageRow({ eventId: "goal-answer-first", at: at(3, 13) }),
    ownerMessageRow({ eventId: "goal-answer-second", at: at(3, 14) }),
    journalRow(ownerId, at(3, 14), {
      _tag: "AnsweredByTurn",
      eventId: "goal-answer-second",
      turnEventId: "goal-answer-first",
    }),
    ...proactiveRows({
      eventId: "goal-2",
      scheduleId: lookScheduleId,
      at: at(8),
      kind: "goal",
      label: "useful",
    }),
    ownerMessageRow({
      eventId: "late-reply-to-goal",
      at: at(12),
      repliedTo: "first-part-goal-2",
    }),
    journalRow(ownerId, at(8), {
      _tag: "ReplySent",
      eventId: "goal-2",
      channelMessageId: "sent-goal-2",
      earlierChannelMessageIds: ["first-part-goal-2"],
    }),
    ownerMessageRow({
      eventId: "late-reply-to-goal-3",
      at: at(17),
      repliedTo: "sent-goal-3",
    }),
    ...proactiveRows({
      eventId: "goal-3",
      scheduleId: lookScheduleId,
      at: at(14),
      kind: "goal",
      label: "not_useful",
    }),
    ...proactiveRows({
      eventId: "goal-4",
      scheduleId: lookScheduleId,
      at: at(20),
      kind: "goal",
      label: "unclear",
    }),
    ...proactiveRows({
      eventId: "goal-5",
      scheduleId: lookScheduleId,
      at: at(27),
      kind: null,
      label: null,
    }),
    ...proactiveRows({
      eventId: "brief-1",
      scheduleId: briefScheduleId,
      at: at(4),
      kind: "brief",
      label: "useful",
    }),
    ...proactiveRows({
      eventId: "brief-2",
      scheduleId: briefScheduleId,
      at: at(5),
      kind: "brief",
      label: "unclear",
    }),
    ...proactiveRows({
      eventId: "coaching-after",
      scheduleId: coachScheduleId,
      at: at(5, 15),
      kind: "coaching",
      label: "useful",
    }),
    helpRow({
      helpId: "own-message",
      kind: "result",
      lookEventId: "goal-1",
      messageEventId: "goal-1",
      at: at(3),
      answer: "shown",
      selfStartedKind: "research",
      label: "not_useful",
    }),
    helpRow({
      helpId: "brief-result",
      kind: "result",
      lookEventId: "quiet-look",
      messageEventId: "brief-1",
      at: at(4),
      answer: "shown",
      selfStartedKind: "research",
      label: "useful",
    }),
    helpRow({
      helpId: "brief-web-search",
      kind: "web_search",
      lookEventId: "quiet-look",
      messageEventId: "brief-1",
      at: at(4),
      answer: "no",
    }),
    helpRow({
      helpId: "brief-question",
      kind: "question",
      lookEventId: "quiet-look",
      messageEventId: "brief-2",
      at: at(5),
      answer: null,
    }),
    helpRow({
      helpId: "brief-watch",
      kind: "watch",
      lookEventId: "quiet-look",
      messageEventId: "brief-2",
      at: at(5),
      answer: "yes",
      selfStartedKind: "watch",
    }),
    helpRow({
      helpId: "draft-no-tap",
      kind: "result",
      lookEventId: "quiet-look",
      messageEventId: "brief-2",
      at: at(5),
      answer: null,
      selfStartedKind: "draft",
      label: "unclear",
    }),
    helpRow({
      helpId: "research-used-in-words",
      kind: "result",
      lookEventId: "quiet-look",
      messageEventId: "brief-2",
      at: at(6),
      answer: null,
      selfStartedKind: "research",
      label: "useful",
    }),
    helpRow({
      helpId: "brief-plan-paused",
      kind: "plan_paused",
      lookEventId: "quiet-look",
      messageEventId: "brief-2",
      at: at(5),
      answer: null,
    }),
    ...[
      {
        at: at(-5),
        task: "quiet_look",
        eventId: "before-release",
        costUsd: 9,
        tokens: [1, 0, 1],
      } as const,
      {
        at: at(4),
        task: "quiet_look",
        eventId: "goal-1",
        costUsd: 0.25,
        tokens: [10_000, 4000, 500],
      } as const,
      { at: at(4), task: "web_search", eventId: "goal-1", costUsd: 0.007 },
      {
        at: at(4),
        task: "reminder_check",
        eventId: "check-1",
        costUsd: 0.02,
        tokens: [2000, 0, 50],
      } as const,
      {
        at: at(4),
        task: "goal_planning",
        eventId: "night-1",
        costUsd: 0.01,
        tokens: [1500, 0, 100],
      } as const,
      {
        at: at(4),
        task: "memory_review",
        eventId: "night-1",
        costUsd: 0.02,
        tokens: [3000, 0, 200],
      } as const,
      {
        at: at(4),
        task: "outcome_review",
        eventId: "night-1",
        costUsd: 0.005,
        tokens: [1200, 0, 20],
      } as const,
      {
        at: at(4),
        task: "proactive",
        eventId: "brief-1",
        costUsd: 0.1,
        tokens: [23_000, 0, 80],
      } as const,
      {
        at: at(4),
        task: "proactive",
        eventId: "coaching-after",
        costUsd: 0.088,
        tokens: [21_000, 0, 60],
      } as const,
      {
        at: at(5),
        task: "proactive",
        eventId: "brief-2",
        costUsd: null,
        tokens: [40_000, 0, 1000],
      } as const,
      {
        at: at(5),
        task: "background_job",
        eventId: "goal-job-1:1",
        costUsd: 0.05,
        tokens: [5000, 2000, 400],
      } as const,
      {
        at: at(5),
        task: "web_search",
        eventId: "goal-job-1:1",
        costUsd: 0.007,
      },
      {
        at: at(5),
        task: "reply",
        eventId: "request-2-0",
        costUsd: 3,
        tokens: [20_000, 0, 100],
      } as const,
      { at: at(5), task: "web_search", eventId: "request-2-0", costUsd: 0.5 },
    ].map((usage: SeededUsage) => usageRow(ownerId, usage)),
  ];
};
