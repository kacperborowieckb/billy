import { count } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import type { StoredTurnTrace } from "../src/tracing/turn-trace.ts";
import {
  triggerFireKeys,
  triggerFires,
  triggerNotices,
  triggers,
  triggerVersions,
} from "../src/trigger/trigger-schema.ts";
import type { ObservedWatchRows } from "./eval-contract.ts";

const rowCount = (rows: readonly { readonly rows: number }[]) =>
  rows[0]?.rows ?? 0;

export const observeWatches = Effect.fnUntraced(function* observeWatches(
  traces: readonly StoredTurnTrace[]
) {
  const { database } = yield* AgentStorage;
  const watches = yield* database.select().from(triggers);
  const watchFires = yield* database
    .select({
      trustLevel: triggerFires.trustLevel,
      matchValues: triggerFires.matchValues,
    })
    .from(triggerFires);
  const watchRows: ObservedWatchRows = {
    watches: watches.length,
    versions: rowCount(
      yield* database.select({ rows: count() }).from(triggerVersions)
    ),
    fireKeys: rowCount(
      yield* database.select({ rows: count() }).from(triggerFireKeys)
    ),
    fires: watchFires.length,
    notices: rowCount(
      yield* database.select({ rows: count() }).from(triggerNotices)
    ),
    checkTraces: traces.filter(({ trace }) => trace.task === "trigger_check")
      .length,
  };
  return {
    watches: watches.map(
      ({ state, trustLevel, wakeSequence, checkedSequence }) => ({
        state,
        trustLevel,
        checkPending: state === "active" && wakeSequence > checkedSequence,
      })
    ),
    watchFires,
    watchRows,
  };
});
