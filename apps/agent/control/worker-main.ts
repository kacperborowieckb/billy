import { isLookStep, workerMainWithLooks } from "./look-step.ts";
import { nightStep, workerMainWithNight } from "./night-step.ts";

export const reminderCheckModes = ["soon", "at-cap"] as const;

export type ReminderCheckMode = (typeof reminderCheckModes)[number];

const reminderCheckWorkerMains: Record<ReminderCheckMode, string> = {
  soon: "control/soon-reminder-check-worker.ts",
  "at-cap": "control/spent-reminder-check-worker.ts",
};

const browserJobPrefixes = [
  "job: browse|",
  "job: show|",
  "job: part|",
] as const;

export const workerMainOf = ({
  messages,
  afterPress,
  expireApprovals,
  reminderCheck,
}: {
  readonly messages: readonly string[];
  readonly afterPress: readonly string[];
  readonly expireApprovals: boolean | undefined;
  readonly reminderCheck: ReminderCheckMode | undefined;
}) => {
  if (
    messages.some((message) =>
      browserJobPrefixes.some((prefix) => message.includes(prefix))
    )
  ) {
    return { main: "control/browser-task-worker.ts" };
  }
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
