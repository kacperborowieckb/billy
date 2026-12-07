import { periodText } from "../routine/routine-period.ts";
import type { CoachingPlan } from "./coaching-plan.ts";
import type { CoachingSignal } from "./coaching-signal.ts";
import type { RoutineWeek, SundayReview } from "./sunday-review.ts";

export const coachingInstructions = [
  "The Owner is not present. Code started this coaching message from the Routines of the Owner. Write it as one short message to the Owner.",
  "Code computed each number below. Use only these numbers, as they are. Compute, round, or guess no number yourself.",
  'A pattern across Routines is "a pattern, not proof": say so in these words.',
  "Give no advice about calories, medicine, or pain. For these, suggest a professional.",
  "Code adds the buttons of the message. Do not call make_proposal and do not list the buttons. Say in a few words what the first button does, so that the Owner knows what a tap changes. Nothing changes before a tap.",
  'The Owner can say "less of this" to mute a kind of suggestion, "coach me harder" or "less tips" to change the Coaching Level. Mention this only when the Owner ignored or rejected the last suggestions.',
].join("\n");

const numbersText = (signal: CoachingSignal) =>
  Object.entries(signal.numbers)
    .map(([name, value]) => `${name} ${value}`)
    .join(", ");

const suggestionLine = (signal: CoachingSignal) =>
  `- ${signal.kind} (${signal.routineId}): ${numbersText(signal)}${
    signal.change === undefined ? "" : `. Button: ${signal.change.line}`
  }`;

const weekLine = (week: RoutineWeek) =>
  [
    `- ${week.name}: done ${week.doneDays} of ${week.daysSoFar} days`,
    `streak ${week.streak}`,
    ...(week.measure === "done days"
      ? []
      : [
          `${week.measure} ${week.thisWeek} ${week.unit} this week, ${week.lastWeek} ${week.unit} last week`,
        ]),
    ...(week.target === undefined
      ? []
      : [
          `target ${week.target.perWeek} ${week.target.unit} a week: ${week.target.thisWeek} (${week.target.hit ? "hit" : "missed"})`,
        ]),
  ].join(", ");

const reviewLines = (review: SundayReview) => [
  `The Sunday review of the week ${periodText(review.weekStart)} to ${periodText(review.today)}. Sum up the week in a few lines, one for each Routine:`,
  ...review.routines.map(weekLine),
  ...(review.focus === undefined
    ? []
    : [
        `The buttons ask about ${review.focus.series.name}, which missed its weekly target: Keep, Lower the target, or Pause.`,
      ]),
];

export const coachingPromptOf = (plan: CoachingPlan) =>
  [
    ...(plan.review === undefined ? [] : reviewLines(plan.review)),
    ...(plan.suggestions.length === 0
      ? []
      : [
          plan.review === undefined
            ? "The coaching suggestions of today, most useful first:"
            : "One more suggestion:",
          ...plan.suggestions.map(suggestionLine),
        ]),
  ].join("\n");

export const briefCoachingSection = (suggestions: readonly CoachingSignal[]) =>
  suggestions.length === 0
    ? []
    : [
        [
          'Coaching for the Brief, from code. Add one short line about it, in words only, with these numbers as they are. It has no button, so do not offer a change. A pattern is "a pattern, not proof". Give no advice about calories, medicine, or pain.',
          ...suggestions.map(
            (signal) =>
              `- ${signal.kind} (${signal.routineId}): ${numbersText(signal)}`
          ),
        ].join("\n"),
      ];
