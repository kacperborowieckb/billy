import { DateTime } from "effect";

import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import type { GoalHelp } from "../quiet-look/goal-help.ts";
import {
  daysKindStops,
  notUsefulBeforeStop,
  selfStartedKinds,
} from "./goal-lesson-values.ts";
import type { SelfStartedKind } from "./goal-lesson-values.ts";
import { helpRuleOf } from "./help-rule.ts";
import type { HelpRule } from "./help-rule.ts";

export interface ClearLabel {
  readonly label: "useful" | "not_useful";
  readonly labelledAt: string;
}

export type GoalLesson =
  | { readonly _tag: "New" }
  | { readonly _tag: "OwnMessage"; readonly usefulAt: string }
  | {
      readonly _tag: "Stopped";
      readonly since: string;
      readonly until: DateTime.Utc;
    }
  | { readonly _tag: "StoppedByOwner"; readonly at: string };

interface LabelCount {
  readonly usefulAt?: string;
  readonly notUsefulInARow: number;
  readonly stoppedAt?: string;
}

const nothingCounted: LabelCount = { notUsefulInARow: 0 };

const endOfStop = (stoppedAt: string) =>
  DateTime.add(DateTime.makeUnsafe(stoppedAt), { days: daysKindStops });

const isInStop = (stoppedAt: string, time: DateTime.Utc) =>
  DateTime.isLessThan(time, endOfStop(stoppedAt));

const countLabel = (
  count: LabelCount,
  { label, labelledAt }: ClearLabel
): LabelCount => {
  if (
    count.stoppedAt !== undefined &&
    isInStop(count.stoppedAt, DateTime.makeUnsafe(labelledAt))
  ) {
    return count;
  }
  const open = count.stoppedAt === undefined ? count : nothingCounted;
  if (label === "useful") {
    return { usefulAt: labelledAt, notUsefulInARow: 0 };
  }
  const notUsefulInARow = open.notUsefulInARow + 1;
  return {
    ...open,
    notUsefulInARow,
    ...(notUsefulInARow < notUsefulBeforeStop ? {} : { stoppedAt: labelledAt }),
  };
};

const countLabels = (oldestFirst: readonly ClearLabel[]) => {
  let count = nothingCounted;
  for (const label of oldestFirst) {
    count = countLabel(count, label);
  }
  return count;
};

export const lessonOf = (
  oldestFirst: readonly ClearLabel[],
  rule: HelpRule | undefined,
  now: DateTime.Utc
): GoalLesson => {
  if (rule?.rule === "stopped") {
    return { _tag: "StoppedByOwner", at: rule.at };
  }
  const { usefulAt, stoppedAt } = countLabels(
    oldestFirst.filter(
      ({ labelledAt }) => rule === undefined || labelledAt > rule.at
    )
  );
  if (stoppedAt !== undefined) {
    return isInStop(stoppedAt, now)
      ? { _tag: "Stopped", since: stoppedAt, until: endOfStop(stoppedAt) }
      : { _tag: "New" };
  }
  return usefulAt === undefined
    ? { _tag: "New" }
    : { _tag: "OwnMessage", usefulAt };
};

const clearLabelsOf = (
  helps: readonly GoalHelp[],
  goalPlanId: string,
  kind: SelfStartedKind
) =>
  helps
    .filter(
      (help) => help.goalPlanId === goalPlanId && help.selfStartedKind === kind
    )
    .flatMap(({ label, labelledAt }): ClearLabel[] =>
      label === undefined || label === "unclear" || labelledAt === undefined
        ? []
        : [{ label, labelledAt }]
    )
    .toSorted((left, right) => left.labelledAt.localeCompare(right.labelledAt));

type PlanWithRules = Pick<GoalPlan, "goalPlanId" | "helpRules">;

export interface HelpSoFar {
  readonly helps: readonly GoalHelp[];
  readonly now: DateTime.Utc;
}

export const lessonOfKind = (
  { goalPlanId, helpRules }: PlanWithRules,
  kind: SelfStartedKind,
  { helps, now }: HelpSoFar
) =>
  lessonOf(
    clearLabelsOf(helps, goalPlanId, kind),
    helpRuleOf(helpRules, kind),
    now
  );

export const isStopped = ({ _tag }: GoalLesson) =>
  _tag === "Stopped" || _tag === "StoppedByOwner";

export const openHelpKindsOf = (plan: PlanWithRules, soFar: HelpSoFar) =>
  selfStartedKinds.filter(
    (kind) => !isStopped(lessonOfKind(plan, kind, soFar))
  );
