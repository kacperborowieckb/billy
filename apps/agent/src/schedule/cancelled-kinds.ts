import type { Schedule } from "./schedule.ts";

export const cancelledKinds = ["Reminder", "Scheduled Task", "Brief"] as const;

export type CancelledKind = (typeof cancelledKinds)[number];

export const cancelledSetNames = [
  "Reminders",
  "Scheduled Tasks",
  "Schedules",
] as const;

export type CancelledSetName = (typeof cancelledSetNames)[number];

export const cancelledKindOf = ({
  action,
}: Pick<Schedule, "action">): Exclude<CancelledKind, "Brief"> =>
  action._tag === "SendText" ? "Reminder" : "Scheduled Task";

export const cancelledSetNameOf = (
  kinds: readonly CancelledKind[]
): CancelledSetName => {
  if (kinds.every((kind) => kind === "Reminder")) {
    return "Reminders";
  }
  return kinds.every((kind) => kind === "Scheduled Task")
    ? "Scheduled Tasks"
    : "Schedules";
};

export const spokenCancelledSets = {
  Reminders: "reminders",
  "Scheduled Tasks": "planned tasks",
  Schedules: "reminders and planned tasks",
} as const satisfies Record<CancelledSetName, string>;
