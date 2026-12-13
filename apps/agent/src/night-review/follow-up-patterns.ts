import { DateTime } from "effect";

import {
  minDaysInEachGroup,
  minEffectShare,
  patternDays,
} from "../coaching/pattern-signals.ts";
import { followUpGroups, partsOfDay } from "./follow-up-habit-values.ts";
import type {
  DayKind,
  FollowUpGroup,
  FollowUpHabitKind,
  PartOfDay,
} from "./follow-up-habit-values.ts";

export const countedDays = patternDays;

export const minLabelsInEachGroup = minDaysInEachGroup;

const hoursInPartOfDay = 24 / partsOfDay.length;

export interface ClearFollowUp {
  readonly sentAt: DateTime.Utc;
  readonly timeZone: DateTime.TimeZone;
  readonly useful: boolean;
}

export interface GroupNumbers {
  readonly usefulPercent: number | null;
  readonly clearLabels: number;
  readonly usefulPercentOfOthers: number | null;
  readonly clearLabelsOfOthers: number;
}

export interface FollowUpPattern {
  readonly group: FollowUpGroup;
  readonly numbers: GroupNumbers;
  readonly supportedHabits: readonly FollowUpHabitKind[];
}

export const localGroupsOf = ({
  sentAt,
  timeZone,
}: Pick<ClearFollowUp, "sentAt" | "timeZone">): {
  readonly partOfDay: PartOfDay;
  readonly dayKind: DayKind;
} => {
  const { hour, weekDay } = DateTime.toParts(
    DateTime.setZone(sentAt, timeZone)
  );
  return {
    partOfDay: partsOfDay[Math.floor(hour / hoursInPartOfDay)] as PartOfDay,
    dayKind: weekDay === 0 || weekDay === 6 ? "weekend" : "weekday",
  };
};

const isIn = (group: FollowUpGroup) => (followUp: ClearFollowUp) => {
  const { partOfDay, dayKind } = localGroupsOf(followUp);
  return partOfDay === group || dayKind === group;
};

const usefulCountOf = (followUps: readonly ClearFollowUp[]) =>
  followUps.filter(({ useful }) => useful).length;

const usefulPercentOf = (followUps: readonly ClearFollowUp[]) =>
  followUps.length === 0
    ? null
    : Math.round((usefulCountOf(followUps) / followUps.length) * 100);

const splitBy = (
  followUps: readonly ClearFollowUp[],
  group: FollowUpGroup
) => ({
  inside: followUps.filter(isIn(group)),
  others: followUps.filter((followUp) => !isIn(group)(followUp)),
});

export const numbersOfGroup = (
  followUps: readonly ClearFollowUp[],
  group: FollowUpGroup
): GroupNumbers => {
  const { inside, others } = splitBy(followUps, group);
  return {
    usefulPercent: usefulPercentOf(inside),
    clearLabels: inside.length,
    usefulPercentOfOthers: usefulPercentOf(others),
    clearLabelsOfOthers: others.length,
  };
};

const isPartOfDay = (group: FollowUpGroup) =>
  partsOfDay.some((part) => part === group);

const supportedHabitsOf = (
  followUps: readonly ClearFollowUp[],
  group: FollowUpGroup
): readonly FollowUpHabitKind[] => {
  const { inside, others } = splitBy(followUps, group);
  if (Math.min(inside.length, others.length) < minLabelsInEachGroup) {
    return [];
  }
  const comparedPairs = inside.length * others.length;
  const usefulPairsAhead =
    usefulCountOf(inside) * others.length -
    usefulCountOf(others) * inside.length;
  if (Math.abs(usefulPairsAhead) < comparedPairs * minEffectShare) {
    return [];
  }
  if (isPartOfDay(group)) {
    return usefulPairsAhead > 0 ? ["prefer"] : ["avoid", "fewer"];
  }
  return usefulPairsAhead > 0 ? [] : ["fewer"];
};

export const followUpPatternsOf = (
  followUps: readonly ClearFollowUp[]
): readonly FollowUpPattern[] =>
  followUpGroups.flatMap((group) => {
    const supportedHabits = supportedHabitsOf(followUps, group);
    return supportedHabits.length === 0
      ? []
      : [{ group, numbers: numbersOfGroup(followUps, group), supportedHabits }];
  });
