import { Effect, Option } from "effect";

import { Schedules } from "../schedule/schedules.ts";
import { proactiveMessageKindOf } from "./proactive-message-kind.ts";

export const kindOfFiredSchedule = Effect.fnUntraced(
  function* kindOfFiredSchedule(
    scheduleId: string | null,
    briefId: Option.Option<string>
  ) {
    if (scheduleId === null) {
      return;
    }
    const schedules = yield* Schedules;
    const schedule = yield* schedules.byId(scheduleId);
    return Option.isNone(schedule)
      ? undefined
      : proactiveMessageKindOf(schedule.value, briefId);
  }
);
