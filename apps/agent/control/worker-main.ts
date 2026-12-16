import { isLookStep, workerMainWithLooks } from "./look-step.ts";
import { nightStep, workerMainWithNight } from "./night-step.ts";

export const reminderCheckModes = ["soon", "at-cap"] as const;

export type ReminderCheckMode = (typeof reminderCheckModes)[number];

const reminderCheckWorkerMains: Record<ReminderCheckMode, string> = {
  soon: "control/soon-reminder-check-worker.ts",
  "at-cap": "control/spent-reminder-check-worker.ts",
};

export const workerMainOf = (
  expireApprovals: boolean | undefined,
  afterPress: readonly string[],
  reminderCheck: ReminderCheckMode | undefined
) => {
  if (reminderCheck !== undefined) {
    return { main: reminderCheckWorkerMains[reminderCheck] };
  }
  if (expireApprovals === true) {
    return { main: "control/short-approval-expiry-worker.ts" };
  }
  if (afterPress.some(isLookStep)) {
    return { main: workerMainWithLooks };
  }
  return afterPress.includes(nightStep) ? { main: workerMainWithNight } : {};
};
