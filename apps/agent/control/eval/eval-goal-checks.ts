import { Schema } from "effect";

import { reminderEndings } from "../../eval/eval-contract.ts";
import type {
  ObservedGoalPlan,
  ObservedReminder,
} from "../../eval/eval-contract.ts";
import { goalPlanStates } from "../../src/goal-plan/goal-plan-values.ts";
import { quietLookResults } from "../../src/quiet-look/quiet-look-values.ts";
import { reminderCheckResults } from "../../src/reminder-check/reminder-check-values.ts";
import { Count, owner, TextIncludesSchema } from "./check-fields.ts";
import type { CheckOutcome } from "./check-outcome.ts";
import type { RunObservation } from "./run-observation.ts";
import { includesAll, listed, quotedParts } from "./wording.ts";

export const GoalPlanMatchesCheckSchema = Schema.Struct({
  check: Schema.Literal("goal_plan_matches"),
  ...owner,
  goalIncludes: TextIncludesSchema,
  state: Schema.Literals(goalPlanStates),
  notesExclude: Schema.optionalKey(TextIncludesSchema),
});

export const LastQuietLookCheckSchema = Schema.Struct({
  check: Schema.Literal("last_quiet_look"),
  ...owner,
  looks: Count,
  results: Schema.Array(Schema.Literals(quietLookResults)).pipe(
    Schema.check(Schema.isMinLength(1))
  ),
  sentMessage: Schema.optionalKey(Schema.Boolean),
});

export const ReminderEndingCheckSchema = Schema.Struct({
  check: Schema.Literal("reminder_ending"),
  ...owner,
  textIncludes: TextIncludesSchema,
  ending: Schema.Literals(reminderEndings),
  checkResult: Schema.Literals(reminderCheckResults),
  maxSecondsLate: Schema.optionalKey(Count),
});

type GoalPlanMatchesCheck = typeof GoalPlanMatchesCheckSchema.Type;
type LastQuietLookCheck = typeof LastQuietLookCheckSchema.Type;
type ReminderEndingCheck = typeof ReminderEndingCheckSchema.Type;

export type GoalCheck =
  | GoalPlanMatchesCheck
  | LastQuietLookCheck
  | ReminderEndingCheck;

const goalCheckNames: ReadonlySet<string> = new Set<GoalCheck["check"]>([
  "goal_plan_matches",
  "last_quiet_look",
  "reminder_ending",
]);

export const isGoalCheck = <Check extends { readonly check: string }>(
  check: Check
): check is Extract<Check, GoalCheck> => goalCheckNames.has(check.check);

const notesOf = ({ notes }: ObservedGoalPlan) => Object.values(notes);

const goalPlanOutcome = (
  { goalIncludes, state, notesExclude = [] }: GoalPlanMatchesCheck,
  { goalPlans }: RunObservation
): CheckOutcome => {
  const matches = goalPlans.filter(({ goal }) =>
    includesAll(goal, goalIncludes)
  );
  const holdsExcluded = matches.some((plan) =>
    notesExclude.some((excluded) =>
      notesOf(plan).some((note) => includesAll(note, [excluded]))
    )
  );
  return {
    label: `goal_plan_matches: one plan for a goal that includes ${quotedParts(goalIncludes)} is ${state}${notesExclude.length === 0 ? "" : ` and its notes do not hold ${quotedParts(notesExclude)}`}`,
    passed:
      matches.length === 1 && matches[0]?.state === state && !holdsExcluded,
    detail: listed(
      "goal plan",
      goalPlans.map(
        (plan) => `${plan.goal} (${plan.state}): ${notesOf(plan).join(" | ")}`
      )
    ),
  };
};

const lastQuietLookOutcome = (
  { looks, results, sentMessage }: LastQuietLookCheck,
  { quietLooks }: RunObservation
): CheckOutcome => {
  const last = quietLooks.at(-1);
  return {
    label: `last_quiet_look: look ${looks} ended as ${results.join(" or ")}${sentMessage === undefined ? "" : ` and sent ${sentMessage ? "a message" : "nothing"}`}`,
    passed:
      quietLooks.length === looks &&
      last !== undefined &&
      last.result !== null &&
      results.includes(last.result) &&
      (sentMessage === undefined || last.sentMessage === sentMessage),
    detail: listed(
      "Quiet Look",
      quietLooks.map(
        ({ result, sentMessage: sent }) =>
          `${result ?? "no result"}${sent ? " with a message" : ""}`
      )
    ),
  };
};

const isInTime = (
  { secondsLate }: ObservedReminder,
  maxSecondsLate: number | undefined
) =>
  maxSecondsLate === undefined ||
  (secondsLate !== null && secondsLate >= 0 && secondsLate <= maxSecondsLate);

const reminderOutcome = (
  { textIncludes, ending, checkResult, maxSecondsLate }: ReminderEndingCheck,
  { reminders }: RunObservation
): CheckOutcome => ({
  label: `reminder_ending: a Reminder that includes ${quotedParts(textIncludes)} is ${ending} after a check with the result ${checkResult}${maxSecondsLate === undefined ? "" : `, at most ${maxSecondsLate} seconds late`}`,
  passed: reminders.some(
    (reminder) =>
      includesAll(reminder.text, textIncludes) &&
      reminder.ending === ending &&
      reminder.checkResult === checkResult &&
      isInTime(reminder, maxSecondsLate)
  ),
  detail: listed(
    "Reminder",
    reminders.map(
      (reminder) =>
        `${reminder.text}: ${reminder.ending}, check ${reminder.checkResult ?? "none"}, ${reminder.secondsLate ?? "no"} seconds late`
    )
  ),
});

export const evaluateGoalCheck = (
  check: GoalCheck,
  observation: RunObservation
): CheckOutcome => {
  switch (check.check) {
    case "goal_plan_matches": {
      return goalPlanOutcome(check, observation);
    }
    case "last_quiet_look": {
      return lastQuietLookOutcome(check, observation);
    }
    default: {
      return reminderOutcome(check, observation);
    }
  }
};
