import { DateTime, Schema } from "effect";

import type { GoalJobKind } from "../goal-lesson/goal-lesson-values.ts";
import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import { workLineOf } from "../goal-work/goal-runs.ts";
import { goalForModel, goalIdOf } from "../quiet-look/look-request.ts";
import { localTimeOf } from "../time/local-time.ts";
import type { WorkLogEntry } from "../work-log/work-log-entry.ts";
import { findingFactsOf } from "./finding-facts.ts";
import type { PlannedJob } from "./planned-job.ts";
import { PlanningRequestSchema } from "./planning-request-schema.ts";

const encodePlanningRequest = Schema.encodeSync(
  Schema.fromJsonString(PlanningRequestSchema)
);

export interface PlanningFacts {
  readonly plan: GoalPlan;
  readonly kinds: readonly GoalJobKind[];
  readonly entries: readonly WorkLogEntry[];
  readonly missed: PlannedJob | undefined;
  readonly stopped: readonly PlannedJob[];
}

interface PlanningTime {
  readonly now: DateTime.Utc;
  readonly timeZone: DateTime.TimeZone.Named;
}

const shownOf = (planned: readonly PlannedJob[]) =>
  planned.filter(({ trust }) => trust.trustLevel === "owner");

export const shownPlannedJobsOf = ({
  missed,
  stopped,
}: Pick<PlanningFacts, "missed" | "stopped">) =>
  shownOf(missed === undefined ? stopped : [missed, ...stopped]);

export const isFinding = ({ kind }: Pick<WorkLogEntry, "kind">) =>
  kind === "found";

export const planningRequestText = (
  { plan, kinds, entries, missed, stopped }: PlanningFacts,
  { now, timeZone }: PlanningTime
) => {
  const at = ({ recordedAt }: WorkLogEntry) =>
    localTimeOf(DateTime.makeUnsafe(recordedAt), timeZone);
  const [shownMissed] = shownOf(missed === undefined ? [] : [missed]);
  return encodePlanningRequest({
    now: localTimeOf(now, timeZone),
    goal: goalForModel(goalIdOf(0), plan),
    mayGet: kinds,
    work: entries
      .filter((entry) => !isFinding(entry))
      .map((entry) => ({
        at: at(entry),
        kind: entry.kind,
        text: workLineOf(entry),
      })),
    findings: entries.filter(isFinding).map((entry) => ({
      id: entry.entryId,
      at: at(entry),
      isNew: entry.isNew === true,
      ...findingFactsOf(entry),
    })),
    ...(shownMissed === undefined ? {} : { missedTask: shownMissed.task }),
    stoppedTasks: shownOf(stopped).map(({ task }) => task),
  });
};
