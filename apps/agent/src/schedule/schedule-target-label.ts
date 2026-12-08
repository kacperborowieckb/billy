import type { DateTime } from "effect";

import { targetTitle } from "../receipt/target-label.ts";
import { shortLocalTimeOf } from "../time/local-time.ts";
import type { ScheduleAction } from "./schedule-action.ts";
import { scheduleKindOf } from "./schedule-summary.ts";

interface LabelledSchedule {
  readonly action: ScheduleAction;
  readonly dueAt: DateTime.Utc;
  readonly timeZone: DateTime.TimeZone;
}

export const scheduleTargetText = ({
  action,
  dueAt,
  timeZone,
}: LabelledSchedule) => {
  const name =
    action._tag === "SendText"
      ? `${scheduleKindOf(action)} ${targetTitle(action.text)}`
      : scheduleKindOf(action);
  return `${name}, ${shortLocalTimeOf(dueAt, timeZone)}`;
};
