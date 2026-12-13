import type {
  FollowUpGroup,
  FollowUpHabit,
  FollowUpHabitKind,
} from "./follow-up-habit-values.ts";

export const groupWords = {
  night: "in the night (00:00-06:00)",
  morning: "in the morning (06:00-12:00)",
  afternoon: "in the afternoon (12:00-18:00)",
  evening: "in the evening (18:00-24:00)",
  weekday: "from Monday to Friday",
  weekend: "on Saturday and Sunday",
} as const satisfies Record<FollowUpGroup, string>;

const habitWords = {
  prefer: "Prefer follow-ups",
  avoid: "Avoid follow-ups",
  fewer: "Send fewer follow-ups",
} as const satisfies Record<FollowUpHabitKind, string>;

export const followUpHabitText = ({
  habit,
  group,
}: Pick<FollowUpHabit, "habit" | "group">) =>
  `${habitWords[habit]} ${groupWords[group]}`;

export const followUpHabitsHeading =
  "Your Follow-up Habits, in the local time of the Owner:";

export const followUpHabitsSection = (habits: readonly FollowUpHabit[]) =>
  habits.length === 0
    ? []
    : [
        followUpHabitsHeading,
        ...habits.map((habit) => `- ${followUpHabitText(habit)}.`),
      ];
