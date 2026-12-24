import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import type { WorkLogEntry } from "../work-log/work-log-entry.ts";
import { runOutcomeText } from "../work-log/work-log-values.ts";

export const failuresBeforeRest = 2;

export const runsInALook = 3;

export const hiddenWorkText =
  "Its text used outside text, so it is not shown here.";

type EndOfRun = Pick<
  WorkLogEntry,
  "outcome" | "recordedAt" | "subject" | "text" | "trust"
>;

export const runsSinceChange = <Run extends EndOfRun>(
  { goalPlanId, changedAt }: Pick<GoalPlan, "changedAt" | "goalPlanId">,
  newestFirst: readonly Run[]
): readonly Run[] =>
  newestFirst.filter(
    ({ subject, recordedAt }) =>
      subject.id === goalPlanId && recordedAt >= changedAt
  );

export const failedRunToTryAgain = (
  newestFirst: readonly EndOfRun[]
): EndOfRun | undefined => {
  const other = newestFirst.findIndex(({ outcome }) => outcome !== "failed");
  const failures = newestFirst.slice(0, other === -1 ? undefined : other);
  return failures.length < failuresBeforeRest ? failures[0] : undefined;
};

export const workLineOf = ({
  outcome,
  text,
  trust,
}: Pick<WorkLogEntry, "outcome" | "text" | "trust">) => {
  const shown = trust.trustLevel === "owner" ? text : hiddenWorkText;
  return [
    ...(outcome === null ? [] : [`${runOutcomeText[outcome]}.`]),
    ...(text === null || shown === null ? [] : [shown]),
  ].join(" ");
};
