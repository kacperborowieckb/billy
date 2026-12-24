import type { DateTime } from "effect";

import {
  clockNamesOf,
  spokenChange,
  spokenNameOf,
} from "../receipt/spoken-change.ts";
import type { SpokenChange } from "../receipt/spoken-change.ts";
import { targetTitle } from "../receipt/target-label.ts";
import { dayNamesOf, shortLocalTimeOf } from "../time/local-time.ts";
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

const plainScheduleKinds: Partial<
  Record<ReturnType<typeof scheduleKindOf>, string>
> = {
  Reminder: "reminder",
  "Check-in": "check-in",
  Coaching: "coaching message",
  "Night Review": "nightly clean-up",
  "Stored Script": "automation",
};

export const spokenScheduleKindOf = (action: ScheduleAction) =>
  plainScheduleKinds[scheduleKindOf(action)] ?? "planned task";

export const spokenSchedule = (
  verb: SpokenChange["verb"],
  { action, dueAt, timeZone }: LabelledSchedule,
  now: DateTime.Utc
) => {
  const time = shortLocalTimeOf(dueAt, timeZone);
  const kind = spokenScheduleKindOf(action);
  const clocks = clockNamesOf(time);
  return action._tag === "SendText"
    ? spokenChange(
        verb,
        `the ${kind} ${targetTitle(action.text)} for ${time}`,
        [
          spokenNameOf(action.text),
          { days: dayNamesOf(dueAt, now, timeZone), clocks },
        ]
      )
    : spokenChange(verb, `the ${kind} for ${time}`, clocks);
};
