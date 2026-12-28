import { Effect } from "effect";

import { Journal } from "../journal/journal.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { ScheduleFiredEvent } from "../personal-agent/inbox.ts";
import { Schedules } from "../schedule/schedules.ts";
import type { FirstLookOutcome } from "./first-look-values.ts";

const endedLooks = Journal.pipe(
  Effect.flatMap((journal) => journal.readOfKind("FirstLookEnded")),
  Effect.map((entries) =>
    entries.flatMap(({ record }) =>
      record._tag === "FirstLookEnded" ? [record] : []
    )
  )
);

export const catalogIdsLookedAt = endedLooks.pipe(
  Effect.map((ended) => new Set(ended.flatMap(({ catalogIds }) => catalogIds)))
);

interface EndedLook {
  readonly event: ScheduleFiredEvent;
  readonly catalogIds: readonly string[];
  readonly outcome: FirstLookOutcome;
}

export const endFirstLook = Effect.fnUntraced(function* endFirstLook({
  event: { eventId, scheduleId, dueAt },
  catalogIds,
  outcome,
}: EndedLook) {
  const { database } = yield* AgentStorage;
  const journal = yield* Journal;
  const schedules = yield* Schedules;
  yield* database.transaction(() =>
    Effect.gen(function* endFirstLookOnce() {
      if (!(yield* endedLooks).some((ended) => ended.eventId === eventId)) {
        yield* journal.append({
          _tag: "FirstLookEnded",
          eventId,
          catalogIds: [...catalogIds],
          outcome,
        });
      }
      yield* schedules.complete(scheduleId, dueAt, eventId);
    })
  );
});
