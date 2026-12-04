import type { CostLimitWindow } from "./cost-limit-setting.ts";
import type { WindowStatus } from "./cost-limit-status.ts";

export const costLimitReachedText = ({ window, resetsAtText }: WindowStatus) =>
  `I have reached my ${window} limit, so I cannot answer now. It resets at ${resetsAtText}. The Operator can change the limit. Your Reminders still ring.`;

export const costLimitSkippedScheduledTaskText = (
  window: CostLimitWindow,
  name: string
) =>
  `Your Scheduled Task "${name}" was skipped because I have reached my ${window} limit.`;

export const costLimitWarningText = ({
  window,
  spentUsd,
  limit,
  resetsAtText,
}: WindowStatus) => {
  const used =
    typeof limit === "number" && limit > 0
      ? Math.min(100, Math.floor((spentUsd / limit) * 100))
      : 100;
  return `Heads up: I have used ${used}% of my ${window} limit. It resets at ${resetsAtText}.`;
};
