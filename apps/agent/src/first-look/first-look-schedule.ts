import { DateTime, Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Journal } from "../journal/journal.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { Schedules } from "../schedule/schedules.ts";

export const isConnectedOrWasBefore = Effect.fnUntraced(
  function* isConnectedOrWasBefore(catalogId: string) {
    const state = yield* (yield* McpConnections).stateOf(catalogId);
    if (state === "ready" || state === "needs_sign_in") {
      return true;
    }
    const added = yield* (yield* Journal).readOfKind("McpConnectionAdded");
    return added.some(
      ({ record }) =>
        record._tag === "McpConnectionAdded" && record.catalogId === catalogId
    );
  }
);

interface FirstConnect {
  readonly catalogId: string;
  readonly eventId: string;
}

export const planFirstLook = Effect.fnUntraced(function* planFirstLook(
  { firstLookGatherMillis }: Pick<BehaviorConfig, "firstLookGatherMillis">,
  { catalogId, eventId }: FirstConnect
) {
  const schedules = yield* Schedules;
  const dueAt = DateTime.add(yield* DateTime.now, {
    milliseconds: firstLookGatherMillis,
  });
  for (const { scheduleId, action } of yield* schedules.listActive) {
    if (action._tag === "FirstLook") {
      yield* schedules.change({
        scheduleId,
        action: {
          ...action,
          catalogIds: [...new Set([...action.catalogIds, catalogId])],
        },
        dueAt,
        eventId,
      });
      return;
    }
  }
  yield* schedules.set({
    action: { _tag: "FirstLook", catalogIds: [catalogId] },
    setBy: "owner",
    dueAt,
    sourceEventId: eventId,
  });
});
