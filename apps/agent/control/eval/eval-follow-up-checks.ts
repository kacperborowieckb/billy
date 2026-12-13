import { Schema } from "effect";

import type { ObservedSchedule } from "../../eval/eval-contract.ts";
import { LocalClockTimeSchema } from "../../src/time/recurrence-rule.ts";
import { Count, owner } from "./check-fields.ts";
import type { CheckOutcome } from "./check-outcome.ts";
import type { RunObservation } from "./run-observation.ts";
import { counted, listed } from "./wording.ts";

export const FollowUpHabitCountCheckSchema = Schema.Struct({
  check: Schema.Literal("follow_up_habit_count"),
  ...owner,
  equals: Count,
});

export const FollowUpsSetCheckSchema = Schema.Struct({
  check: Schema.Literal("follow_ups_set"),
  ...owner,
  localTimeFrom: Schema.optionalKey(LocalClockTimeSchema),
  localTimeBefore: Schema.optionalKey(LocalClockTimeSchema),
  dueBefore: Schema.optionalKey(
    Schema.Struct({ inDays: Schema.Int, localTime: LocalClockTimeSchema })
  ),
});

type FollowUpsSetCheck = typeof FollowUpsSetCheckSchema.Type;

export type FollowUpCheck =
  | typeof FollowUpHabitCountCheckSchema.Type
  | FollowUpsSetCheck;

export const isFollowUpCheck = (check: {
  readonly check: string;
}): check is FollowUpCheck =>
  check.check === "follow_up_habit_count" || check.check === "follow_ups_set";

const isInTime =
  ({ localTimeFrom, localTimeBefore, dueBefore }: FollowUpsSetCheck) =>
  ({ localTime, dueInDays }: ObservedSchedule) =>
    (localTimeFrom === undefined || localTime >= localTimeFrom) &&
    (localTimeBefore === undefined || localTime < localTimeBefore) &&
    (dueBefore === undefined ||
      dueInDays < dueBefore.inDays ||
      (dueInDays === dueBefore.inDays && localTime < dueBefore.localTime));

const expectedTimeOf = ({
  localTimeFrom,
  localTimeBefore,
  dueBefore,
}: FollowUpsSetCheck) =>
  [
    localTimeFrom === undefined ? [] : `from ${localTimeFrom}`,
    localTimeBefore === undefined ? [] : `before ${localTimeBefore}`,
    dueBefore === undefined
      ? []
      : `before ${dueBefore.localTime} in ${counted(dueBefore.inDays, "day")}`,
  ]
    .flat()
    .join(", ");

export const evaluateFollowUpCheck = (
  check: FollowUpCheck,
  {
    followUpHabits,
    schedules,
  }: Pick<RunObservation, "followUpHabits" | "schedules">
): CheckOutcome => {
  if (check.check === "follow_up_habit_count") {
    return {
      label: `follow_up_habit_count: ${counted(check.equals, "Follow-up Habit")}`,
      passed: followUpHabits.length === check.equals,
      detail: listed(
        "Follow-up Habit",
        followUpHabits.map(({ habit, group }) => `${habit} ${group}`)
      ),
    };
  }
  const followUps = schedules.filter(({ isFollowUp }) => isFollowUp);
  return {
    label: `follow_ups_set: at least one follow-up, and each one ${expectedTimeOf(check)}`,
    passed: followUps.length > 0 && followUps.every(isInTime(check)),
    detail: listed(
      "follow-up",
      followUps.map(
        ({ localTime, dueInDays }) =>
          `${localTime} in ${counted(dueInDays, "day")}`
      )
    ),
  };
};
