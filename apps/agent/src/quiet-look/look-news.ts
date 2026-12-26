import { DateTime } from "effect";

import { goalJobKinds } from "../goal-lesson/goal-lesson-values.ts";
import { openHelpKindsOf } from "../goal-lesson/goal-lesson.ts";
import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import { hasRunningJob } from "../goal-work/choose-goal-job.ts";
import type { JobsByGoal } from "../goal-work/goal-jobs.ts";
import {
  failedRunToTryAgain,
  runsSinceChange,
} from "../goal-work/goal-runs.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { Note } from "../notes/notes.ts";
import { localTimeOf } from "../time/local-time.ts";
import { startOfLocalDay } from "../time/start-of-local-day.ts";
import type { WorkLogEntry } from "../work-log/work-log-entry.ts";
import { calendarConnection } from "./calendar-events.ts";
import type { CalendarEvent } from "./calendar-events.ts";
import type { GoalHelp } from "./goal-help.ts";
import {
  daysBetweenLooksAtAnUnchangedGoal,
  daysBetweenLooksAtARepeatingEvent,
} from "./quiet-look-values.ts";
import type { LookSubject, SeenSubject } from "./quiet-looks.ts";

export interface LookNews extends LookSubject {
  readonly about: "goal" | "answer" | "event" | "task";
  readonly goalPlanId?: string;
  readonly sourceId: string;
  readonly text: string;
  readonly when?: string;
  readonly trustLevel: TrustLevel;
  readonly ownAccount?: string;
}

export interface LookSources {
  readonly plans: readonly GoalPlan[];
  readonly helps: readonly GoalHelp[];
  readonly jobsByGoal: JobsByGoal;
  readonly runs: readonly WorkLogEntry[];
  readonly openLoops: readonly Note[];
  readonly events: readonly CalendarEvent[];
  readonly seen: ReadonlyMap<string, SeenSubject>;
  readonly now: DateTime.Utc;
  readonly timeZone: DateTime.TimeZone.Named;
  readonly webSearchIsOn: boolean;
}

export const planSubjectOf = ({
  goalPlanId,
  version,
}: Pick<GoalPlan, "goalPlanId" | "version">): LookSubject => ({
  subject: `plan:${goalPlanId}`,
  state: `version ${version}`,
});

const planNews = (plan: GoalPlan): LookNews => ({
  ...planSubjectOf(plan),
  about: "goal",
  goalPlanId: plan.goalPlanId,
  sourceId: plan.goalPlanId,
  text: "Billy has not looked at this goal as it is now.",
  trustLevel: "owner",
});

const mayGetAJob = (plan: GoalPlan, { helps, now }: LookSources) => {
  const open = openHelpKindsOf(plan, { helps, now });
  return goalJobKinds.some((kind) => open.includes(kind));
};

const retryNews = (
  plan: GoalPlan,
  sources: LookSources
): readonly LookNews[] => {
  const { goalPlanId } = plan;
  const failed = failedRunToTryAgain(runsSinceChange(plan, sources.runs));
  return failed !== undefined &&
    !hasRunningJob(plan, sources) &&
    mayGetAJob(plan, sources) &&
    DateTime.isLessThan(
      DateTime.makeUnsafe(failed.recordedAt),
      startOfLocalDay(sources.now, sources.timeZone)
    )
    ? [
        {
          subject: `research:${goalPlanId}`,
          state: failed.recordedAt,
          about: "goal",
          goalPlanId,
          sourceId: goalPlanId,
          text: "The work of Billy for this goal failed on an earlier day. Billy can try it once more.",
          trustLevel: "owner",
        },
      ]
    : [];
};

const answerNews = ({
  helpId,
  goalPlanId,
  text,
  trustLevel,
}: GoalHelp): LookNews => ({
  subject: `help:${helpId}`,
  state: "yes",
  about: "answer",
  goalPlanId,
  sourceId: helpId,
  text: `The Owner tapped Yes under: ${text}`,
  trustLevel,
});

const startsWithinADay = (time: DateTime.Utc, now: DateTime.Utc) =>
  DateTime.isLessThan(time, DateTime.add(now, { days: 1 }));

const repeatingState = "repeats";

const eventStateOf = (
  { repeats, startsAt }: CalendarEvent,
  now: DateTime.Utc
) => {
  if (repeats) {
    return repeatingState;
  }
  return `${startsWithinADay(startsAt, now) ? "near" : "ahead"} ${DateTime.formatIso(startsAt)}`;
};

const eventNews = (
  event: CalendarEvent,
  { now, timeZone }: LookSources
): LookNews => ({
  subject: `event:${event.id}`,
  state: eventStateOf(event, now),
  about: "event",
  sourceId: event.id,
  text: event.summary,
  when: localTimeOf(event.startsAt, timeZone),
  trustLevel: "untrusted",
  ownAccount: calendarConnection,
});

const dueAtOf = ({ openLoop }: Note) =>
  openLoop?._tag === "Open" ? openLoop.dueAt : undefined;

const taskNews = (note: Note, { now, timeZone }: LookSources): LookNews => {
  const dueAt = dueAtOf(note);
  return {
    subject: `task:${note.noteId}`,
    state:
      dueAt !== undefined && startsWithinADay(dueAt, now)
        ? `due ${DateTime.formatIso(dueAt)}`
        : "open",
    about: "task",
    sourceId: note.noteId,
    text: note.text,
    ...(dueAt === undefined ? {} : { when: localTimeOf(dueAt, timeZone) }),
    trustLevel: note.trustLevel,
  };
};

const daysUntilNewsAgain = ({ about, state }: LookNews) => {
  if (about === "goal") {
    return daysBetweenLooksAtAnUnchangedGoal;
  }
  return state === repeatingState
    ? daysBetweenLooksAtARepeatingEvent
    : undefined;
};

const isNews = (news: LookNews, sources: LookSources) => {
  const seen = sources.seen.get(news.subject);
  if (seen === undefined || seen.state !== news.state) {
    return true;
  }
  const days = daysUntilNewsAgain(news);
  return (
    days !== undefined &&
    !DateTime.isGreaterThan(
      DateTime.add(DateTime.makeUnsafe(seen.seenAt), { days }),
      sources.now
    )
  );
};

export const lookNewsOf = (sources: LookSources): readonly LookNews[] => {
  const { plans, helps, openLoops, events } = sources;
  if (plans.length === 0) {
    return [];
  }
  const planIds = new Set(plans.map(({ goalPlanId }) => goalPlanId));
  return [
    ...plans.flatMap((plan) => retryNews(plan, sources)),
    ...plans.map(planNews),
    ...helps
      .filter(
        ({ goalPlanId, kind, answer }) =>
          planIds.has(goalPlanId) && kind === "question" && answer === "yes"
      )
      .map(answerNews),
    ...events.map((event) => eventNews(event, sources)),
    ...openLoops.map((note) => taskNews(note, sources)),
  ].filter((news) => isNews(news, sources));
};
