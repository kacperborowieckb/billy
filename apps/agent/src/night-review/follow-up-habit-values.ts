export const followUpHabitKinds = ["prefer", "avoid", "fewer"] as const;

export type FollowUpHabitKind = (typeof followUpHabitKinds)[number];

export const partsOfDay = ["night", "morning", "afternoon", "evening"] as const;

export type PartOfDay = (typeof partsOfDay)[number];

export const dayKinds = ["weekday", "weekend"] as const;

export type DayKind = (typeof dayKinds)[number];

export const followUpGroups = [...partsOfDay, ...dayKinds] as const;

export type FollowUpGroup = (typeof followUpGroups)[number];

export interface FollowUpHabit {
  readonly habitId: string;
  readonly habit: FollowUpHabitKind;
  readonly group: FollowUpGroup;
}
