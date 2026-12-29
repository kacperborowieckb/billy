import { DateTime, Effect, Option, Schema } from "effect";

import { learnedLessonsOf } from "../goal-lesson/learned-lessons.ts";
import { workLineOf } from "../goal-work/goal-runs.ts";
import type { NoteToolServices } from "../notes/note-tool-services.ts";
import { textForModel } from "../notes/note.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { listedJobOf } from "../planned-job/listed-planned-job.ts";
import type { PlannedJobs } from "../planned-job/planned-jobs.ts";
import type { GoalHelp } from "../quiet-look/goal-help.ts";
import type { GoalHelps } from "../quiet-look/goal-helps.ts";
import { quietLookSlots } from "../quiet-look/quiet-look-values.ts";
import { localTimeOf } from "../time/local-time.ts";
import { wakeReasonText } from "../wake-reason/wake-reason-text.ts";
import { goalSubjectOf } from "../wake-reason/wake-reason-values.ts";
import type { WakeReasons } from "../wake-reason/wake-reasons.ts";
import { workLogWith } from "../work-log/work-log-tool-names.ts";
import type { WorkLogEntryKind } from "../work-log/work-log-values.ts";
import type { WorkLog } from "../work-log/work-log.ts";
import type { GoalPlan } from "./goal-plan.ts";
import type { GoalPlans } from "./goal-plans.ts";
import { goalsToolName } from "./goals-tool-names.ts";
import { listedPlanOf } from "./listed-plan.ts";

export const goalsNotReadMessage =
  "The goals could not be read. Tell the Owner that you could not look at them.";

export const noPlannedJobText = "none";

export const listedGoalsGuide = `Tell learned, lastLooks, and the time, reason, and state of a Planned Job as facts from code, and guess no other reason. help is what you prepared and told the Owner with no answer yet: when the Owner asks for it in words, write its result. When a step says that its text is not shown, read it with ${workLogWith("list")} and the goalPlanId as subjectId.`;

const ListGoalsInput = Schema.Struct({ op: Schema.Literal("list") });

export interface ListGoalsServices extends Omit<
  RecordedToolServices,
  "eventId"
> {
  readonly goalPlans: Pick<GoalPlans["Service"], "list">;
  readonly goalHelps: Pick<GoalHelps["Service"], "all">;
  readonly plannedJobs: Pick<PlannedJobs["Service"], "newestOf" | "openOf">;
  readonly wakeReasons: Pick<WakeReasons["Service"], "newestOf">;
  readonly workLog: Pick<WorkLog["Service"], "newestOfKinds">;
  readonly ownerTimeZone: NoteToolServices["ownerTimeZone"];
}

const listedHelpOf = ({ kind, text, result, trustLevel }: GoalHelp) => ({
  kind,
  text: textForModel(trustLevel, text),
  ...(result === undefined ? {} : { result: textForModel(trustLevel, result) }),
});

const isToldAndUnanswered = ({ kind, toldAt, answer }: GoalHelp) =>
  kind !== "watch" && toldAt !== undefined && answer === undefined;

const lastLooksInList = quietLookSlots.length;

const stepsInList = quietLookSlots.length;

const doneKinds = ["done", "found"] as const satisfies WorkLogEntryKind[];

const openKinds = ["next", "failed"] as const satisfies WorkLogEntryKind[];

const endedJobStates = ["started", "missed", "stopped", "closed"] as const;

const lastLooksAt = (
  { wakeReasons }: ListGoalsServices,
  goalPlanId: string,
  timeZone: DateTime.TimeZone
) =>
  wakeReasons.newestOf(goalSubjectOf(goalPlanId), lastLooksInList).pipe(
    Effect.map((looks) =>
      looks.map(({ reason, wokeAt }) => ({
        at: localTimeOf(DateTime.makeUnsafe(wokeAt), timeZone),
        reason: wakeReasonText[reason],
      }))
    )
  );

const stepsOf = (
  { workLog }: ListGoalsServices,
  goalPlanId: string,
  kinds: readonly WorkLogEntryKind[]
) =>
  workLog
    .newestOfKinds(goalPlanId, kinds, stepsInList)
    .pipe(Effect.map((entries) => entries.map(workLineOf)));

const plannedJobsOf = Effect.fnUntraced(function* plannedJobsOf(
  { plannedJobs }: ListGoalsServices,
  goalPlanId: string,
  timeZone: DateTime.TimeZone
) {
  const open = yield* plannedJobs.openOf(goalPlanId);
  const [last] = yield* plannedJobs.newestOf(goalPlanId, endedJobStates, 1);
  return {
    plannedJob: Option.match(open, {
      onNone: () => noPlannedJobText,
      onSome: (job) => listedJobOf(job, timeZone),
    }),
    ...(last === undefined
      ? {}
      : { lastPlannedJob: listedJobOf(last, timeZone) }),
  };
});

interface ListedAt {
  readonly everyHelp: readonly GoalHelp[];
  readonly now: DateTime.Utc;
  readonly timeZone: DateTime.TimeZone;
}

const listedGoalOf = Effect.fnUntraced(function* listedGoalOf(
  services: ListGoalsServices,
  plan: GoalPlan,
  { everyHelp, now, timeZone }: ListedAt
) {
  const { goalPlanId } = plan;
  const lastLooks = yield* lastLooksAt(services, goalPlanId, timeZone);
  const doneSteps = yield* stepsOf(services, goalPlanId, doneKinds);
  const openSteps = yield* stepsOf(services, goalPlanId, openKinds);
  const help = everyHelp.filter(
    (one) => one.goalPlanId === goalPlanId && isToldAndUnanswered(one)
  );
  const learned = learnedLessonsOf(plan, everyHelp, { now, timeZone });
  return {
    ...listedPlanOf(plan),
    ...(yield* plannedJobsOf(services, goalPlanId, timeZone)),
    ...(learned.length === 0
      ? {}
      : { learned: learned.map((lesson) => ({ ...lesson })) }),
    ...(help.length === 0 ? {} : { help: help.map(listedHelpOf) }),
    ...(lastLooks.length === 0 ? {} : { lastLooks }),
    ...(doneSteps.length === 0 ? {} : { doneSteps }),
    ...(openSteps.length === 0 ? {} : { openSteps }),
  };
});

export const listGoalsTool = (services: ListGoalsServices, eventId: string) => {
  const { goalPlans, goalHelps, ownerTimeZone, progress, redactor } = services;
  return recordedTool(
    { eventId, progress, redactor },
    {
      name: goalsToolName,
      description:
        "{}: every plan, also the paused and ended ones, each with its open Planned Job, the last one, what you learned, and why you worked on the goal or stayed silent.",
      inputSchema: ListGoalsInput,
      callClass: "Read",
      failureMessage: goalsNotReadMessage,
      work: Effect.fnUntraced(function* work() {
        const plans = yield* goalPlans.list;
        const listedAt = {
          everyHelp: yield* goalHelps.all,
          now: yield* DateTime.now,
          timeZone: Option.getOrElse(yield* ownerTimeZone, () =>
            DateTime.zoneMakeOffset(0)
          ),
        };
        return {
          plans: yield* Effect.forEach(plans, (plan) =>
            listedGoalOf(services, plan, listedAt)
          ),
          ...(plans.length === 0 ? {} : { guide: listedGoalsGuide }),
        };
      }),
    }
  );
};
