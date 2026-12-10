import { DateTime, Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Schedules } from "../schedule/schedules.ts";
import {
  checkDuePollsWithoutFailing,
  checkWokenTriggersWithoutFailing,
} from "../trigger/trigger-checks.ts";
import { Inbox } from "./inbox.ts";
import { sendDueWatchNoticesWithoutFailing } from "./watch-notices.ts";

export const fireDueSchedulesThen = <E, R>(
  queueTurn: Effect.Effect<void, E, R>
) =>
  Effect.gen(function* fireDueSchedulesEffect() {
    const schedules = yield* Schedules;
    const inbox = yield* Inbox;

    yield* schedules.fireDue((due) =>
      Effect.forEach(
        due,
        ({ scheduleId, nextDueAt }) =>
          inbox.store({
            _tag: "ScheduleFired",
            scheduleId,
            dueAt: DateTime.formatIso(nextDueAt),
          }),
        { discard: true }
      ).pipe(Effect.andThen(queueTurn))
    );
  });

export const storeDueScheduleEvents = fireDueSchedulesThen(Effect.void);

export const checkTriggersThenFireSchedules = <E, R>(
  behavior: BehaviorConfig,
  queueTurn: Effect.Effect<void, E, R>
) =>
  checkWokenTriggersWithoutFailing(behavior).pipe(
    Effect.andThen(fireDueSchedulesThen(queueTurn)),
    Effect.andThen(checkDuePollsWithoutFailing(behavior)),
    Effect.andThen(sendDueWatchNoticesWithoutFailing(behavior)),
    Effect.andThen(queueTurn),
    Effect.andThen(
      Schedules.pipe(
        Effect.flatMap((schedules) => schedules.rearmWithoutFailing)
      )
    )
  );
